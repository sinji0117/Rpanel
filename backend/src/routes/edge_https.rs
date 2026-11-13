//! 앞단 프록시(Nginx Proxy Manager 등)가 처리하는 HTTPS
//!
//! 앞단 프록시 모드에서는 인증서가 이 서버가 아니라 앞단에 있어, 패널은 사이트를 "HTTPS 없음"으로 봅니다.
//! 여기서 "HTTPS 는 앞단 프록시가 처리" 를 켜면, 각 사이트 도메인 이름으로 앞단에 직접 접속해
//! 인증서가 맞는지 · 언제 만료되는지 확인하고, 보안 점검 · SSL 탭 · 인증서 만료 알림이 그 결과를 씁니다.

use std::{collections::BTreeMap, net::IpAddr};

use axum::{extract::State, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    audit,
    auth::{AuthUser, ClientIp},
    deploy::helper,
    error::{AppError, AppResult},
    models::App,
    state::AppState,
};

const KEY: &str = "edge_https";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EdgeSettings {
    #[serde(default)]
    pub enabled: bool,
    /// auto: 앞단 프록시 IP 로 바로 (없으면 도메인) · dns: 도메인 주소로 · 그 밖: 그 IP 로
    #[serde(default = "auto")]
    pub via: String,
    #[serde(default)]
    pub checked_at: Option<i64>,
    /// 사이트 id → 마지막 확인 결과
    #[serde(default)]
    pub results: BTreeMap<u64, EdgeResult>,
}

fn auto() -> String {
    "auto".into()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EdgeResult {
    pub domain: String,
    pub ok: bool,
    #[serde(default)]
    pub not_after: Option<i64>,
    #[serde(default)]
    pub issuer: String,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub via: String,
    pub checked_at: i64,
}

impl EdgeResult {
    pub fn days_left(&self, now: i64) -> Option<i64> {
        self.not_after.map(|t| (t - now).div_euclid(86_400))
    }
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub async fn load(state: &AppState) -> EdgeSettings {
    let v: Option<String> = sqlx::query_scalar("SELECT v FROM panel_settings WHERE k = ?")
        .bind(KEY)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    v.and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| EdgeSettings {
            via: auto(),
            ..Default::default()
        })
}

async fn save(state: &AppState, s: &EdgeSettings) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO panel_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)",
    )
    .bind(KEY)
    .bind(serde_json::to_string(s).map_err(|e| AppError::Internal(e.into()))?)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// 앞단이 HTTPS 를 맡는 사이트: 도메인이 있고 이 서버에 인증서가 없는 사이트
async fn edge_sites(state: &AppState) -> AppResult<Vec<App>> {
    Ok(sqlx::query_as::<_, App>(sqlx::AssertSqlSafe(format!(
        "SELECT {} FROM apps WHERE domains <> '' AND ssl_mode = 'none' ORDER BY name",
        crate::models::APP_COLUMNS
    )))
    .fetch_all(&state.db)
    .await?)
}

/// 접속할 곳: 하나의 IP 또는 "none"(도메인 주소로)
async fn connect_target(state: &AppState, via: &str) -> String {
    let single = |s: &str| s.trim().parse::<IpAddr>().ok().map(|i| i.to_string());
    match via {
        "dns" => "none".into(),
        "auto" => {
            if let Some(p) = crate::routes::protect::realip_proxy(state)
                .await
                .and_then(|p| single(&p))
            {
                return p;
            }
            single(&state.cfg.trusted_proxy).unwrap_or_else(|| "none".into())
        }
        ip => single(ip).unwrap_or_else(|| "none".into()),
    }
}

fn parse_check(domain: &str, out: &str, at: i64) -> EdgeResult {
    let mut r = EdgeResult {
        domain: domain.to_string(),
        checked_at: at,
        ..Default::default()
    };
    for l in out.lines() {
        if let Some((k, v)) = l.split_once('=') {
            match k {
                "ok" => r.ok = v == "1",
                "not_after" => r.not_after = v.trim().parse().ok(),
                "issuer" => r.issuer = v.to_string(),
                "error" => r.error = v.to_string(),
                "via" => r.via = v.to_string(),
                _ => {}
            }
        }
    }
    if !r.ok && r.error.is_empty() {
        r.error = "확인하지 못했습니다".into();
    }
    r
}

/// 앞단이 맡는 사이트를 모두 확인하고 저장
pub async fn check_all(state: &AppState) -> AppResult<EdgeSettings> {
    let mut s = load(state).await;
    let sites = edge_sites(state).await?;
    let target = connect_target(state, &s.via).await;
    let at = now();
    let jobs = sites.iter().take(60).filter_map(|a| {
        let domain = a.domain_list().first()?.to_string();
        let target = target.clone();
        Some(async move {
            let out = helper::call_quiet(state, &["tls-check", &domain, &target])
                .await
                .map(|o| {
                    if o.code == 0 {
                        o.stdout
                    } else {
                        format!("ok=0\nerror={}", o.stderr.trim())
                    }
                })
                .unwrap_or_else(|e| format!("ok=0\nerror={e}"));
            (a.id, parse_check(&domain, &out, at))
        })
    });
    let results: BTreeMap<u64, EdgeResult> =
        futures::future::join_all(jobs).await.into_iter().collect();
    s.results = results;
    s.checked_at = Some(at);
    save(state, &s).await?;
    Ok(s)
}

async fn view(state: &AppState) -> AppResult<Value> {
    let s = load(state).await;
    let sites = edge_sites(state).await?;
    let t = now();
    let list: Vec<Value> = sites
        .iter()
        .map(|a| {
            let r = s.results.get(&a.id);
            json!({
                "id": a.id,
                "name": a.name,
                "domain": a.domain_list().first().copied().unwrap_or(""),
                "result": r.map(|r| json!({
                    "ok": r.ok,
                    "days": r.days_left(t),
                    "not_after": r.not_after,
                    "issuer": r.issuer,
                    "error": r.error,
                    "via": r.via,
                    "checked_at": r.checked_at,
                })),
            })
        })
        .collect();
    Ok(json!({
        "edge_mode": state.cfg.edge_mode,
        "enabled": s.enabled,
        "via": s.via,
        "connect": connect_target(state, &s.via).await,
        "checked_at": s.checked_at,
        "sites": list,
    }))
}

/// GET /api/system/edge-https
pub async fn get(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    Ok(Json(view(&state).await?))
}

#[derive(Deserialize)]
pub struct EdgeInput {
    pub enabled: bool,
    #[serde(default = "auto")]
    pub via: String,
}

/// PUT /api/system/edge-https — 켜면 바로 한 번 확인
pub async fn put(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(b): Json<EdgeInput>,
) -> AppResult<Json<Value>> {
    user.require_admin()?;
    let via = b.via.trim().to_string();
    if !matches!(via.as_str(), "auto" | "dns") && via.parse::<IpAddr>().is_err() {
        return Err(AppError::bad(
            "확인할 곳은 자동 · 도메인 주소 · 앞단 프록시 IP(예: 10.0.0.10) 중 하나입니다",
        ));
    }
    let mut s = load(&state).await;
    s.enabled = b.enabled;
    s.via = via.clone();
    save(&state, &s).await?;
    if b.enabled {
        check_all(&state).await?;
    }
    audit::log(
        &state,
        Some(user.id),
        "system.edge_https",
        &format!("{} via={via}", if b.enabled { "on" } else { "off" }),
        &ip,
    )
    .await;
    Ok(Json(view(&state).await?))
}

/// POST /api/system/edge-https/check — 지금 확인
pub async fn check(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<Value>> {
    user.require_admin()?;
    if !load(&state).await.enabled {
        return Err(AppError::bad(
            "먼저 'HTTPS 는 앞단 프록시가 처리' 를 켜세요",
        ));
    }
    check_all(&state).await?;
    Ok(Json(view(&state).await?))
}

/// 보안 점검 · SSL 탭 · 만료 알림용: 켜져 있을 때만, 사이트 id → (이름, 결과)
pub async fn results(state: &AppState) -> Option<Vec<(u64, String, EdgeResult)>> {
    let s = load(state).await;
    if !s.enabled {
        return None;
    }
    let sites = edge_sites(state).await.ok()?;
    Some(
        sites
            .into_iter()
            .filter_map(|a| {
                s.results
                    .get(&a.id)
                    .map(|r| (a.id, a.name.clone(), r.clone()))
            })
            .collect(),
    )
}

/// 사이트 하나의 결과 (SSL 탭)
pub async fn for_app(state: &AppState, app_id: u64) -> Value {
    let s = load(state).await;
    if !s.enabled {
        return Value::Null;
    }
    let t = now();
    match s.results.get(&app_id) {
        Some(r) => json!({
            "enabled": true,
            "ok": r.ok,
            "days": r.days_left(t),
            "issuer": r.issuer,
            "error": r.error,
            "checked_at": r.checked_at,
        }),
        None => json!({ "enabled": true }),
    }
}

/// 6시간마다 다시 확인 → 확인에 실패한 사이트가 있으면 하루 한 번 알림 (만료 임박은 인증서 만료 알림이 맡음)
pub fn spawn_watch(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(300)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(6 * 3600));
        loop {
            tick.tick().await;
            watch_once(&state).await;
        }
    });
}

pub async fn watch_once(state: &AppState) -> bool {
    if !load(state).await.enabled {
        return false;
    }
    let Ok(s) = check_all(state).await else {
        return false;
    };
    let failed: Vec<String> = s
        .results
        .values()
        .filter(|r| !r.ok)
        .map(|r| format!("{} — {}", r.domain, r.error))
        .collect();
    if failed.is_empty() {
        return false;
    }
    let day = now() / 86_400;
    if !crate::notify::cooldown(state, &format!("edge-https:{day}"), 86_400).await {
        return false;
    }
    crate::notify::emit(
        state,
        crate::notify::Event::new(
            "cert_expiry",
            "error",
            "앞단 프록시 HTTPS 확인에 실패한 사이트가 있습니다 ({n}개)",
            json!({ "n": failed.len() }),
        )
        .body(failed.join("\n"))
        .link("/settings#edge-https"),
    )
    .await;
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_results() {
        let r = parse_check(
            "shop.example.com",
            "ok=1\nnot_after=1796269910\nissuer=Let's Encrypt\nvia=10.0.0.10\n",
            1_794_000_000,
        );
        assert!(r.ok);
        assert_eq!(r.days_left(1_794_000_000), Some(26));
        assert_eq!(r.issuer, "Let's Encrypt");
        let bad = parse_check(
            "x.example.com",
            "ok=0\nerror=인증서 확인 실패: hostname mismatch\n",
            1,
        );
        assert!(!bad.ok);
        assert!(bad.error.contains("hostname"));
        let empty = parse_check("x.example.com", "", 1);
        assert!(!empty.ok && !empty.error.is_empty());
        // 지난 인증서는 음수
        let old = EdgeResult {
            not_after: Some(1000),
            ..Default::default()
        };
        assert_eq!(old.days_left(1000 + 86_400 * 3), Some(-3));
    }
}
