//! 서버 보호 통합 시나리오 — 실제 MariaDB + Redis, 서버(rpanel-helper)는 상태를 기억하는 가짜로.
//!
//!   RPANEL_TEST_DATABASE_URL=mysql://rpanel:pw@127.0.0.1:3306/rpanel_test \
//!   RPANEL_TEST_REDIS_URL=redis://:pw@127.0.0.1:6379/15 \
//!   cargo test --test server_protect -- --nocapture
//!
//! 관리자가 겪는 순서대로 검사합니다:
//!   보안 점검(처음) → fail2ban 켜기 → 자동 보안 업데이트 켜기 → 보안 점검 반영 확인
//!   → 바이러스 검사 설치·검사·알림·격리·되돌리기·삭제·예약 → 접속자 실제 IP → 서버 재시작 → 패널 업데이트
//!   → 보기 전용 계정은 모두 거부 → 감사 기록 · 알림
//! 가짜 서버가 받은 root 명령(인자)도 하나하나 확인합니다. 환경변수가 없으면 건너뜁니다.
//! ⚠ 테스트 DB 와 Redis DB 의 모든 데이터를 지웁니다.

use std::{
    path::Path,
    sync::{Arc, Mutex},
};

use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    Router,
};
use futures::future::BoxFuture;
use http_body_util::BodyExt;
use rpanel::{
    config::Config,
    deploy::{
        executor::{CmdOutput, CmdSpec, DryRunExecutor, Executor},
        logsink::LogSink,
    },
    routes,
};
use serde_json::{json, Value};
use tower::ServiceExt;

// ───────────────────────── 가짜 서버 ─────────────────────────

#[derive(Default)]
struct Server {
    /// rpanel-helper 에 넘어간 인자 (명령 이름부터)
    calls: Vec<Vec<String>>,
    f2b_installed: bool,
    f2b_active: bool,
    f2b_args: Vec<String>,
    bans: Vec<(String, String)>,
    au_installed: bool,
    au_enabled: bool,
    au_scope: String,
    au_reboot: bool,
    au_time: String,
    au_running: bool,
    av_installed: bool,
    av_last: Vec<String>,
    av_found: Vec<(String, String)>,
    av_quarantine: Vec<(String, String, String)>,
    av_schedule: String,
    realip: Option<String>,
    reboot_scheduled: bool,
    update_running: bool,
    update_state: Vec<String>,
    av_progress: Option<(u64, u64)>,
    ssh_port: u32,
    ssh_password: bool,
    ssh_keys: Vec<(String, String, String)>,
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}

impl Server {
    /// helper 명령 하나에 대한 응답 (Ok = stdout, Err = helper 오류 메시지)
    fn helper(&mut self, a: &[String]) -> Result<String, String> {
        let arg = |i: usize| a.get(i).map(String::as_str).unwrap_or("");
        let b = |v: bool| if v { "1" } else { "0" };
        Ok(match arg(0) {
            "security-scan" => format!(
                "ufw=active\nssh_root=no\nssh_password={}\nssh_port={}\nfail2ban={}\nunattended={}\n",
                if self.ssh_port == 0 || self.ssh_password { "yes" } else { "no" },
                if self.ssh_port == 0 { 22 } else { self.ssh_port },
                if self.f2b_active { "active" } else { "inactive" },
                if self.au_enabled { "on" } else { "off" },
            ),
            // ── fail2ban ──
            "fail2ban-status" => {
                if !self.f2b_installed {
                    return Ok("installed=0\n".into());
                }
                let mut o = format!(
                    "installed=1\nversion=1.0.2\nactive={0}\nenabled={0}\nssh_port=22\nmanaged=1\n",
                    b(self.f2b_active)
                );
                if self.f2b_active {
                    for j in ["sshd", "recidive"] {
                        let n = self.bans.iter().filter(|(jj, _)| jj == j).count();
                        o += &format!("jail={j}\njail.{j}.failed=1\njail.{j}.failed_total=40\njail.{j}.banned={n}\njail.{j}.banned_total=12\n");
                        for (_, ip) in self.bans.iter().filter(|(jj, _)| jj == j) {
                            o += &format!("ban={j} {ip}\n");
                        }
                    }
                }
                o
            }
            "fail2ban-enable" => {
                self.f2b_installed = true;
                self.f2b_active = true;
                self.f2b_args = a[1..].to_vec();
                if self.bans.is_empty() {
                    self.bans.push(("sshd".into(), "198.51.100.7".into()));
                }
                "OK fail2ban\n".into()
            }
            "fail2ban-disable" => {
                self.f2b_active = false;
                "OK\n".into()
            }
            "fail2ban-ban" => {
                self.bans.push((arg(1).into(), arg(2).into()));
                "OK\n".into()
            }
            "fail2ban-unban" => {
                self.bans.retain(|(_, ip)| ip != arg(1));
                "OK\n".into()
            }
            // ── 자동 업데이트 ──
            "autoupdate-status" => format!(
                "installed={}\nenabled={}\nmanaged=1\nscope={}\nreboot={}\nreboot_time={}\nremove_unused=true\nreboot_required=1\nreboot_pkgs=linux-image-6.8.0-49-generic\nrunning={}\nlast_run=2026-11-13 06:10:01\nlast_upgraded=All upgrades installed\npending=3\npending_security=1\n",
                b(self.au_installed),
                b(self.au_enabled),
                if self.au_scope.is_empty() { "security" } else { &self.au_scope },
                self.au_reboot,
                if self.au_time.is_empty() { "04:00" } else { &self.au_time },
                b(self.au_running),
            ),
            "autoupdate-set" => {
                self.au_installed = true;
                self.au_enabled = arg(1) == "on";
                self.au_scope = arg(2).into();
                self.au_reboot = arg(3) == "1";
                self.au_time = arg(4).into();
                "OK\n".into()
            }
            "autoupdate-run" => {
                if self.au_running {
                    return Err("이미 실행 중입니다".into());
                }
                self.au_running = true;
                "OK started\n".into()
            }
            "autoupdate-log" => "2026-11-13 06:10:01,000 INFO All upgrades installed\n".into(),
            // ── 바이러스 검사 ──
            "av-status" => {
                let mut o = format!(
                    "installed={}\nmem_mb=3900\nswap_mb=0\nrunning={}\n",
                    b(self.av_installed),
                    b(self.av_progress.is_some())
                );
                if let Some((done, total)) = self.av_progress {
                    o += &format!("progress.done={done}\nprogress.total={total}\n");
                }
                if self.av_installed {
                    o += &format!("version=1.4.3\nfreshclam=1\ndb_ready=1\ndb_time={}\n", now() - 3600);
                }
                o += &if self.av_schedule.is_empty() { "schedule=off\n".to_string() } else { format!("schedule={}\n", self.av_schedule) };
                for l in &self.av_last {
                    o += &format!("last.{l}\n");
                }
                for (i, (sig, path)) in self.av_found.iter().enumerate() {
                    let exists = !self.av_quarantine.iter().any(|(_, p, _)| p == path);
                    o += &format!("found={}\t{}\t{sig}\t{path}\n", i + 1, b(exists));
                }
                for (id, path, sig) in &self.av_quarantine {
                    o += &format!("q={id}\t{}\t{sig}\t{path}\n", now());
                }
                o
            }
            "av-install" => {
                self.av_installed = true;
                "OK clamav\n".into()
            }
            "av-scan" => {
                if !self.av_installed {
                    return Err("ClamAV 가 설치되어 있지 않습니다".into());
                }
                // 검사가 바로 끝난 것으로: 웹셸 1개
                let t = now();
                self.av_last = vec![
                    format!("started={t}"),
                    format!("finished={t}"),
                    format!("target={}", arg(1)),
                    "status=infected".into(),
                    "infected=1".into(),
                    "scanned=842".into(),
                    "by=panel".into(),
                ];
                self.av_found = vec![(
                    "Php.Webshell.Generic".into(),
                    "/home/shop/htdocs/up load.php".into(),
                )];
                format!("OK started {}\n", arg(1))
            }
            "av-quarantine" => {
                let n: usize = arg(1).parse().map_err(|_| "잘못된 번호".to_string())?;
                match self.av_found.get(n.wrapping_sub(1)) {
                    Some((sig, path)) if path == arg(2) => {
                        let id = "20261113063000-0a1b2c3d".to_string();
                        self.av_quarantine.push((id.clone(), path.clone(), sig.clone()));
                        format!("OK {id}\n")
                    }
                    _ => return Err("목록이 바뀌었습니다 (새로고침하세요)".into()),
                }
            }
            "av-restore" | "av-delete" => {
                let before = self.av_quarantine.len();
                self.av_quarantine.retain(|(id, _, _)| id != arg(1));
                if before == self.av_quarantine.len() {
                    return Err(format!("격리함에 없습니다: {}", arg(1)));
                }
                "OK\n".into()
            }
            "av-schedule" => {
                self.av_schedule = if arg(1) == "off" { String::new() } else { format!("{} {}", arg(1), arg(2)) };
                "OK\n".into()
            }
            // ── 실제 IP · 접속 제한 · 재시작 ──
            "panel-realip-status" => self.realip.as_ref().map(|p| format!("proxy={p}\n")).unwrap_or_default(),
            "panel-realip" => {
                self.realip = (arg(1) != "none").then(|| arg(1).to_string());
                "OK\n".into()
            }
            "server-reboot-status" => format!("scheduled={}\nrequired=1\nuptime=86400\nbooted={}\n", b(self.reboot_scheduled), now() - 86400),
            "server-reboot" => {
                if self.reboot_scheduled {
                    return Err("이미 재시작이 예약되어 있습니다".into());
                }
                self.reboot_scheduled = true;
                "OK reboot in 10s\n".into()
            }
            "panel-update-status" => {
                let mut o = format!(
                    "running={}\ninstalled=v0.20.1 2026-11-13 584119c\n",
                    b(self.update_running)
                );
                for l in &self.update_state {
                    o += &format!("{l}\n");
                }
                o
            }
            "panel-update-log" => "▶ 업데이트 [##########--------------------] 1/3  새 버전 확인\n".into(),
            "panel-update-start" => {
                if self.update_running {
                    return Err("이미 업데이트 중입니다".into());
                }
                self.update_running = true;
                self.update_state = vec![
                    format!("started={}", now()),
                    "from=v0.20.1 2026-11-13 584119c".into(),
                ];
                "OK started\n".into()
            }
            // ── SSH ──
            "ssh-port" => format!("{}\n", if self.ssh_port == 0 { 22 } else { self.ssh_port }),
            "ssh-status" => {
                let port = if self.ssh_port == 0 { 22 } else { self.ssh_port };
                let mut o = format!(
                    "port={port}\npassword={}\nroot_login=without-password\npubkey=yes\nmanaged=1\nsites_password=1\nsocket=1\nufw=1\n",
                    if self.ssh_password || self.ssh_port == 0 { "yes" } else { "no" }
                );
                for u in ["root", "admin1"] {
                    let n = self.ssh_keys.iter().filter(|k| k.0 == u).count();
                    o += &format!("admin={u}\t{n}\n");
                }
                o
            }
            "ssh-keys" => self
                .ssh_keys
                .iter()
                .filter(|k| k.0 == arg(1))
                .enumerate()
                .map(|(i, k)| format!("key={}\tssh-ed25519\t{}\t{}\n", i + 1, k.1, k.2))
                .collect(),
            "ssh-key-add" => {
                let fp = "SHA256:/LUYEQROjzr6MC5PA970t3+yNpUnNDLaQeMYMoN8yp0".to_string();
                if self.ssh_keys.iter().any(|k| k.0 == arg(1) && k.1 == fp) {
                    return Err(format!("이미 등록된 키입니다 ({fp})"));
                }
                let comment = arg(2).split_whitespace().nth(2).unwrap_or("").to_string();
                self.ssh_keys.push((arg(1).into(), fp.clone(), comment));
                format!("OK {fp}\n")
            }
            "ssh-key-remove" => {
                let before = self.ssh_keys.len();
                self.ssh_keys.retain(|k| !(k.0 == arg(1) && k.1 == arg(2)));
                if before == self.ssh_keys.len() {
                    return Err(format!("그 키가 없습니다: {}", arg(2)));
                }
                "OK removed\n".into()
            }
            "ssh-config" => {
                if arg(2) == "no" && self.ssh_keys.is_empty() {
                    return Err("SSH 키가 등록된 관리 계정이 없어 비밀번호 로그인을 끌 수 없습니다 (끄면 서버에 들어갈 수 없음). 먼저 키를 등록하세요".into());
                }
                self.ssh_port = arg(1).parse().unwrap_or(22);
                self.ssh_password = arg(2) == "yes";
                "OK\n".into()
            }
            // ── 앞단 프록시 HTTPS ──
            "tls-check" => match arg(1) {
                "shop.example.com" => format!("ok=1\nnot_after={}\nissuer=Let's Encrypt\nvia={}\n", now() + 10 * 86_400 + 3600, arg(2)),
                _ => format!("ok=0\nerror=인증서 확인 실패: hostname mismatch\nvia={}\n", arg(2)),
            },
            "server-reboot-cancel" => {
                if !self.reboot_scheduled {
                    return Err("예약된 재시작이 없습니다".into());
                }
                self.reboot_scheduled = false;
                "OK cancelled\n".into()
            }
            _ => String::new(),
        })
    }
}

/// helper(`sudo -n <helper> …`)는 가짜 서버로, 나머지는 DRY-RUN 그대로
struct FakeServer {
    s: Arc<Mutex<Server>>,
    dry: DryRunExecutor,
}

impl Executor for FakeServer {
    fn is_dry_run(&self) -> bool {
        true
    }
    fn run<'a>(
        &'a self,
        spec: CmdSpec,
        log: &'a LogSink,
    ) -> BoxFuture<'a, anyhow::Result<CmdOutput>> {
        if spec.program == "sudo"
            && spec.args.first().map(String::as_str) == Some("-n")
            && spec.args.len() >= 3
        {
            let args = spec.args[2..].to_vec();
            let mut s = self.s.lock().unwrap();
            s.calls.push(args.clone());
            let out = match s.helper(&args) {
                Ok(stdout) => CmdOutput {
                    code: 0,
                    stdout,
                    stderr: String::new(),
                },
                Err(msg) => CmdOutput {
                    code: 1,
                    stdout: String::new(),
                    stderr: format!("rpanel-helper: {msg}\n"),
                },
            };
            return Box::pin(async move { Ok(out) });
        }
        self.dry.run(spec, log)
    }
    fn write_file<'a>(
        &'a self,
        path: &'a Path,
        content: &'a str,
        mode: u32,
        log: &'a LogSink,
    ) -> BoxFuture<'a, anyhow::Result<()>> {
        self.dry.write_file(path, content, mode, log)
    }
    fn mkdirs<'a>(&'a self, path: &'a Path, log: &'a LogSink) -> BoxFuture<'a, anyhow::Result<()>> {
        self.dry.mkdirs(path, log)
    }
    fn swap_symlink<'a>(
        &'a self,
        target: &'a Path,
        link: &'a Path,
        log: &'a LogSink,
    ) -> BoxFuture<'a, anyhow::Result<()>> {
        self.dry.swap_symlink(target, link, log)
    }
    fn remove_dir_all<'a>(
        &'a self,
        path: &'a Path,
        log: &'a LogSink,
    ) -> BoxFuture<'a, anyhow::Result<()>> {
        self.dry.remove_dir_all(path, log)
    }
    fn exists(&self, path: &Path) -> bool {
        self.dry.exists(path)
    }
    fn read_to_string<'a>(&'a self, path: &'a Path) -> BoxFuture<'a, anyhow::Result<String>> {
        self.dry.read_to_string(path)
    }
}

// ───────────────────────── HTTP ─────────────────────────

struct Ctx {
    app: Router,
    /// 패널 Nginx 가 넣어 주는 접속자 IP (X-Real-IP) 와 X-Forwarded-For
    real_ip: Mutex<(String, Option<String>)>,
}

struct Resp {
    status: StatusCode,
    body: Value,
}

impl Ctx {
    async fn req(
        &self,
        method: Method,
        uri: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Resp {
        let (ip, xff) = self.real_ip.lock().unwrap().clone();
        let mut b = Request::builder()
            .method(method)
            .uri(uri)
            .header("x-requested-with", "rpanel")
            .header("x-real-ip", ip);
        if let Some(x) = xff {
            b = b.header("x-forwarded-for", x);
        }
        if let Some(t) = token {
            b = b.header(header::AUTHORIZATION, format!("Bearer {t}"));
        }
        let req = match body {
            Some(v) => b
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(v.to_string()))
                .unwrap(),
            None => b.body(Body::empty()).unwrap(),
        };
        let res = self.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        Resp {
            status,
            body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        }
    }
    async fn get(&self, uri: &str, t: &str) -> Resp {
        self.req(Method::GET, uri, Some(t), None).await
    }
    async fn post(&self, uri: &str, t: &str, body: Value) -> Resp {
        self.req(Method::POST, uri, Some(t), Some(body)).await
    }
    async fn put(&self, uri: &str, t: &str, body: Value) -> Resp {
        self.req(Method::PUT, uri, Some(t), Some(body)).await
    }
    fn from(&self, ip: &str, xff: Option<&str>) {
        *self.real_ip.lock().unwrap() = (ip.into(), xff.map(str::to_string));
    }
}

/// 성공 응답이어야 함 (아니면 본문과 함께 실패)
fn ok(r: Resp, what: &str) -> Value {
    assert_eq!(r.status, StatusCode::OK, "{what}: {}", r.body);
    r.body
}

/// 400 이고 메시지에 needle 이 들어 있어야 함
fn bad(r: Resp, needle: &str) {
    assert_eq!(
        r.status,
        StatusCode::BAD_REQUEST,
        "expected 400 ({needle}): {}",
        r.body
    );
    let msg = r.body["message"].as_str().unwrap_or_default();
    assert!(
        msg.contains(needle),
        "message {msg:?} should contain {needle:?}"
    );
}

fn check_level(check: &Value, id: &str) -> String {
    check["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == id)
        .unwrap_or_else(|| panic!("check item {id} missing: {check}"))["level"]
        .as_str()
        .unwrap()
        .to_string()
}

// ───────────────────────── 시나리오 ─────────────────────────

#[tokio::test]
async fn server_protection_scenario() {
    let (Ok(db_url), Ok(redis_url)) = (
        std::env::var("RPANEL_TEST_DATABASE_URL"),
        std::env::var("RPANEL_TEST_REDIS_URL"),
    ) else {
        eprintln!("RPANEL_TEST_DATABASE_URL / RPANEL_TEST_REDIS_URL 미설정 — 통합 테스트 건너뜀");
        return;
    };
    let mut cfg = Config::for_tests(db_url, redis_url);
    cfg.mongodb_url = std::env::var("RPANEL_TEST_MONGODB_URL")
        .ok()
        .filter(|v| !v.is_empty());
    let mut state = rpanel::build_state(cfg).await.expect("state");
    let server = Arc::new(Mutex::new(Server::default()));
    state.exec = Arc::new(FakeServer {
        s: server.clone(),
        dry: DryRunExecutor,
    });

    // 깨끗한 상태에서 시작 (로그인 제한 · 알림 중복 방지 키 포함)
    let mut r = state.redis.clone();
    let _: () = redis::cmd("FLUSHDB").query_async(&mut r).await.unwrap();
    if let Some(m) = &state.mongo {
        m.database(rpanel::logstore::LOG_DB)
            .drop()
            .await
            .expect("drop log db");
    }
    for t in [
        "mongo_users",
        "mongo_databases",
        "notifications",
        "panel_settings",
        "runtimes",
        "redis_users",
        "db_users",
        "backup_jobs",
        "site_accounts",
        "app_env",
        "cron_jobs",
        "backups",
        "app_databases",
        "deployments",
        "apps",
        "projects",
        "audit_logs",
        "users",
    ] {
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {t}")))
            .execute(&state.db)
            .await
            .unwrap();
    }
    rpanel::logstore::init(&state)
        .await
        .expect("log store init");
    let ctx = Ctx {
        app: routes::router(state.clone()),
        real_ip: Mutex::new(("203.0.113.9".into(), None)),
    };
    let calls_of = |name: &str| -> Vec<Vec<String>> {
        server
            .lock()
            .unwrap()
            .calls
            .iter()
            .filter(|c| c[0] == name)
            .cloned()
            .collect()
    };

    // ── 관리자 만들기 ──
    let r = ctx
        .req(
            Method::POST,
            "/api/auth/setup",
            None,
            Some(json!({"email":"admin@example.com","password":"correct-horse-1"})),
        )
        .await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    let admin = r.body["access_token"].as_str().unwrap().to_string();
    let t = admin.as_str();

    // ── 1. 처음 보안 점검: fail2ban · 자동 업데이트가 꺼져 있고 바이러스 검사는 미설치 ──
    let check = ok(ctx.get("/api/security/check", t).await, "check (before)");
    assert_eq!(check_level(&check, "fail2ban"), "warn");
    assert_eq!(check_level(&check, "auto_updates"), "warn");
    assert_eq!(check_level(&check, "ssh_password"), "warn");
    assert_eq!(check_level(&check, "antivirus"), "info");

    // ── 2. fail2ban: 잘못된 값은 거부, 켜면 자동 설치 + 예외 IP 자동 추가 ──
    let f = ok(ctx.get("/api/security/fail2ban", t).await, "f2b get");
    assert_eq!(f["installed"], false);
    assert_eq!(f["settings"]["maxretry"], 5);
    let base = json!({"enabled":true,"bantime":3600,"findtime":600,"maxretry":5,"recidive":true,"ignore":[]});
    let mut v = base.clone();
    v["bantime"] = json!(10);
    bad(ctx.put("/api/security/fail2ban", t, v).await, "차단 시간");
    let mut v = base.clone();
    v["ignore"] = json!(["1.2.3.4; enabled=false"]);
    bad(ctx.put("/api/security/fail2ban", t, v).await, "IP 형식");
    assert!(
        calls_of("fail2ban-enable").is_empty(),
        "잘못된 입력은 서버까지 가면 안 됨"
    );

    let mut v = base.clone();
    v["ignore"] = json!(["198.51.100.0/24", " 198.51.100.0/24 ", ""]);
    let f = ok(ctx.put("/api/security/fail2ban", t, v).await, "f2b enable");
    assert_eq!(f["installed"], true);
    assert_eq!(f["active"], true);
    assert_eq!(
        f["settings"]["ignore"],
        json!(["198.51.100.0/24"]),
        "중복 · 빈 줄 정리"
    );
    assert_eq!(f["jails"][0]["name"], "sshd");
    assert_eq!(f["bans"][0]["ip"], "198.51.100.7");
    let args = &calls_of("fail2ban-enable")[0];
    assert_eq!(&args[1..5], ["3600", "600", "5", "1"]);
    let ignore = &args[5];
    assert!(
        ignore.contains("198.51.100.0/24") && ignore.contains("203.0.113.9"),
        "내 IP 자동 예외: {ignore}"
    );
    // 설정은 패널 DB 에 남아 다시 열어도 같음
    let f = ok(ctx.get("/api/security/fail2ban", t).await, "f2b get after");
    assert_eq!(f["settings"]["ignore"], json!(["198.51.100.0/24"]));

    // 직접 차단: 내 IP · 형식 오류 · 잘못된 감시 항목은 거부
    bad(
        ctx.post(
            "/api/security/fail2ban/ban",
            t,
            json!({"jail":"sshd","ip":"203.0.113.9"}),
        )
        .await,
        "막을 수 없습니다",
    );
    bad(
        ctx.post(
            "/api/security/fail2ban/ban",
            t,
            json!({"jail":"sshd","ip":"1.2.3"}),
        )
        .await,
        "IP 형식",
    );
    bad(
        ctx.post(
            "/api/security/fail2ban/ban",
            t,
            json!({"jail":"nginx","ip":"192.0.2.1"}),
        )
        .await,
        "감시 항목",
    );
    let f = ok(
        ctx.post(
            "/api/security/fail2ban/ban",
            t,
            json!({"jail":"recidive","ip":"192.0.2.1"}),
        )
        .await,
        "ban",
    );
    assert!(f["bans"]
        .as_array()
        .unwrap()
        .iter()
        .any(|b| b["ip"] == "192.0.2.1" && b["jail"] == "recidive"));
    let f = ok(
        ctx.post(
            "/api/security/fail2ban/unban",
            t,
            json!({"ip":"198.51.100.7"}),
        )
        .await,
        "unban",
    );
    assert!(!f["bans"]
        .as_array()
        .unwrap()
        .iter()
        .any(|b| b["ip"] == "198.51.100.7"));

    // ── 3. 자동 보안 업데이트 ──
    let u = ok(ctx.get("/api/security/updates", t).await, "updates get");
    assert_eq!(u["enabled"], false);
    bad(
        ctx.put(
            "/api/security/updates",
            t,
            json!({"enabled":true,"scope":"security","reboot":true,"reboot_time":"25:00"}),
        )
        .await,
        "재시작 시각",
    );
    bad(
        ctx.put(
            "/api/security/updates",
            t,
            json!({"enabled":true,"scope":"everything"}),
        )
        .await,
        "범위",
    );
    let u = ok(
        ctx.put("/api/security/updates", t, json!({"enabled":true,"scope":"security","reboot":true,"reboot_time":"03:15","remove_unused":true})).await,
        "updates on",
    );
    assert_eq!(u["enabled"], true);
    assert_eq!(u["reboot"], true);
    assert_eq!(u["reboot_time"], "03:15");
    assert_eq!(u["reboot_required"], true);
    assert_eq!(u["pending_security"], 1);
    assert_eq!(
        calls_of("autoupdate-set")[0][1..],
        ["on", "security", "1", "03:15", "1"]
    );
    ok(
        ctx.post("/api/security/updates/run", t, json!({})).await,
        "run now",
    );
    bad(
        ctx.post("/api/security/updates/run", t, json!({})).await,
        "이미 실행 중",
    );
    assert!(
        ok(ctx.get("/api/security/updates/log", t).await, "log")["log"]
            .as_str()
            .unwrap()
            .contains("upgrades")
    );

    // ── 4. 보안 점검이 바뀐 상태를 바로 반영 (v0.20.0 에서 고친 문제) ──
    let check = ok(ctx.get("/api/security/check", t).await, "check (after)");
    assert_eq!(check_level(&check, "fail2ban"), "ok");
    assert_eq!(check_level(&check, "auto_updates"), "ok");
    assert_eq!(
        check_level(&check, "ssh_password"),
        "info",
        "fail2ban 이 지켜 주면 경고 → 정보"
    );

    // ── 5. 바이러스 검사 ──
    let a = ok(ctx.get("/api/security/antivirus", t).await, "av get");
    assert_eq!(a["installed"], false);
    bad(
        ctx.post("/api/security/antivirus/scan", t, json!({"target":"all"}))
            .await,
        "설치되어 있지 않습니다",
    );
    let a = ok(
        ctx.post("/api/security/antivirus/install", t, json!({}))
            .await,
        "av install",
    );
    assert_eq!(a["installed"], true);
    assert_eq!(a["db_ready"], true);
    bad(
        ctx.post(
            "/api/security/antivirus/scan",
            t,
            json!({"target":"no-such-site"}),
        )
        .await,
        "없는 사이트",
    );
    let a = ok(
        ctx.post("/api/security/antivirus/scan", t, json!({"target":"all"}))
            .await,
        "scan",
    );
    assert_eq!(a["last"]["status"], "infected");
    assert_eq!(a["last"]["infected"], 1);
    assert_eq!(
        a["found"][0]["path"], "/home/shop/htdocs/up load.php",
        "공백 있는 경로도 그대로"
    );
    assert_eq!(a["history"], json!([]));
    assert_eq!(
        calls_of("av-scan")[0][1..],
        ["all", "panel", "1"],
        "빠른 검사가 기본"
    );
    // 검사 중: 진행 상황 (서명 불러오는 중 → n / 전체)
    server.lock().unwrap().av_progress = Some((0, 5000));
    let a = ok(
        ctx.get("/api/security/antivirus", t).await,
        "av progress load",
    );
    assert_eq!(a["running"], true);
    assert_eq!(a["progress"], json!({"done": 0, "total": 5000}));
    server.lock().unwrap().av_progress = Some((1200, 5000));
    let a = ok(ctx.get("/api/security/antivirus", t).await, "av progress");
    assert_eq!(a["progress"]["done"], 1200);
    server.lock().unwrap().av_progress = None;
    let a = ok(ctx.get("/api/security/antivirus", t).await, "av done");
    assert_eq!(a["progress"], Value::Null);
    // 전체 검사 (빠른 검사 끔)
    ok(
        ctx.post(
            "/api/security/antivirus/scan",
            t,
            json!({"target":"all","quick":false}),
        )
        .await,
        "full scan",
    );
    assert_eq!(
        calls_of("av-scan").last().unwrap()[1..],
        ["all", "panel", "0"]
    );

    // 감염 → 보안 점검 실패, 알림은 검사마다 한 번만
    assert_eq!(
        check_level(
            &ok(ctx.get("/api/security/check", t).await, "check av"),
            "antivirus"
        ),
        "fail"
    );
    assert!(
        rpanel::routes::protect::av_watch_once(&state).await,
        "첫 확인에서 알림"
    );
    assert!(
        !rpanel::routes::protect::av_watch_once(&state).await,
        "같은 검사는 다시 알리지 않음"
    );

    // 격리: 번호와 경로가 둘 다 맞아야
    bad(
        ctx.post(
            "/api/security/antivirus/quarantine",
            t,
            json!({"n":1,"path":"/etc/passwd"}),
        )
        .await,
        "목록이 바뀌었습니다",
    );
    bad(
        ctx.post(
            "/api/security/antivirus/quarantine",
            t,
            json!({"n":1,"path":"relative.php"}),
        )
        .await,
        "잘못된 경로",
    );
    let a = ok(
        ctx.post(
            "/api/security/antivirus/quarantine",
            t,
            json!({"n":1,"path":"/home/shop/htdocs/up load.php"}),
        )
        .await,
        "quarantine",
    );
    assert_eq!(a["found"][0]["exists"], false);
    let qid = a["quarantine"][0]["id"].as_str().unwrap().to_string();
    assert_eq!(
        check_level(
            &ok(ctx.get("/api/security/check", t).await, "check q"),
            "antivirus"
        ),
        "ok",
        "격리하면 해결"
    );
    bad(
        ctx.post(
            "/api/security/antivirus/restore",
            t,
            json!({"id":"../../etc/passwd"}),
        )
        .await,
        "격리 번호",
    );
    ok(
        ctx.post("/api/security/antivirus/restore", t, json!({"id": qid}))
            .await,
        "restore",
    );
    ok(
        ctx.post(
            "/api/security/antivirus/quarantine",
            t,
            json!({"n":1,"path":"/home/shop/htdocs/up load.php"}),
        )
        .await,
        "quarantine again",
    );
    let a = ok(
        ctx.post("/api/security/antivirus/delete", t, json!({"id": qid}))
            .await,
        "delete",
    );
    assert_eq!(a["quarantine"], json!([]));
    bad(
        ctx.post("/api/security/antivirus/delete", t, json!({"id": qid}))
            .await,
        "격리함에 없습니다",
    );

    // 예약
    bad(
        ctx.put(
            "/api/security/antivirus/schedule",
            t,
            json!({"when":"hourly","time":"03:30"}),
        )
        .await,
        "예약",
    );
    bad(
        ctx.put(
            "/api/security/antivirus/schedule",
            t,
            json!({"when":"daily","time":"3:30"}),
        )
        .await,
        "시각",
    );
    let a = ok(
        ctx.put(
            "/api/security/antivirus/schedule",
            t,
            json!({"when":"weekly","time":"02:15"}),
        )
        .await,
        "schedule",
    );
    assert_eq!(a["schedule"], json!({"when":"weekly","time":"02:15"}));

    // ── 6. 접속자 실제 IP: 프록시(10.0.0.10) 뒤에서 들어옴 ──
    ctx.from("10.0.0.10", Some("203.0.113.9, 10.0.0.10"));
    // 패널 접속 IP 를 프록시 주소로만 제한해 둔 상태
    ok(
        ctx.put(
            "/api/system/panel-access",
            t,
            json!({"allow":["10.0.0.10"]}),
        )
        .await,
        "panel access",
    );
    let ri = ok(ctx.get("/api/security/realip", t).await, "realip get");
    assert_eq!(ri["seen_ip"], "10.0.0.10");
    assert_eq!(ri["seen_private"], true);
    assert_eq!(ri["forwarded"], "203.0.113.9");
    assert_eq!(ri["proxy"], Value::Null);
    bad(
        ctx.put("/api/security/realip", t, json!({"proxy":"0.0.0.0/0"}))
            .await,
        "모든 주소",
    );
    bad(
        ctx.put("/api/security/realip", t, json!({"proxy":"10.0.0.10; x"}))
            .await,
        "IP 형식",
    );
    let ri = ok(
        ctx.put("/api/security/realip", t, json!({"proxy":"10.0.0.10"}))
            .await,
        "realip on",
    );
    assert_eq!(ri["proxy"], "10.0.0.10");
    assert_eq!(
        ri["added_allow"], "203.0.113.9",
        "켜기 전에 내 실제 IP 를 허용 목록에 넣어 잠기지 않게"
    );
    assert_eq!(
        calls_of("panel-access").last().unwrap()[1],
        "10.0.0.10,203.0.113.9"
    );
    assert_eq!(calls_of("panel-realip").last().unwrap()[1], "10.0.0.10");
    // Nginx 가 실제 IP 를 복원한 뒤의 요청
    ctx.from("203.0.113.9", Some("203.0.113.9, 203.0.113.9"));
    let ri = ok(ctx.get("/api/security/realip", t).await, "realip after");
    assert_eq!(ri["seen_ip"], "203.0.113.9");
    assert_eq!(ri["seen_private"], false);
    assert_eq!(ri["proxy"], "10.0.0.10");
    // 프록시는 fail2ban 예외에도 자동으로
    let f = ok(
        ctx.get("/api/security/fail2ban", t).await,
        "f2b auto ignore",
    );
    assert_eq!(
        f["auto_ignore"],
        json!(["203.0.113.9", "10.0.0.10"]),
        "내 IP · 프록시, 중복 없이"
    );

    // ── 7. 서버 재시작: 비밀번호 확인 · 중복 예약 거부 · 취소 ──
    let rb = ok(ctx.get("/api/system/reboot", t).await, "reboot status");
    assert_eq!(rb["scheduled"], false);
    assert_eq!(rb["required"], true);
    bad(
        ctx.post(
            "/api/system/reboot",
            t,
            json!({"password":"wrong-password"}),
        )
        .await,
        "비밀번호",
    );
    assert!(
        calls_of("server-reboot").is_empty(),
        "비밀번호가 틀리면 서버까지 가면 안 됨"
    );
    let rb = ok(
        ctx.post(
            "/api/system/reboot",
            t,
            json!({"password":"correct-horse-1"}),
        )
        .await,
        "reboot",
    );
    assert_eq!(rb["scheduled"], true);
    assert_eq!(calls_of("server-reboot")[0][1], "10");
    bad(
        ctx.post(
            "/api/system/reboot",
            t,
            json!({"password":"correct-horse-1"}),
        )
        .await,
        "이미 재시작이 예약",
    );
    let rb = ok(
        ctx.post("/api/system/reboot/cancel", t, json!({})).await,
        "cancel",
    );
    assert_eq!(rb["scheduled"], false);
    bad(
        ctx.post("/api/system/reboot/cancel", t, json!({})).await,
        "예약된 재시작이 없습니다",
    );

    // ── 7-1. 패널 업데이트: 비밀번호 확인 · 진행 상황 · 중복 거부 · 끝나면 결과 알림 한 번 ──
    let up = ok(ctx.get("/api/system/update", t).await, "update status");
    assert_eq!(up["status"], "none");
    assert_eq!(up["current"], env!("CARGO_PKG_VERSION"));
    bad(
        ctx.post(
            "/api/system/update",
            t,
            json!({"password":"wrong-password"}),
        )
        .await,
        "비밀번호",
    );
    assert!(
        calls_of("panel-update-start").is_empty(),
        "비밀번호가 틀리면 서버까지 가면 안 됨"
    );
    let up = ok(
        ctx.post(
            "/api/system/update",
            t,
            json!({"password":"correct-horse-1"}),
        )
        .await,
        "update start",
    );
    assert_eq!(up["status"], "running");
    assert!(up["log"].as_str().unwrap().contains("새 버전 확인"));
    bad(
        ctx.post(
            "/api/system/update",
            t,
            json!({"password":"correct-horse-1"}),
        )
        .await,
        "이미 업데이트 중",
    );
    assert!(
        !rpanel::routes::protect::update_watch_once(&state).await,
        "진행 중에는 알리지 않음"
    );
    {
        // 업데이트 끝 (새 버전으로)
        let mut sv = server.lock().unwrap();
        sv.update_running = false;
        sv.update_state.push(format!("finished={}", now()));
        sv.update_state.push("rc=0".into());
        sv.update_state.push("to=v0.21.0 2026-11-13 abc1234".into());
    }
    let up = ok(ctx.get("/api/system/update", t).await, "update done");
    assert_eq!(up["status"], "done");
    assert_eq!(up["to"], "v0.21.0 2026-11-13 abc1234");
    assert!(
        rpanel::routes::protect::update_watch_once(&state).await,
        "끝나면 알림"
    );
    assert!(
        !rpanel::routes::protect::update_watch_once(&state).await,
        "같은 업데이트는 한 번만"
    );

    // ── 8. 보기 전용 계정: 상태는 볼 수 있고(패널 전체 규칙), 바꾸는 요청은 모두 거부 ──
    let r = ctx
        .post(
            "/api/users",
            t,
            json!({"email":"viewer@example.com","password":"viewer-pass-123","role":"viewer"}),
        )
        .await;
    assert!(r.status.is_success(), "create viewer: {}", r.body);
    let r = ctx
        .req(
            Method::POST,
            "/api/auth/login",
            None,
            Some(json!({"email":"viewer@example.com","password":"viewer-pass-123"})),
        )
        .await;
    assert_eq!(r.status, StatusCode::OK, "viewer login: {}", r.body);
    let viewer = r.body["access_token"].as_str().unwrap().to_string();
    for uri in [
        "/api/security/fail2ban",
        "/api/security/updates",
        "/api/security/antivirus",
        "/api/system/reboot",
        "/api/system/update",
    ] {
        assert_eq!(
            ctx.get(uri, &viewer).await.status,
            StatusCode::OK,
            "viewer may read {uri}"
        );
    }
    let before = server.lock().unwrap().calls.len();
    for (m, uri, body) in [
        (Method::PUT, "/api/security/fail2ban", Some(base.clone())),
        (
            Method::POST,
            "/api/security/fail2ban/unban",
            Some(json!({"ip":"192.0.2.1"})),
        ),
        (
            Method::PUT,
            "/api/security/updates",
            Some(json!({"enabled":false})),
        ),
        (
            Method::POST,
            "/api/security/antivirus/scan",
            Some(json!({"target":"all"})),
        ),
        (
            Method::POST,
            "/api/security/antivirus/delete",
            Some(json!({"id":"20261113063000-0a1b2c3d"})),
        ),
        (
            Method::PUT,
            "/api/security/realip",
            Some(json!({"proxy":""})),
        ),
        (
            Method::POST,
            "/api/system/reboot",
            Some(json!({"password":"viewer-pass-123"})),
        ),
        (
            Method::POST,
            "/api/system/update",
            Some(json!({"password":"viewer-pass-123"})),
        ),
    ] {
        let r = ctx.req(m.clone(), uri, Some(&viewer), body).await;
        assert_eq!(
            r.status,
            StatusCode::FORBIDDEN,
            "viewer {m} {uri}: {}",
            r.body
        );
    }
    assert_eq!(
        server.lock().unwrap().calls.len(),
        before,
        "보기 전용 계정의 요청은 서버까지 가면 안 됨"
    );

    // ── 9. fail2ban 끄기 → 점검이 다시 경고 ──
    let mut v = base.clone();
    v["enabled"] = json!(false);
    let f = ok(ctx.put("/api/security/fail2ban", t, v).await, "f2b off");
    assert_eq!(f["active"], false);
    assert_eq!(
        check_level(
            &ok(ctx.get("/api/security/check", t).await, "check off"),
            "fail2ban"
        ),
        "warn"
    );

    // ── 10. 감사 기록 · 알림 ──
    let audit = ok(ctx.get("/api/audit?limit=200", t).await, "audit");
    let actions: Vec<&str> = audit
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["action"].as_str().unwrap())
        .collect();
    for want in [
        "security.fail2ban",
        "security.fail2ban.ban",
        "security.fail2ban.unban",
        "security.autoupdate",
        "security.autoupdate.run",
        "security.av.install",
        "security.av.scan",
        "security.av.quarantine",
        "security.av.restore",
        "security.av.delete",
        "security.av.schedule",
        "security.realip",
        "system.reboot_denied",
        "system.reboot",
        "system.reboot_cancel",
        "system.update_denied",
        "system.update",
    ] {
        assert!(actions.contains(&want), "audit missing {want}: {actions:?}");
    }
    let reboot = audit
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["action"] == "system.reboot")
        .unwrap();
    assert_eq!(reboot["ip"], "203.0.113.9", "감사 기록에는 실제 공인 IP");
    assert_eq!(reboot["email"], "admin@example.com");

    let n = ok(ctx.get("/api/notifications", t).await, "notifications");
    let titles: Vec<&str> = n["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    for want in [
        "fail2ban 을 켰습니다",
        "fail2ban 을 껐습니다",
        "자동 보안 업데이트를 켰습니다",
        "바이러스 검사(ClamAV)를 설치했습니다",
        "바이러스 검사에서 감염 파일 {n}개를 찾았습니다 ({target})",
        "패널 접속자 IP 확인 방식을 바꿨습니다",
        "서버를 재시작합니다",
        "패널 업데이트를 시작했습니다",
        "패널을 {to} 로 업데이트했습니다",
    ] {
        assert!(
            titles.contains(&want),
            "notification missing {want:?}: {titles:?}"
        );
    }
    let malware = n["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|i| i["kind"] == "malware")
        .count();
    assert_eq!(malware, 1, "감염 알림은 한 번만");

    // ── 11. 서버 SSH: 포트 · 키 로그인 (잠김 방지) ──
    let ssh = ok(ctx.get("/api/security/ssh", t).await, "ssh status");
    assert_eq!(ssh["port"], 22);
    assert_eq!(ssh["password_login"], true);
    assert_eq!(
        ssh["root_login"], "prohibit-password",
        "sshd -T 의 without-password 를 새 이름으로"
    );
    assert_eq!(ssh["key_total"], 0);
    let cfg = |pw: &str, port: u32, login: bool| json!({"password": pw, "port": port, "password_login": login, "root_login": "prohibit-password", "sites_password": true});
    bad(
        ctx.put("/api/security/ssh", t, cfg("wrong-password", 2222, true))
            .await,
        "비밀번호",
    );
    assert!(
        calls_of("ssh-config").is_empty(),
        "비밀번호가 틀리면 서버까지 가면 안 됨"
    );
    bad(
        ctx.put("/api/security/ssh", t, cfg("correct-horse-1", 70000, true))
            .await,
        "1~65535",
    );
    bad(ctx.put("/api/security/ssh", t, json!({"password":"correct-horse-1","port":22,"password_login":false,"root_login":"yes"})).await, "root");
    // 키 없이 비밀번호 로그인 끄기 → 서버가 거부 (잠김 방지)
    bad(
        ctx.put("/api/security/ssh", t, cfg("correct-horse-1", 22, false))
            .await,
        "SSH 키가 등록된 관리 계정이 없어",
    );
    // 키 등록: 개인 키 · 틀린 비밀번호 거부
    let pubkey = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq0b2ZmZXJzb2Z0d2FyZQ me@laptop";
    bad(ctx.post("/api/security/ssh/keys", t, json!({"user":"admin1","key":"-----BEGIN OPENSSH PRIVATE KEY-----\nb3Blbn","password":"correct-horse-1"})).await, "한 줄");
    bad(ctx.post("/api/security/ssh/keys", t, json!({"user":"admin1","key":"-----BEGIN OPENSSH PRIVATE KEY-----","password":"correct-horse-1"})).await, "개인 키");
    bad(
        ctx.post(
            "/api/security/ssh/keys",
            t,
            json!({"user":"admin1","key":pubkey,"password":"nope-nope-1"}),
        )
        .await,
        "비밀번호",
    );
    bad(
        ctx.post(
            "/api/security/ssh/keys",
            t,
            json!({"user":"../root","key":pubkey,"password":"correct-horse-1"}),
        )
        .await,
        "계정 이름",
    );
    assert!(calls_of("ssh-key-add").is_empty());
    let ssh = ok(
        ctx.post(
            "/api/security/ssh/keys",
            t,
            json!({"user":"admin1","key":pubkey,"password":"correct-horse-1"}),
        )
        .await,
        "key add",
    );
    assert_eq!(ssh["key_total"], 1);
    assert_eq!(ssh["admins"][1]["keys"][0]["comment"], "me@laptop");
    assert_eq!(calls_of("ssh-key-add")[0][1..], ["admin1", pubkey]);
    bad(
        ctx.post(
            "/api/security/ssh/keys",
            t,
            json!({"user":"admin1","key":pubkey,"password":"correct-horse-1"}),
        )
        .await,
        "이미 등록된 키",
    );
    // 이제 포트 2222 + 키로만
    let ssh = ok(
        ctx.put("/api/security/ssh", t, cfg("correct-horse-1", 2222, false))
            .await,
        "ssh config",
    );
    assert_eq!(ssh["port"], 2222);
    assert_eq!(ssh["password_login"], false);
    assert_eq!(
        calls_of("ssh-config").last().unwrap()[1..],
        ["2222", "no", "prohibit-password", "1"]
    );
    let check = ok(ctx.get("/api/security/check", t).await, "check ssh");
    assert_eq!(check_level(&check, "ssh_password"), "ok");
    // 키 지우기: 지문 형식 검사
    bad(
        ctx.post(
            "/api/security/ssh/keys/remove",
            t,
            json!({"user":"admin1","fingerprint":"MD5:aa"}),
        )
        .await,
        "지문",
    );
    let fp = ssh["admins"][1]["keys"][0]["fingerprint"]
        .as_str()
        .unwrap()
        .to_string();
    let ssh = ok(
        ctx.post(
            "/api/security/ssh/keys/remove",
            t,
            json!({"user":"admin1","fingerprint": fp}),
        )
        .await,
        "key remove",
    );
    assert_eq!(ssh["key_total"], 0);

    // ── 12. 앞단 프록시 HTTPS: 켜기 → 프록시로 바로 확인 → 점검 · 만료 · 알림 ──
    for (dom, user) in [("shop.example.com", "shop"), ("bad.example.com", "bad")] {
        let r = ctx
            .post("/api/sites", t, json!({"type":"html","domains": dom}))
            .await;
        assert_eq!(r.status, StatusCode::CREATED, "site {dom}: {}", r.body);
        assert_eq!(r.body["site_user"], user);
    }
    let shop_id = ok(ctx.get("/api/apps", t).await, "apps")
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["name"].as_str().unwrap_or("").starts_with("shop"))
        .unwrap()["id"]
        .as_u64()
        .unwrap();
    let e = ok(ctx.get("/api/system/edge-https", t).await, "edge get");
    assert_eq!(e["enabled"], false);
    assert_eq!(
        e["connect"], "10.0.0.10",
        "자동: 접속자 IP 설정의 앞단 프록시로 바로"
    );
    bad(
        ctx.post("/api/system/edge-https/check", t, json!({})).await,
        "먼저",
    );
    bad(
        ctx.put(
            "/api/system/edge-https",
            t,
            json!({"enabled":true,"via":"10.0.0.10; x"}),
        )
        .await,
        "확인할 곳",
    );
    let e = ok(
        ctx.put(
            "/api/system/edge-https",
            t,
            json!({"enabled":true,"via":"auto"}),
        )
        .await,
        "edge on",
    );
    let sites = e["sites"].as_array().unwrap();
    let shop = sites
        .iter()
        .find(|s| s["domain"] == "shop.example.com")
        .unwrap();
    assert_eq!(shop["result"]["ok"], true);
    assert_eq!(shop["result"]["days"], 10);
    assert_eq!(shop["result"]["issuer"], "Let's Encrypt");
    let badsite = sites
        .iter()
        .find(|s| s["domain"] == "bad.example.com")
        .unwrap();
    assert_eq!(badsite["result"]["ok"], false);
    assert!(badsite["result"]["error"]
        .as_str()
        .unwrap()
        .contains("hostname mismatch"));
    assert!(
        calls_of("tls-check").iter().all(|c| c[2] == "10.0.0.10"),
        "프록시 IP 로 바로 접속"
    );
    // 보안 점검: 확인 실패 사이트 → 주의, 앞단 인증서 10일 → 만료 임박
    let check = ok(ctx.get("/api/security/check", t).await, "check edge");
    let https = check["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == "https")
        .unwrap()
        .clone();
    assert_eq!(https["level"], "warn");
    assert_eq!(https["data"]["front"]["managed"], true);
    assert_eq!(
        https["data"]["front"]["failed"].as_array().unwrap().len(),
        1
    );
    assert_eq!(
        check_level(&check, "certificates"),
        "warn",
        "앞단 프록시 인증서도 만료 점검"
    );
    // SSL 탭에도 앞단 결과
    let ssl = ok(
        ctx.get(&format!("/api/apps/{shop_id}/ssl"), t).await,
        "ssl tab",
    );
    assert_eq!(ssl["edge_https"]["ok"], true);
    assert_eq!(ssl["edge_https"]["days"], 10);
    // 확인 실패 알림은 하루 한 번
    assert!(
        rpanel::routes::edge_https::watch_once(&state).await,
        "실패 알림"
    );
    assert!(
        !rpanel::routes::edge_https::watch_once(&state).await,
        "같은 날 다시 알리지 않음"
    );
    // 도메인 주소로 확인하도록 바꾸면 DNS 로
    let e = ok(
        ctx.put(
            "/api/system/edge-https",
            t,
            json!({"enabled":true,"via":"dns"}),
        )
        .await,
        "via dns",
    );
    assert_eq!(e["connect"], "none");
    assert_eq!(calls_of("tls-check").last().unwrap()[2], "none");
    // 보기 전용 계정은 바꾸지 못함
    for (m, uri, body) in [
        (
            Method::PUT,
            "/api/security/ssh",
            Some(cfg("viewer-pass-123", 22, true)),
        ),
        (
            Method::POST,
            "/api/security/ssh/keys",
            Some(json!({"user":"root","key":pubkey,"password":"viewer-pass-123"})),
        ),
        (
            Method::PUT,
            "/api/system/edge-https",
            Some(json!({"enabled":false})),
        ),
        (
            Method::POST,
            "/api/system/edge-https/check",
            Some(json!({})),
        ),
    ] {
        let r = ctx.req(m.clone(), uri, Some(&viewer), body).await;
        assert_eq!(
            r.status,
            StatusCode::FORBIDDEN,
            "viewer {m} {uri}: {}",
            r.body
        );
    }
    let audit = ok(ctx.get("/api/audit?limit=300", t).await, "audit 2");
    let actions: Vec<&str> = audit
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["action"].as_str().unwrap())
        .collect();
    for want in [
        "security.ssh_denied",
        "security.ssh",
        "security.ssh.key_add",
        "security.ssh.key_remove",
        "system.edge_https",
    ] {
        assert!(actions.contains(&want), "audit missing {want}: {actions:?}");
    }

    eprintln!(
        "✔ 서버 보호 시나리오: helper 호출 {}회 검증",
        server.lock().unwrap().calls.len()
    );
}
