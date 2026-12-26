//! Docker 이미지 앱: 이미지 받기 → 컨테이너 실행(systemd 유닛) → 헬스체크 → Nginx → 오래된 이미지 정리
//!
//! 패널은 Docker 데몬에 직접 접속하지 않습니다(root 와 같은 권한이라). 이미지 이름 · 포트 · 폴더만
//! `rpanel-helper docker-*` 에 넘기고, 실제 `docker run` 옵션은 helper 가 정합니다.

use std::time::Duration;

use anyhow::{anyhow, bail};

use super::{
    helper,
    logsink::LogSink,
    runner::{apply_nginx, effective_env, http_status},
};
use crate::{
    models::{App, EnvVar},
    state::AppState,
};

/// 큰 이미지는 처음 켜질 때 DB 만들기 등으로 오래 걸림
const HEALTH_SECS: u32 = 120;
/// 헬스체크 경로가 비어 있으면(웹이 아닌 프로그램) 이만큼 꺼지지 않고 버티는지 확인
const STEADY_SECS: u32 = 8;

/// 이미지 이름의 레지스트리 (`ghcr.io/me/app:1` → `ghcr.io`, `nginx` → `docker.io`)
pub fn registry_of(image: &str) -> &str {
    match image.split_once('/') {
        Some((host, _)) if host.contains(['.', ':']) || host == "localhost" => host,
        _ => "docker.io",
    }
}

/// `docker run --env-file` 내용. 따옴표 없이 값 그대로 (Docker 는 따옴표도 값으로 봄)
pub fn env_lines(app: &App, vars: &[EnvVar]) -> String {
    let (port, bind) = if app.docker_host_network {
        (app.port, "127.0.0.1")
    } else {
        // 컨테이너 안에서는 127.0.0.1 로 열면 밖에서 접속할 수 없음
        (app.container_port, "0.0.0.0")
    };
    let mut out = String::new();
    if let Some(p) = port {
        for (k, v) in [
            ("PORT", p.to_string()),
            ("BIND_ADDR", format!("{bind}:{p}")),
        ] {
            if !vars.iter().any(|x| x.key == k) {
                out.push_str(&format!("{k}={v}\n"));
            }
        }
    }
    for v in vars {
        let value: String = v
            .value
            .chars()
            .filter(|c| !matches!(c, '\n' | '\r' | '\0'))
            .collect();
        out.push_str(&format!("{}={value}\n", v.key));
    }
    out
}

/// 이 릴리스의 이미지로 컨테이너 유닛을 만들고 시작
async fn install(
    state: &AppState,
    app: &App,
    vars: &[EnvVar],
    release: u64,
    log: &LogSink,
) -> anyhow::Result<()> {
    let port = app.port.ok_or_else(|| anyhow!("포트가 없습니다"))?;
    let cport = match (app.docker_host_network, app.container_port) {
        (true, _) => "host".to_string(),
        (false, Some(p)) => p.to_string(),
        (false, None) => bail!("컨테이너 포트가 없습니다"),
    };
    let (release, port, mem) = (
        release.to_string(),
        port.to_string(),
        app.docker_memory_mb.to_string(),
    );
    let mut args = vec!["docker-install", &app.slug, &release, &port, &cport, &mem];
    args.extend(app.docker_volumes.split_whitespace());
    helper::call_stdin(state, &args, &env_lines(app, vars), log).await?;
    helper::call(state, &["svc", "restart", &app.slug], log).await?;
    Ok(())
}

async fn is_active(state: &AppState, app: &App) -> bool {
    helper::call_quiet(state, &["status", &app.slug])
        .await
        .is_ok_and(|o| o.stdout.trim() == "active")
}

async fn health_check(state: &AppState, app: &App, log: &LogSink) -> anyhow::Result<()> {
    let port = app.port.ok_or_else(|| anyhow!("포트가 없습니다"))? as u16;
    let http = !app.health_path.is_empty();
    if state.exec.is_dry_run() {
        log.line(if http {
            format!("GET http://127.0.0.1:{port}{}   [dry-run]", app.health_path)
        } else {
            "컨테이너가 계속 실행 중인지 확인   [dry-run]".into()
        })
        .await;
        return Ok(());
    }
    let mut last_err = anyhow!("응답 없음");
    // 계속 꺼졌다 켜지는 컨테이너는 끝까지 기다리지 않음
    let (mut up, mut down) = (0, 0);
    for attempt in 1..=HEALTH_SECS {
        if log.is_cancelled() {
            bail!("사용자가 배포를 취소했습니다");
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        if is_active(state, app).await {
            (up, down) = (up + 1, 0);
        } else {
            (up, down) = (0, down + 1);
        }
        if down >= 4 {
            bail!("컨테이너가 시작하자마자 꺼집니다. 아래 로그에서 이유(빠진 환경변수 등)를 확인하세요");
        }
        if !http {
            if up >= STEADY_SECS {
                log.line(format!(
                    "컨테이너가 {STEADY_SECS}초 동안 꺼지지 않고 실행 중입니다"
                ))
                .await;
                return Ok(());
            }
            continue;
        }
        if up == 0 {
            continue;
        }
        match http_status(port, &app.health_path).await {
            Ok(code) if code < 500 => {
                log.line(format!("GET {} → {code} ({attempt}회차)", app.health_path))
                    .await;
                return Ok(());
            }
            Ok(code) => last_err = anyhow!("HTTP {code}"),
            Err(e) => last_err = e,
        }
    }
    let hint = if app.docker_host_network {
        format!("프로그램이 PORT 환경변수의 포트({port})로 열어야 합니다")
    } else {
        format!(
            "프로그램이 컨테이너 안에서 {} 포트를 0.0.0.0 으로 여는지 확인하세요",
            app.container_port.unwrap_or(0)
        )
    };
    Err(last_err.context(format!(
        "{}{} 가 {HEALTH_SECS}초 안에 응답하지 않았습니다. {hint}. 웹이 아닌 프로그램이면 헬스체크 경로를 비우세요",
        port, app.health_path
    )))
}

fn pull_hint(e: anyhow::Error, app: &App) -> anyhow::Error {
    let m = format!("{e:#}").to_ascii_lowercase();
    let hint = if m.contains("denied") || m.contains("unauthorized") || m.contains("authentication")
    {
        "이미지가 비공개이거나 이름이 틀렸습니다. 비공개 이미지는 '레지스트리 · 웹훅' 탭에서 로그인한 뒤 다시 배포하세요."
    } else if m.contains("toomanyrequests") || m.contains("rate limit") {
        "Docker Hub 의 받기 횟수 제한에 걸렸습니다. '레지스트리 · 웹훅' 탭에서 Docker Hub 에 로그인하거나 나중에 다시 하세요."
    } else if m.contains("no matching manifest") {
        "이 이미지에는 이 서버의 CPU 종류(x86_64 · ARM)용이 없습니다."
    } else if m.contains("not found") || m.contains("manifest unknown") {
        "그런 이미지나 태그가 없습니다. 이름과 태그를 확인하세요."
    } else {
        return e;
    };
    anyhow!("{hint} ({})\n원래 오류: {e:#}", registry_of(app.image()))
}

pub async fn deploy(
    state: &AppState,
    deploy_id: u64,
    app: &App,
    vars: &[EnvVar],
    log: &LogSink,
) -> anyhow::Result<String> {
    log.step("Docker 준비").await;
    // 패키지 설치 중에 끊으면 dpkg 가 깨지므로 취소 신호를 받지 않음
    helper::call_stream(state, &["docker-ensure"], &log.uncancellable(), 900).await?;
    if log.is_cancelled() {
        bail!("사용자가 배포를 취소했습니다");
    }

    log.step("이미지 받기").await;
    let release = deploy_id.to_string();
    let out = helper::call_stream(
        state,
        &["docker-pull", &app.slug, &release, app.image()],
        log,
        3600,
    )
    .await
    .map_err(|e| pull_hint(e, app))?;
    // 이미지 digest(sha256 64자)를 커밋 자리에 기록
    let digest = out
        .stdout
        .lines()
        .find_map(|l| l.strip_prefix("DIGEST "))
        .unwrap_or("")
        .trim()
        .chars()
        .take(64)
        .collect::<String>();
    sqlx::query("UPDATE deployments SET commit_sha = NULLIF(?, '') WHERE id = ?")
        .bind(&digest)
        .bind(deploy_id)
        .execute(&state.db)
        .await?;

    if !app.docker_host_network {
        let local: Vec<&str> = vars
            .iter()
            .filter(|v| v.value.contains("127.0.0.1") || v.value.contains("localhost"))
            .map(|v| v.key.as_str())
            .collect();
        if !local.is_empty() {
            log.line(format!(
                "※ {} 에 127.0.0.1 주소가 있습니다. 컨테이너 안에서는 서버의 DB·Redis 가 아니라 컨테이너 자신을 가리킵니다. \
                 서버의 DB 를 쓰려면 앱 설정에서 '서버의 DB·Redis 에 접속'을 켜세요",
                local.join(" · ")
            ))
            .await;
        }
    }

    log.step("컨테이너 실행").await;
    let activated: anyhow::Result<()> = async {
        install(state, app, vars, deploy_id, log).await?;
        log.step("헬스체크").await;
        if let Err(e) = health_check(state, app, log).await {
            log.line(format!("헬스체크 실패: {e:#}")).await;
            if let Ok(j) = helper::call_quiet(state, &["journal", &app.slug, "30"]).await {
                log.line("── 최근 컨테이너 로그 ──").await;
                for l in j.stdout.lines() {
                    log.line(l).await;
                }
            }
            return Err(e.context("새 이미지가 정상 동작하지 않아 배포를 중단했습니다"));
        }
        apply_nginx(state, app, log).await
    }
    .await;
    if let Err(e) = activated {
        revert(state, app, &log.uncancellable()).await;
        return Err(e);
    }

    if let Err(e) = helper::call(state, &["docker-prune", &app.slug], log).await {
        log.line(format!("오래된 이미지 정리 실패: {e:#}")).await;
    }
    sqlx::query(
        "UPDATE apps SET status = 'running', current_commit = NULLIF(?, ''), current_release = ? WHERE id = ?",
    )
    .bind(&digest)
    .bind(deploy_id)
    .bind(app.id)
    .execute(&state.db)
    .await?;
    Ok(digest)
}

/// 새 컨테이너가 실패 · 취소됐을 때 직전 컨테이너(이미지 · 포트 · 환경변수)로 되돌림
async fn revert(state: &AppState, app: &App, log: &LogSink) {
    match helper::call(state, &["docker-revert", &app.slug], log).await {
        Ok(o) if o.stdout.contains("REVERTED") => {
            log.line("↩ 이전 컨테이너로 되돌렸습니다 (패널의 설정·환경변수 값은 그대로)")
                .await
        }
        Ok(_) => log.line("이전 릴리스가 없어 되돌릴 대상이 없습니다").await,
        Err(e) => log.line(format!("되돌리기 실패: {e:#}")).await,
    }
}

/// 보관 중인 이전 이미지로 되돌리기 (설정 · 환경변수는 지금 값)
pub async fn rollback(state: &AppState, app: &App, release: u64) -> anyhow::Result<String> {
    let log = LogSink::capture();
    let vars = effective_env(state, app).await?;
    install(state, app, &vars, release, &log).await?;
    Ok(log.contents())
}

#[cfg(test)]
mod tests {
    use super::registry_of;

    #[test]
    fn registries() {
        assert_eq!(registry_of("nginx:1.29"), "docker.io");
        assert_eq!(registry_of("me/app"), "docker.io");
        assert_eq!(registry_of("ghcr.io/me/app:latest"), "ghcr.io");
        assert_eq!(registry_of("localhost/app"), "localhost");
        assert_eq!(registry_of("10.0.0.5:5000/app"), "10.0.0.5:5000");
    }
}
