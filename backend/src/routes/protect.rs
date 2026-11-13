//! 서버 보호 — fail2ban · 자동 보안 업데이트 · 바이러스 검사(ClamAV) · 패널 접속자 실제 IP
//!
//! 화면의 스위치 하나로 설치·설정합니다. 실제 작업은 모두 rpanel-helper(root) 가 하고,
//! 여기서는 입력을 검사해 helper 에 넘기고, helper 의 `key=value` 출력을 JSON 으로 바꿉니다.

use std::{collections::HashMap, net::IpAddr};

use axum::{extract::State, http::HeaderMap, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    audit,
    auth::{password, AuthUser, ClientIp},
    deploy::{helper, logsink::LogSink},
    error::{AppError, AppResult},
    routes::panel_access,
    state::AppState,
};

// ───────────────────────── 공통 ─────────────────────────

/// helper 출력 → (마지막 값 맵, 모든 줄 순서대로)
#[derive(Default)]
struct Kv {
    map: HashMap<String, String>,
    all: Vec<(String, String)>,
}

impl Kv {
    fn parse(out: &str) -> Self {
        let mut kv = Kv::default();
        for l in out.lines() {
            if let Some((k, v)) = l.split_once('=') {
                let (k, v) = (k.trim().to_string(), v.trim_end().to_string());
                kv.map.insert(k.clone(), v.clone());
                kv.all.push((k, v));
            }
        }
        kv
    }
    fn s(&self, k: &str) -> &str {
        self.map.get(k).map(String::as_str).unwrap_or("")
    }
    fn on(&self, k: &str) -> bool {
        matches!(self.s(k), "1" | "true" | "yes")
    }
    fn n(&self, k: &str) -> Option<i64> {
        self.s(k).trim().parse().ok()
    }
    fn each<'a>(&'a self, k: &'a str) -> impl DoubleEndedIterator<Item = &'a str> + 'a {
        self.all
            .iter()
            .filter(move |(key, _)| key == k)
            .map(|(_, v)| v.as_str())
    }
}

/// helper 오류에서 사람이 읽을 부분만
fn helper_error(e: &anyhow::Error) -> String {
    let s = format!("{e:#}");
    match s.rfind("rpanel-helper: ") {
        Some(i) => s[i + "rpanel-helper: ".len()..]
            .lines()
            .next()
            .unwrap_or("")
            .split(" / ")
            .next()
            .unwrap_or("")
            .to_string(),
        None => s,
    }
}

async fn status(state: &AppState, cmd: &str) -> AppResult<Kv> {
    let out = helper::call_quiet(state, &[cmd])
        .await
        .map_err(|e| AppError::bad(helper_error(&e)))?;
    if out.code != 0 {
        let msg = out.stderr.trim();
        return Err(AppError::bad(match msg.rfind("rpanel-helper: ") {
            Some(i) => msg[i + 15..].to_string(),
            None if msg.is_empty() => {
                "서버 상태를 읽지 못했습니다. rpanel-helper 를 업데이트하세요 (sudo rpanel-update)"
                    .into()
            }
            None => msg.to_string(),
        }));
    }
    Ok(Kv::parse(&out.stdout))
}

/// 짧은 작업
async fn run(state: &AppState, args: &[&str]) -> AppResult<()> {
    let log = LogSink::capture();
    helper::call(state, args, &log)
        .await
        .map(|_| ())
        .map_err(|e| AppError::bad(helper_error(&e)))
}

/// 설치처럼 오래 걸리는 작업 (apt)
async fn run_long(state: &AppState, args: &[&str]) -> AppResult<()> {
    let log = LogSink::capture();
    helper::call_long(state, args, &log, 1200)
        .await
        .map(|_| ())
        .map_err(|e| AppError::bad(helper_error(&e)))
}

fn norm_cidr(s: &str) -> Option<String> {
    let (addr, bits) = panel_access::parse_cidr(s.trim())?;
    Some(
        if (addr.is_ipv4() && bits == 32) || (addr.is_ipv6() && bits == 128) {
            addr.to_string()
        } else {
            format!("{addr}/{bits}")
        },
    )
}

fn norm_ip(s: &str) -> AppResult<IpAddr> {
    s.trim()
        .parse::<IpAddr>()
        .map_err(|_| AppError::bad(format!("IP 형식이 올바르지 않습니다: {}", s.trim())))
}

/// 사설 · 내부 주소 (공유기 · 프록시 뒤에서 보이는 주소)
pub fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            v.is_private()
                || v.is_loopback()
                || v.is_link_local()
                || (o[0] == 100 && (o[1] & 0xC0) == 64) // 100.64.0.0/10 (CGNAT · Tailscale)
        }
        IpAddr::V6(v) => {
            let s = v.segments();
            v.is_loopback() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80
        }
    }
}

async fn setting<T: for<'de> Deserialize<'de>>(state: &AppState, k: &str) -> Option<T> {
    let v: Option<String> = sqlx::query_scalar("SELECT v FROM panel_settings WHERE k = ?")
        .bind(k)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    v.and_then(|s| serde_json::from_str(&s).ok())
}

async fn save_setting<T: Serialize>(state: &AppState, k: &str, v: &T) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO panel_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)",
    )
    .bind(k)
    .bind(serde_json::to_string(v).map_err(|e| AppError::Internal(e.into()))?)
    .execute(&state.db)
    .await?;
    Ok(())
}

async fn notify(state: &AppState, level: &'static str, title: &'static str, tab: &str) {
    crate::notify::emit(
        state,
        crate::notify::Event::new("security", level, title, json!({}))
            .link(format!("/security?tab={tab}")),
    )
    .await;
}

// ───────────────────────── fail2ban ─────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct F2bSettings {
    /// 차단 시간 (초)
    pub bantime: u32,
    /// 이 시간 안에 (초)
    pub findtime: u32,
    /// 이만큼 실패하면 차단
    pub maxretry: u32,
    /// 여러 번 차단된 IP 는 1주일 동안 모든 포트 차단
    pub recidive: bool,
    /// 차단하지 않을 IP · 대역 (사용자가 넣은 것만, 자동으로 더하는 것은 빼고)
    #[serde(default)]
    pub ignore: Vec<String>,
}

impl Default for F2bSettings {
    fn default() -> Self {
        Self {
            bantime: 3600,
            findtime: 600,
            maxretry: 5,
            recidive: true,
            ignore: Vec::new(),
        }
    }
}

impl F2bSettings {
    fn check(mut self) -> AppResult<Self> {
        if !(60..=31_536_000).contains(&self.bantime) {
            return Err(AppError::bad("차단 시간은 1분~1년 사이로 정하세요"));
        }
        if !(60..=86_400).contains(&self.findtime) {
            return Err(AppError::bad("감시 시간은 1분~24시간 사이로 정하세요"));
        }
        if !(1..=100).contains(&self.maxretry) {
            return Err(AppError::bad("허용 실패 횟수는 1~100 사이로 정하세요"));
        }
        let mut out: Vec<String> = Vec::new();
        for raw in &self.ignore {
            if raw.trim().is_empty() {
                continue;
            }
            let c = norm_cidr(raw).ok_or_else(|| {
                AppError::bad(format!(
                    "IP 형식이 올바르지 않습니다: {} (예: 203.0.113.5, 10.0.0.0/24)",
                    raw.trim()
                ))
            })?;
            if !out.contains(&c) {
                out.push(c);
            }
        }
        if out.len() > 50 {
            return Err(AppError::bad("예외 IP 는 50개까지입니다"));
        }
        self.ignore = out;
        Ok(self)
    }
}

/// 차단하면 안 되는 주소: 지금 접속한 관리자 · 패널 접속 허용 IP · 앞단 프록시
async fn auto_ignore(state: &AppState, my_ip: &str) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    if let Ok(ip) = my_ip.parse::<IpAddr>() {
        if !ip.is_loopback() {
            v.push(ip.to_string());
        }
    }
    v.extend(panel_access::load(state).await.unwrap_or_default());
    if let Some(c) = norm_cidr(&state.cfg.trusted_proxy) {
        v.push(c);
    }
    if let Some(p) = realip_proxy(state).await {
        v.push(p);
    }
    // 같은 주소가 여러 경로로 들어올 수 있음 (내 IP 가 허용 목록에도 있는 경우 등)
    let mut seen = std::collections::HashSet::new();
    v.retain(|c| seen.insert(c.clone()));
    v
}

fn f2b_json(kv: &Kv, s: &F2bSettings, auto: &[String]) -> Value {
    let jails: Vec<Value> = kv
        .each("jail")
        .map(|j| {
            let n = |k: &str| kv.n(&format!("jail.{j}.{k}")).unwrap_or(0);
            json!({
                "name": j,
                "failed": n("failed"),
                "failed_total": n("failed_total"),
                "banned": n("banned"),
                "banned_total": n("banned_total"),
            })
        })
        .collect();
    let bans: Vec<Value> = kv
        .each("ban")
        .filter_map(|v| v.split_once(' '))
        .map(|(j, ip)| json!({ "jail": j, "ip": ip }))
        .collect();
    json!({
        "installed": kv.on("installed"),
        "active": kv.on("active"),
        "enabled": kv.on("enabled"),
        "managed": kv.on("managed"),
        "version": kv.s("version"),
        "ssh_port": kv.s("ssh_port"),
        "settings": s,
        "auto_ignore": auto,
        "jails": jails,
        "bans": bans,
    })
}

async fn f2b_view(state: &AppState, my_ip: &str) -> AppResult<Value> {
    let kv = status(state, "fail2ban-status").await?;
    let s: F2bSettings = setting(state, "fail2ban").await.unwrap_or_default();
    let auto = auto_ignore(state, my_ip).await;
    Ok(f2b_json(&kv, &s, &auto))
}

/// GET /api/security/fail2ban
pub async fn f2b_get(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(f2b_view(&state, &ip).await?))
}

#[derive(Deserialize)]
pub struct F2bInput {
    pub enabled: bool,
    #[serde(flatten)]
    pub settings: F2bSettings,
}

/// PUT /api/security/fail2ban — 켜면(없으면 설치) 설정을 쓰고 시작, 끄면 서비스만 멈춤
pub async fn f2b_put(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<F2bInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let s = b.settings.check()?;
    if b.enabled {
        let mut ignore = s.ignore.clone();
        for c in auto_ignore(&state, &ip).await {
            if !ignore.contains(&c) {
                ignore.push(c);
            }
        }
        let list = if ignore.is_empty() {
            "none".to_string()
        } else {
            ignore.join(",")
        };
        let (ban, find, retry) = (
            s.bantime.to_string(),
            s.findtime.to_string(),
            s.maxretry.to_string(),
        );
        let rec = if s.recidive { "1" } else { "0" };
        run_long(
            &state,
            &["fail2ban-enable", &ban, &find, &retry, rec, &list],
        )
        .await?;
        save_setting(&state, "fail2ban", &s).await?;
        audit::log(
            &state,
            Some(user.id),
            "security.fail2ban",
            &format!("on bantime={ban} findtime={find} maxretry={retry} recidive={rec}"),
            &ip,
        )
        .await;
        notify(&state, "info", "fail2ban 을 켰습니다", "fail2ban").await;
    } else {
        run(&state, &["fail2ban-disable"]).await?;
        audit::log(&state, Some(user.id), "security.fail2ban", "off", &ip).await;
        notify(&state, "warning", "fail2ban 을 껐습니다", "fail2ban").await;
    }
    Ok(Json(f2b_view(&state, &ip).await?))
}

#[derive(Deserialize)]
pub struct BanInput {
    pub ip: String,
    #[serde(default)]
    pub jail: String,
}

/// POST /api/security/fail2ban/unban
pub async fn f2b_unban(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<BanInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let target = norm_ip(&b.ip)?.to_string();
    run(&state, &["fail2ban-unban", &target]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.fail2ban.unban",
        &target,
        &ip,
    )
    .await;
    Ok(Json(f2b_view(&state, &ip).await?))
}

/// POST /api/security/fail2ban/ban — 직접 차단 (sshd: SSH 만, recidive: 모든 포트)
pub async fn f2b_ban(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<BanInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let target = norm_ip(&b.ip)?;
    let jail = match b.jail.as_str() {
        "" | "sshd" => "sshd",
        "recidive" => "recidive",
        _ => return Err(AppError::bad("감시 항목은 sshd 또는 recidive 입니다")),
    };
    if target.to_string() == ip || target.is_loopback() {
        return Err(AppError::bad(format!(
            "지금 접속한 IP {target} 는 막을 수 없습니다"
        )));
    }
    let t = target.to_string();
    run(&state, &["fail2ban-ban", jail, &t]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.fail2ban.ban",
        &format!("{jail} {t}"),
        &ip,
    )
    .await;
    Ok(Json(f2b_view(&state, &ip).await?))
}

// ───────────────────────── 자동 보안 업데이트 ─────────────────────────

fn updates_json(kv: &Kv) -> Value {
    let scope = match kv.s("scope") {
        "all" => "all",
        _ => "security",
    };
    json!({
        "installed": kv.on("installed"),
        "enabled": kv.on("enabled"),
        "managed": kv.on("managed"),
        "scope": scope,
        "reboot": kv.on("reboot"),
        "reboot_time": if kv.s("reboot_time").is_empty() { "04:00" } else { kv.s("reboot_time") },
        "remove_unused": kv.on("remove_unused"),
        "reboot_required": kv.on("reboot_required"),
        "reboot_pkgs": kv.s("reboot_pkgs").split_whitespace().collect::<Vec<_>>(),
        "running": kv.on("running"),
        "last_run": kv.s("last_run"),
        "last_result": kv.s("last_upgraded"),
        "pending": kv.n("pending"),
        "pending_security": kv.n("pending_security"),
    })
}

/// GET /api/security/updates
pub async fn updates_get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(updates_json(
        &status(&state, "autoupdate-status").await?,
    )))
}

#[derive(Deserialize)]
pub struct UpdatesInput {
    pub enabled: bool,
    /// security: 보안 업데이트만 (권장) · all: Ubuntu 일반 업데이트도
    #[serde(default = "security_scope")]
    pub scope: String,
    #[serde(default)]
    pub reboot: bool,
    #[serde(default = "four")]
    pub reboot_time: String,
    #[serde(default = "yes")]
    pub remove_unused: bool,
}
fn security_scope() -> String {
    "security".into()
}
fn four() -> String {
    "04:00".into()
}
fn yes() -> bool {
    true
}

pub fn valid_hhmm(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && s[..2]
            .parse::<u8>()
            .is_ok_and(|h| h < 24 && b[0].is_ascii_digit() && b[1].is_ascii_digit())
        && s[3..]
            .parse::<u8>()
            .is_ok_and(|m| m < 60 && b[3].is_ascii_digit() && b[4].is_ascii_digit())
}

/// PUT /api/security/updates — 켜면(없으면 설치) 매일 자동으로
pub async fn updates_put(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<UpdatesInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    if !matches!(b.scope.as_str(), "security" | "all") {
        return Err(AppError::bad("범위는 security 또는 all 입니다"));
    }
    if !valid_hhmm(&b.reboot_time) {
        return Err(AppError::bad("재시작 시각은 04:00 처럼 넣으세요"));
    }
    let on = if b.enabled { "on" } else { "off" };
    let reboot = if b.reboot { "1" } else { "0" };
    let rm = if b.remove_unused { "1" } else { "0" };
    run_long(
        &state,
        &["autoupdate-set", on, &b.scope, reboot, &b.reboot_time, rm],
    )
    .await?;
    audit::log(
        &state,
        Some(user.id),
        "security.autoupdate",
        &format!("{on} scope={} reboot={reboot}@{}", b.scope, b.reboot_time),
        &ip,
    )
    .await;
    if b.enabled {
        notify(&state, "info", "자동 보안 업데이트를 켰습니다", "updates").await;
    } else {
        notify(
            &state,
            "warning",
            "자동 보안 업데이트를 껐습니다",
            "updates",
        )
        .await;
    }
    Ok(Json(updates_json(
        &status(&state, "autoupdate-status").await?,
    )))
}

/// POST /api/security/updates/run — 지금 한 번 (뒤에서 실행)
pub async fn updates_run(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    run(&state, &["autoupdate-run"]).await?;
    audit::log(&state, Some(user.id), "security.autoupdate.run", "now", &ip).await;
    Ok(Json(updates_json(
        &status(&state, "autoupdate-status").await?,
    )))
}

/// GET /api/security/updates/log
pub async fn updates_log(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let out = helper::call_quiet(&state, &["autoupdate-log", "300"])
        .await
        .map_err(|e| AppError::bad(helper_error(&e)))?;
    Ok(Json(json!({ "log": out.stdout })))
}

// ───────────────────────── 바이러스 검사 (ClamAV) ─────────────────────────

fn split4(v: &str) -> Option<[&str; 4]> {
    let mut it = v.splitn(4, '\t');
    Some([it.next()?, it.next()?, it.next()?, it.next()?])
}

fn av_json(kv: &Kv) -> Value {
    let last = if kv.s("last.status").is_empty() {
        Value::Null
    } else {
        json!({
            "status": kv.s("last.status"),
            "target": kv.s("last.target"),
            "started": kv.n("last.started"),
            "finished": kv.n("last.finished"),
            "infected": kv.n("last.infected").unwrap_or(0),
            "scanned": kv.n("last.scanned").unwrap_or(0),
            "data": kv.s("last.data_mb"),
            "errors": kv.n("last.errors").unwrap_or(0),
            "by": kv.s("last.by"),
            "quick": kv.s("last.quick") != "0",
            "reason": kv.s("last.reason"),
        })
    };
    let found: Vec<Value> = kv
        .each("found")
        .filter_map(split4)
        .map(|[n, exists, sig, path]| {
            json!({ "n": n.parse::<u32>().unwrap_or(0), "exists": exists == "1", "sig": sig, "path": path })
        })
        .collect();
    let quarantine: Vec<Value> = kv
        .each("q")
        .filter_map(split4)
        .map(|[id, at, sig, path]| json!({ "id": id, "at": at.parse::<i64>().ok(), "sig": sig, "path": path }))
        .rev()
        .collect();
    let history: Vec<Value> = kv
        .each("hist")
        .filter_map(|v| {
            let p: Vec<&str> = v.split('\t').collect();
            (p.len() >= 5).then(|| {
                json!({
                    "finished": p[0].parse::<i64>().ok(),
                    "target": p[1],
                    "status": p[2],
                    "infected": p[3].parse::<i64>().unwrap_or(0),
                    "scanned": p[4].parse::<i64>().unwrap_or(0),
                })
            })
        })
        .rev()
        .collect();
    let (when, at) = match kv.s("schedule").split_once(' ') {
        Some((w, t)) if matches!(w, "daily" | "weekly") => (w, t),
        _ => ("off", "03:30"),
    };
    json!({
        "installed": kv.on("installed"),
        "version": kv.s("version"),
        "freshclam": kv.on("freshclam"),
        "db_ready": kv.on("db_ready"),
        "db_time": kv.n("db_time"),
        "mem_mb": kv.n("mem_mb").unwrap_or(0),
        "swap_mb": kv.n("swap_mb").unwrap_or(0),
        "running": kv.on("running"),
        // 검사 중: 검사한 파일 수 / 전체 (전체는 세는 동안 없음, 검사 수는 서명을 불러오는 동안 0)
        "progress": if kv.on("running") {
            json!({ "done": kv.n("progress.done"), "total": kv.n("progress.total") })
        } else {
            Value::Null
        },
        "freshclam_error": kv.each("freshclam_error").collect::<Vec<_>>(),
        "schedule": { "when": when, "time": at },
        "last": last,
        "found": found,
        "quarantine": quarantine,
        "history": history,
    })
}

async fn av_view(state: &AppState) -> AppResult<Value> {
    let mut v = av_json(&status(state, "av-status").await?);
    let sites: Vec<(String, String)> = sqlx::query_as("SELECT slug, name FROM apps ORDER BY name")
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    v["sites"] = sites
        .into_iter()
        .map(|(slug, name)| json!({ "slug": slug, "name": name }))
        .collect();
    Ok(v)
}

/// GET /api/security/antivirus
pub async fn av_get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(av_view(&state).await?))
}

/// POST /api/security/antivirus/install
pub async fn av_install(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    run_long(&state, &["av-install"]).await?;
    audit::log(&state, Some(user.id), "security.av.install", "clamav", &ip).await;
    notify(
        &state,
        "info",
        "바이러스 검사(ClamAV)를 설치했습니다",
        "antivirus",
    )
    .await;
    Ok(Json(av_view(&state).await?))
}

#[derive(Deserialize)]
pub struct ScanInput {
    /// all 또는 사이트 slug
    #[serde(default)]
    pub target: String,
    /// 빠른 검사: node_modules · .git · 빌드 결과 · 캐시 폴더 건너뜀 (기본)
    #[serde(default = "yes")]
    pub quick: bool,
}

/// POST /api/security/antivirus/scan — 뒤에서 검사 시작
pub async fn av_scan(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<ScanInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let target = match b.target.trim() {
        "" | "all" => "all".to_string(),
        slug => {
            let ok: Option<String> = sqlx::query_scalar("SELECT slug FROM apps WHERE slug = ?")
                .bind(slug)
                .fetch_optional(&state.db)
                .await?;
            ok.ok_or_else(|| AppError::bad("없는 사이트입니다"))?
        }
    };
    let quick = if b.quick { "1" } else { "0" };
    run(&state, &["av-scan", &target, "panel", quick]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.av.scan",
        &format!("{target}{}", if b.quick { " (quick)" } else { "" }),
        &ip,
    )
    .await;
    Ok(Json(av_view(&state).await?))
}

macro_rules! av_simple {
    ($name:ident, $cmd:literal, $action:literal) => {
        pub async fn $name(
            State(state): State<AppState>,
            user: AuthUser,
            ClientIp(ip): ClientIp,
        ) -> AppResult<Json<Value>> {
            user.require_admin()?;
            run(&state, &[$cmd]).await?;
            audit::log(&state, Some(user.id), $action, $cmd, &ip).await;
            Ok(Json(av_view(&state).await?))
        }
    };
}
// POST /api/security/antivirus/cancel · /update-db
av_simple!(av_cancel, "av-cancel", "security.av.cancel");
av_simple!(av_update_db, "av-update-db", "security.av.update_db");

#[derive(Deserialize)]
pub struct ScheduleInput {
    pub when: String,
    #[serde(default = "half_three")]
    pub time: String,
}
fn half_three() -> String {
    "03:30".into()
}

/// PUT /api/security/antivirus/schedule
pub async fn av_schedule(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<ScheduleInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    if !matches!(b.when.as_str(), "off" | "daily" | "weekly") {
        return Err(AppError::bad("예약은 off · daily · weekly 중 하나입니다"));
    }
    if !valid_hhmm(&b.time) {
        return Err(AppError::bad("시각은 03:30 처럼 넣으세요"));
    }
    run(&state, &["av-schedule", &b.when, &b.time]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.av.schedule",
        &format!("{} {}", b.when, b.time),
        &ip,
    )
    .await;
    Ok(Json(av_view(&state).await?))
}

#[derive(Deserialize)]
pub struct QuarantineInput {
    pub n: u32,
    pub path: String,
}

/// POST /api/security/antivirus/quarantine — 찾은 파일을 격리함으로
pub async fn av_quarantine(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<QuarantineInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    if !b.path.starts_with('/') || b.path.contains('\n') || b.path.len() > 4096 {
        return Err(AppError::bad("잘못된 경로입니다"));
    }
    let n = b.n.to_string();
    run(&state, &["av-quarantine", &n, &b.path]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.av.quarantine",
        &b.path,
        &ip,
    )
    .await;
    Ok(Json(av_view(&state).await?))
}

#[derive(Deserialize)]
pub struct QidInput {
    pub id: String,
}

fn valid_qid(id: &str) -> AppResult<()> {
    let ok = id.len() == 23
        && id.as_bytes()[14] == b'-'
        && id[..14].bytes().all(|c| c.is_ascii_digit())
        && id[15..]
            .bytes()
            .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'));
    if ok {
        Ok(())
    } else {
        Err(AppError::bad("잘못된 격리 번호입니다"))
    }
}

/// POST /api/security/antivirus/restore — 격리한 파일을 원래 자리로
pub async fn av_restore(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<QidInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    valid_qid(&b.id)?;
    run(&state, &["av-restore", &b.id]).await?;
    audit::log(&state, Some(user.id), "security.av.restore", &b.id, &ip).await;
    Ok(Json(av_view(&state).await?))
}

/// POST /api/security/antivirus/delete — 격리한 파일을 완전히 지움
pub async fn av_delete(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<QidInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    valid_qid(&b.id)?;
    run(&state, &["av-delete", &b.id]).await?;
    audit::log(&state, Some(user.id), "security.av.delete", &b.id, &ip).await;
    Ok(Json(av_view(&state).await?))
}

/// 보안 점검용 요약 (ClamAV 상태 · 마지막 검사)
pub(crate) async fn av_summary(state: &AppState) -> Option<Value> {
    let out = helper::call_quiet(state, &["av-status"]).await.ok()?;
    (out.code == 0).then(|| av_json(&Kv::parse(&out.stdout)))
}

/// 10분마다 마지막 검사 결과 확인 → 감염 파일이 있으면 검사마다 한 번 알림
pub fn spawn_av_watch(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(180)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(600));
        loop {
            tick.tick().await;
            av_watch_once(&state).await;
        }
    });
}

/// 마지막 검사에서 감염 파일을 찾았고 아직 알리지 않았으면 알림 → 알렸으면 true
pub async fn av_watch_once(state: &AppState) -> bool {
    let Some(v) = av_summary(state).await else {
        return false;
    };
    let last = &v["last"];
    let infected = last["infected"].as_i64().unwrap_or(0);
    let Some(fin) = last["finished"].as_i64() else {
        return false;
    };
    if last["status"] != "infected" || infected == 0 {
        return false;
    }
    if !crate::notify::cooldown(state, &format!("av:{fin}"), 90 * 24 * 3600).await {
        return false;
    }
    let target = last["target"].as_str().unwrap_or("all");
    let body: String = v["found"]
        .as_array()
        .map(|a| {
            a.iter()
                .take(10)
                .map(|f| {
                    format!(
                        "{} — {}",
                        f["path"].as_str().unwrap_or(""),
                        f["sig"].as_str().unwrap_or("")
                    )
                })
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();
    crate::notify::emit(
        state,
        crate::notify::Event::new(
            "malware",
            "error",
            "바이러스 검사에서 감염 파일 {n}개를 찾았습니다 ({target})",
            json!({ "n": infected, "target": target }),
        )
        .body(body)
        .link("/security?tab=antivirus"),
    )
    .await;
    true
}

// ───────────────────────── 패널 접속자의 실제 IP ─────────────────────────

/// 패널 Nginx 가 실제 IP 를 복원할 때 믿는 앞단 프록시 (없으면 None)
pub(crate) async fn realip_proxy(state: &AppState) -> Option<String> {
    let out = helper::call_quiet(state, &["panel-realip-status"])
        .await
        .ok()?;
    Kv::parse(&out.stdout)
        .map
        .get("proxy")
        .filter(|s| !s.is_empty())
        .cloned()
}

/// X-Forwarded-For 에서 앞단 프록시가 본 원래 접속자 (패널 Nginx 가 끝에 프록시 주소를 붙임)
pub fn forwarded_client(headers: &HeaderMap, seen: &str) -> Option<IpAddr> {
    let xff = headers.get("x-forwarded-for")?.to_str().ok()?;
    let hops: Vec<IpAddr> = xff
        .split(',')
        .filter_map(|h| h.trim().parse::<IpAddr>().ok())
        .collect();
    // 맨 오른쪽은 패널 Nginx 가 붙인 지금 보이는 주소(프록시), 그 바로 앞이 프록시가 본 접속자.
    // 더 왼쪽 값은 접속자가 마음대로 넣을 수 있으므로 보지 않습니다.
    let seen: Option<IpAddr> = seen.parse().ok();
    match hops.as_slice() {
        [.., client, last] if Some(*last) == seen && Some(*client) != seen => Some(*client),
        _ => None,
    }
}

fn realip_json(proxy: Option<String>, seen: &str, fwd: Option<IpAddr>) -> Value {
    let private = seen.parse::<IpAddr>().map(is_private).unwrap_or(false);
    json!({
        "proxy": proxy,
        "seen_ip": seen,
        "seen_private": private,
        "forwarded": fwd.map(|i| i.to_string()),
    })
}

/// GET /api/security/realip — 지금 보이는 IP 와 앞단 프록시 설정
pub async fn realip_get(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let fwd = forwarded_client(&headers, &ip);
    Ok(Json(realip_json(realip_proxy(&state).await, &ip, fwd)))
}

#[derive(Deserialize)]
pub struct RealIpInput {
    /// 앞단 프록시 IP · 대역 (비우면 끔)
    #[serde(default)]
    pub proxy: String,
}

/// PUT /api/security/realip
pub async fn realip_put(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Json(b): Json<RealIpInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let proxy = if b.proxy.trim().is_empty() {
        None
    } else {
        let c = norm_cidr(&b.proxy).ok_or_else(|| {
            AppError::bad(format!(
                "IP 형식이 올바르지 않습니다: {} (예: 10.0.0.10)",
                b.proxy.trim()
            ))
        })?;
        if c.ends_with("/0") {
            return Err(AppError::bad("모든 주소를 프록시로 믿을 수는 없습니다"));
        }
        Some(c)
    };
    let fwd = forwarded_client(&headers, &ip);
    // 켜면 패널은 실제 IP 로 접속 제한을 검사 → 허용 목록에 없으면 먼저 넣어 스스로 잠기지 않게
    let mut added = None;
    if let (Some(p), Some(real)) = (&proxy, fwd) {
        let me_is_proxy = ip
            .parse::<IpAddr>()
            .is_ok_and(|me| panel_access::contains(p, me));
        let mut allow = panel_access::load(&state).await?;
        if me_is_proxy
            && !allow.is_empty()
            && !allow.iter().any(|c| panel_access::contains(c, real))
        {
            allow.push(real.to_string());
            panel_access::apply(&state, &allow).await?;
            added = Some(real.to_string());
        }
    }
    let arg = proxy.clone().unwrap_or_else(|| "none".into());
    run(&state, &["panel-realip", &arg]).await?;
    audit::log(&state, Some(user.id), "security.realip", &arg, &ip).await;
    notify(
        &state,
        "info",
        "패널 접속자 IP 확인 방식을 바꿨습니다",
        "logins",
    )
    .await;
    let mut v = realip_json(proxy, &ip, fwd);
    v["added_allow"] = json!(added);
    Ok(Json(v))
}

// ───────────────────────── 서버 재시작 ─────────────────────────

fn reboot_json(kv: &Kv) -> Value {
    json!({
        "scheduled": kv.on("scheduled"),
        "required": kv.on("required"),
        "uptime": kv.n("uptime"),
        "booted": kv.n("booted"),
    })
}

/// 서버 전체에 영향을 주는 동작 전에 내 비밀번호를 다시 확인 (틀리면 감사 기록)
async fn confirm_password(
    state: &AppState,
    user: &AuthUser,
    pw: &str,
    denied_action: &str,
    ip: &str,
) -> AppResult<()> {
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = ?")
        .bind(user.id)
        .fetch_one(&state.db)
        .await?;
    if password::verify(pw, &hash) {
        return Ok(());
    }
    audit::log(state, Some(user.id), denied_action, "bad password", ip).await;
    Err(AppError::bad("비밀번호가 올바르지 않습니다"))
}

/// GET /api/system/reboot — 예약 여부 · 재시작 필요 · 켜진 시간
pub async fn reboot_get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(reboot_json(
        &status(&state, "server-reboot-status").await?,
    )))
}

#[derive(Deserialize)]
pub struct RebootInput {
    /// 실수로 누르는 것을 막기 위해 내 비밀번호를 다시 확인
    pub password: String,
}

/// POST /api/system/reboot — 10초 뒤 재시작 (그 사이 취소 가능)
pub async fn reboot(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<RebootInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    confirm_password(&state, &user, &b.password, "system.reboot_denied", &ip).await?;
    run(&state, &["server-reboot", "10"]).await?;
    audit::log(&state, Some(user.id), "system.reboot", "in 10s", &ip).await;
    crate::notify::emit(
        &state,
        crate::notify::Event::new("security", "warning", "서버를 재시작합니다", json!({}))
            .body(format!("요청한 곳: {ip}"))
            .link("/"),
    )
    .await;
    Ok(Json(reboot_json(
        &status(&state, "server-reboot-status").await?,
    )))
}

/// POST /api/system/reboot/cancel
pub async fn reboot_cancel(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    run(&state, &["server-reboot-cancel"]).await?;
    audit::log(&state, Some(user.id), "system.reboot_cancel", "", &ip).await;
    Ok(Json(reboot_json(
        &status(&state, "server-reboot-status").await?,
    )))
}

// ───────────────────────── 패널 업데이트 ─────────────────────────

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn update_json(kv: &Kv, log: String) -> Value {
    let rc = kv.n("rc");
    let started = kv.n("started");
    let running = kv.on("running");
    // 유닛이 끝났는데 결과가 없음 = 업데이트가 중간에 끊김 (서버 재시작 등)
    let status = if running {
        "running"
    } else if started.is_none() {
        "none"
    } else {
        match rc {
            Some(0) => "done",
            Some(_) => "failed",
            None => "interrupted",
        }
    };
    json!({
        "status": status,
        "running": running,
        "installed": kv.s("installed"),
        "from": kv.s("from"),
        "to": kv.s("to"),
        "started": started,
        "finished": kv.n("finished"),
        "rc": rc,
        "log": log,
    })
}

async fn update_view(state: &AppState) -> AppResult<Value> {
    let kv = status(state, "panel-update-status").await?;
    let log = helper::call_quiet(state, &["panel-update-log", "300"])
        .await
        .map(|o| o.stdout)
        .unwrap_or_default();
    let mut v = update_json(&kv, log);
    v["current"] = json!(env!("CARGO_PKG_VERSION"));
    Ok(v)
}

/// GET /api/system/update — 업데이트 진행 상황 · 마지막 결과 · 기록
pub async fn update_get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(update_view(&state).await?))
}

#[derive(Deserialize)]
pub struct UpdateInput {
    pub password: String,
}

/// POST /api/system/update — sudo rpanel-update 를 뒤에서 실행 (백업 · 실패 시 자동 되돌리기 포함)
pub async fn update_start(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<UpdateInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    confirm_password(&state, &user, &b.password, "system.update_denied", &ip).await?;
    run(&state, &["panel-update-start"]).await?;
    let from = env!("CARGO_PKG_VERSION");
    audit::log(
        &state,
        Some(user.id),
        "system.update",
        &format!("from v{from}"),
        &ip,
    )
    .await;
    crate::notify::emit(
        &state,
        crate::notify::Event::new(
            "security",
            "info",
            "패널 업데이트를 시작했습니다",
            json!({}),
        )
        .body(format!("v{from} · 요청한 곳: {ip}"))
        .link("/"),
    )
    .await;
    Ok(Json(update_view(&state).await?))
}

/// 2분마다: 끝난 업데이트가 있으면 결과를 한 번 알림 (업데이트 뒤 패널이 다시 시작돼도)
pub fn spawn_update_watch(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(20)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(120));
        loop {
            tick.tick().await;
            update_watch_once(&state).await;
        }
    });
}

/// 끝난 업데이트를 아직 알리지 않았으면 알림 → 알렸으면 true
pub async fn update_watch_once(state: &AppState) -> bool {
    let Ok(out) = helper::call_quiet(state, &["panel-update-status"]).await else {
        return false;
    };
    if out.code != 0 {
        return false;
    }
    let v = update_json(&Kv::parse(&out.stdout), String::new());
    let Some(started) = v["started"].as_i64() else {
        return false;
    };
    let status = v["status"].as_str().unwrap_or("");
    if !matches!(status, "done" | "failed") {
        return false;
    }
    // 하루 넘은 결과는 알리지 않음 (오래된 기록으로 울리지 않게)
    if v["finished"]
        .as_i64()
        .is_some_and(|f| unix_now() - f > 24 * 3600)
    {
        return false;
    }
    if !crate::notify::cooldown(state, &format!("update:{started}"), 30 * 24 * 3600).await {
        return false;
    }
    let ev = if status == "done" {
        let to = v["to"]
            .as_str()
            .unwrap_or("")
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_string();
        crate::notify::Event::new(
            "security",
            "info",
            "패널을 {to} 로 업데이트했습니다",
            json!({ "to": to }),
        )
    } else {
        crate::notify::Event::new(
            "security",
            "error",
            "패널 업데이트에 실패했습니다 (이전 버전으로 되돌림)",
            json!({}),
        )
        .body(format!(
            "종료 코드 {} — 대시보드의 업데이트 기록을 확인하세요",
            v["rc"]
        ))
    };
    crate::notify::emit(state, ev.link("/")).await;
    true
}

// ───────────────────────── 서버 SSH ─────────────────────────

fn split3(v: &str) -> (String, String, String, String) {
    let mut it = v.splitn(4, '\t');
    (
        it.next().unwrap_or("").to_string(),
        it.next().unwrap_or("").to_string(),
        it.next().unwrap_or("").to_string(),
        it.next().unwrap_or("").to_string(),
    )
}

/// sshd -T 는 prohibit-password 를 옛 이름(without-password)으로 보여 줌
fn root_login_name(s: &str) -> &str {
    match s {
        "without-password" | "prohibit-password" => "prohibit-password",
        "no" => "no",
        "yes" => "yes",
        "forced-commands-only" => "forced-commands-only",
        _ => "prohibit-password",
    }
}

async fn ssh_view(state: &AppState) -> AppResult<Value> {
    let kv = status(state, "ssh-status").await?;
    let mut admins = Vec::new();
    for a in kv.each("admin") {
        let user = a.split('\t').next().unwrap_or("").to_string();
        if user.is_empty() {
            continue;
        }
        let keys: Vec<Value> = match helper::call_quiet(state, &["ssh-keys", &user]).await {
            Ok(o) if o.code == 0 => Kv::parse(&o.stdout)
                .each("key")
                .map(split3)
                .map(|(_, ty, fp, comment)| json!({ "type": ty, "fingerprint": fp, "comment": comment }))
                .collect(),
            _ => Vec::new(),
        };
        admins.push(json!({ "user": user, "keys": keys }));
    }
    let key_total: usize = admins
        .iter()
        .map(|a| a["keys"].as_array().map_or(0, Vec::len))
        .sum();
    Ok(json!({
        "port": kv.n("port").unwrap_or(22),
        "password_login": kv.s("password") != "no",
        "root_login": root_login_name(kv.s("root_login")),
        "sites_password": kv.on("sites_password") || kv.s("password") != "no",
        "managed": kv.on("managed"),
        "socket": kv.on("socket"),
        "ufw": kv.on("ufw"),
        "admins": admins,
        "key_total": key_total,
    }))
}

/// GET /api/security/ssh — 포트 · 로그인 방식 · 관리 계정 SSH 키
pub async fn ssh_get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(ssh_view(&state).await?))
}

#[derive(Deserialize)]
pub struct SshConfigInput {
    /// 내 패널 비밀번호 (다시 확인)
    pub password: String,
    pub port: u32,
    pub password_login: bool,
    #[serde(default = "prohibit")]
    pub root_login: String,
    /// 비밀번호 로그인을 꺼도 사이트 계정(SFTP)은 비밀번호 허용
    #[serde(default = "yes")]
    pub sites_password: bool,
}
fn prohibit() -> String {
    "prohibit-password".into()
}

/// PUT /api/security/ssh — 포트 · 비밀번호 로그인 · root 로그인
pub async fn ssh_put(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<SshConfigInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    if !(1..=65535).contains(&b.port) {
        return Err(AppError::bad("SSH 포트는 1~65535 사이로 정하세요"));
    }
    if !matches!(b.root_login.as_str(), "prohibit-password" | "no" | "yes") {
        return Err(AppError::bad(
            "root 로그인은 prohibit-password · no · yes 중 하나입니다",
        ));
    }
    if !b.password_login && b.root_login == "yes" {
        return Err(AppError::bad(
            "비밀번호 로그인을 끄면 root 는 키로만 또는 막기를 고르세요",
        ));
    }
    confirm_password(&state, &user, &b.password, "security.ssh_denied", &ip).await?;
    let before = ssh_view(&state).await?;
    let port = b.port.to_string();
    let pw = if b.password_login { "yes" } else { "no" };
    let sites = if b.sites_password { "1" } else { "0" };
    run(&state, &["ssh-config", &port, pw, &b.root_login, sites]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.ssh",
        &format!(
            "port {}→{port} password={pw} root={} sites_password={sites}",
            before["port"], b.root_login
        ),
        &ip,
    )
    .await;
    notify(&state, "warning", "서버 SSH 설정을 바꿨습니다", "ssh").await;
    Ok(Json(ssh_view(&state).await?))
}

#[derive(Deserialize)]
pub struct SshKeyInput {
    pub user: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub fingerprint: String,
    /// 키 추가에만: 내 패널 비밀번호 (키는 서버 root 권한과 같으므로)
    #[serde(default)]
    pub password: String,
}

fn valid_unix_user(u: &str) -> AppResult<()> {
    let ok = !u.is_empty()
        && u.len() <= 32
        && u.bytes()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c == b'_')
        && u.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-');
    if ok {
        Ok(())
    } else {
        Err(AppError::bad("잘못된 계정 이름입니다"))
    }
}

/// POST /api/security/ssh/keys — 관리 계정에 SSH 공개 키 추가
pub async fn ssh_key_add(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<SshKeyInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    valid_unix_user(&b.user)?;
    let key = b.key.trim();
    if key.is_empty() || key.contains('\n') || key.len() > 9000 {
        return Err(AppError::bad(
            "공개 키 한 줄을 붙여 넣으세요 (.pub 파일 내용)",
        ));
    }
    if key.contains("PRIVATE KEY") {
        return Err(AppError::bad(
            "개인 키입니다. 공개 키(.pub 파일 내용)를 넣으세요 — 개인 키는 절대 다른 곳에 붙여 넣지 마세요",
        ));
    }
    confirm_password(&state, &user, &b.password, "security.ssh_denied", &ip).await?;
    run(&state, &["ssh-key-add", &b.user, key]).await?;
    let comment = key.split_whitespace().nth(2).unwrap_or("");
    audit::log(
        &state,
        Some(user.id),
        "security.ssh.key_add",
        &format!("{} {comment}", b.user),
        &ip,
    )
    .await;
    notify(&state, "warning", "서버 SSH 키를 추가했습니다", "ssh").await;
    Ok(Json(ssh_view(&state).await?))
}

/// POST /api/security/ssh/keys/remove
pub async fn ssh_key_remove(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<SshKeyInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    valid_unix_user(&b.user)?;
    let fp = b.fingerprint.trim();
    if !fp.starts_with("SHA256:") || fp.len() != 50 {
        return Err(AppError::bad("잘못된 키 지문입니다"));
    }
    run(&state, &["ssh-key-remove", &b.user, fp]).await?;
    audit::log(
        &state,
        Some(user.id),
        "security.ssh.key_remove",
        &format!("{} {fp}", b.user),
        &ip,
    )
    .await;
    Ok(Json(ssh_view(&state).await?))
}

/// 사이트 계정 접속 안내에 쓸 SSH 포트 (못 읽으면 22)
pub(crate) async fn ssh_port(state: &AppState) -> u32 {
    match helper::call_quiet(state, &["ssh-port"]).await {
        Ok(o) if o.code == 0 => o.stdout.trim().parse().unwrap_or(22),
        _ => 22,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kv_parse_repeated() {
        let kv = Kv::parse(
            "installed=1\nactive=1\njail=sshd\njail.sshd.banned=2\nban=sshd 198.51.100.7\nban=sshd 2001:db8::1\njail=recidive\n",
        );
        let v = f2b_json(&kv, &F2bSettings::default(), &[]);
        assert_eq!(v["installed"], true);
        assert_eq!(v["jails"].as_array().unwrap().len(), 2);
        assert_eq!(v["jails"][0]["banned"], 2);
        assert_eq!(v["jails"][1]["banned"], 0);
        assert_eq!(v["bans"][1]["ip"], "2001:db8::1");
    }

    #[test]
    fn f2b_settings_checked() {
        let ok = F2bSettings {
            ignore: vec![
                " 10.0.0.1/32 ".into(),
                "".into(),
                "10.0.0.1".into(),
                "203.0.113.0/24".into(),
            ],
            ..Default::default()
        }
        .check()
        .unwrap();
        assert_eq!(ok.ignore, vec!["10.0.0.1", "203.0.113.0/24"]);
        for bad in [
            F2bSettings {
                bantime: 10,
                ..Default::default()
            },
            F2bSettings {
                findtime: 100_000,
                ..Default::default()
            },
            F2bSettings {
                maxretry: 0,
                ..Default::default()
            },
            F2bSettings {
                ignore: vec!["1.2.3.4;x".into()],
                ..Default::default()
            },
        ] {
            assert!(bad.check().is_err());
        }
    }

    #[test]
    fn av_parse() {
        let kv = Kv::parse(
            "installed=1\ndb_ready=1\nrunning=0\nschedule=weekly 02:15\nlast.status=infected\nlast.infected=1\nlast.finished=1700000000\nfound=1\t1\tPhp.Webshell-1\t/home/a/b c.php\nq=20261113000306-48a66a0b\t1700000001\tEicar\t/tmp/e.txt\nhist=1700000000\tall\tinfected\t1\t42\n",
        );
        let v = av_json(&kv);
        assert_eq!(v["schedule"]["when"], "weekly");
        assert_eq!(v["schedule"]["time"], "02:15");
        assert_eq!(v["found"][0]["path"], "/home/a/b c.php");
        assert_eq!(v["found"][0]["exists"], true);
        assert_eq!(v["quarantine"][0]["sig"], "Eicar");
        assert_eq!(v["history"][0]["scanned"], 42);
        assert_eq!(v["last"]["infected"], 1);
        assert_eq!(av_json(&Kv::parse("installed=0\n"))["last"], Value::Null);
        let run = av_json(&Kv::parse(
            "installed=1\nrunning=1\nprogress.done=200\nprogress.total=1000\n",
        ));
        assert_eq!(run["progress"], json!({"done": 200, "total": 1000}));
        let cut = av_json(&Kv::parse("running=0\nlast.status=interrupted\nlast.reason=oom\nlast.quick=1\nfreshclam_error=403 from CDN\n"));
        assert_eq!(cut["progress"], Value::Null);
        assert_eq!(cut["last"]["reason"], "oom");
        assert_eq!(cut["freshclam_error"], json!(["403 from CDN"]));
        assert_eq!(
            av_json(&Kv::parse("schedule=off\n"))["schedule"]["when"],
            "off"
        );
    }

    #[test]
    fn hhmm_and_qid() {
        assert!(valid_hhmm("04:00") && valid_hhmm("23:59") && valid_hhmm("00:00"));
        for bad in ["24:00", "4:00", "04:60", "0a:00", "04-00", "+4:00", "04:+1"] {
            assert!(!valid_hhmm(bad), "{bad}");
        }
        assert!(valid_qid("20261113000306-48a66a0b").is_ok());
        assert!(valid_qid("20261113000306-48a66a0B").is_err());
        assert!(valid_qid("../../etc/passwd").is_err());
    }

    #[test]
    fn real_client_from_forwarded_for() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "203.0.113.9, 10.0.0.10".parse().unwrap());
        assert_eq!(
            forwarded_client(&h, "10.0.0.10"),
            Some("203.0.113.9".parse().unwrap())
        );
        // 위조된 왼쪽 값보다 프록시가 붙인 오른쪽 값을 먼저
        h.insert(
            "x-forwarded-for",
            "1.1.1.1, 203.0.113.9, 10.0.0.10".parse().unwrap(),
        );
        assert_eq!(
            forwarded_client(&h, "10.0.0.10"),
            Some("203.0.113.9".parse().unwrap())
        );
        // 같은 내부망에서 프록시를 거쳐 온 경우도
        h.insert("x-forwarded-for", "192.168.0.5, 10.0.0.10".parse().unwrap());
        assert_eq!(
            forwarded_client(&h, "10.0.0.10"),
            Some("192.168.0.5".parse().unwrap())
        );
        // 이미 실제 IP 로 보이면 (Nginx 가 복원함) 따로 볼 것 없음
        h.insert(
            "x-forwarded-for",
            "203.0.113.9, 203.0.113.9".parse().unwrap(),
        );
        assert_eq!(forwarded_client(&h, "203.0.113.9"), None);
        h.insert("x-forwarded-for", "10.0.0.10".parse().unwrap());
        assert_eq!(forwarded_client(&h, "10.0.0.10"), None);
        assert_eq!(forwarded_client(&HeaderMap::new(), "10.0.0.10"), None);
    }

    #[test]
    fn private_ranges() {
        for p in [
            "10.0.0.10",
            "192.168.1.2",
            "172.16.0.1",
            "100.100.1.1",
            "127.0.0.1",
            "fd00::1",
            "fe80::1",
        ] {
            assert!(is_private(p.parse().unwrap()), "{p}");
        }
        for p in ["203.0.113.9", "8.8.8.8", "100.128.0.1", "2001:db8::1"] {
            assert!(!is_private(p.parse().unwrap()), "{p}");
        }
    }

    #[test]
    fn update_status_mapping() {
        let st = |s: &str| update_json(&Kv::parse(s), String::new())["status"].clone();
        assert_eq!(st("running=0\n"), "none");
        assert_eq!(st("running=1\nstarted=1\n"), "running");
        assert_eq!(
            st("running=0\nstarted=1\nfinished=2\nrc=0\nto=v0.21.0 2026-11-13 ab12cd3\n"),
            "done"
        );
        assert_eq!(st("running=0\nstarted=1\nfinished=2\nrc=1\n"), "failed");
        assert_eq!(st("running=0\nstarted=1\n"), "interrupted");
    }

    #[test]
    fn ssh_names() {
        assert_eq!(root_login_name("without-password"), "prohibit-password");
        assert_eq!(root_login_name("no"), "no");
        assert!(
            valid_unix_user("root").is_ok()
                && valid_unix_user("admin1").is_ok()
                && valid_unix_user("_svc").is_ok()
        );
        for bad in ["", "Root", "a b", "../x", "a;b", "1abc", &"a".repeat(33)] {
            assert!(valid_unix_user(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn helper_error_text() {
        let e = anyhow::anyhow!("명령 실패 (exit 1): sudo … — rpanel-helper: 이미 검사 중입니다\n");
        assert_eq!(helper_error(&e), "이미 검사 중입니다");
    }
}
