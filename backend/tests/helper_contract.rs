//! 백엔드가 만드는 systemd 유닛 / Nginx 사이트가 rpanel-helper 의 화이트리스트 검증을
//! 통과하는지, 그리고 위험한 변형은 거부되는지 확인합니다. (bash 필요)

use std::{path::Path, process::Command};

use chrono::Utc;
use rpanel::{
    deploy::templates::{nginx_site, systemd_unit, AppPaths, SiteInput, UnitInput},
    models::App,
};

const DATA: &str = "/var/lib/rpanel";

fn helper() -> String {
    format!("{}/../deploy/rpanel-helper", env!("CARGO_MANIFEST_DIR"))
}

fn app(kind: &str) -> App {
    App {
        id: 1,
        project_id: Some(1),
        name: "Example API".into(),
        slug: "example-api".into(),
        kind: kind.into(),
        git_url: Some("ssh://git@192.0.2.10:2222/team/backend.git".into()),
        git_branch: "main".into(),
        root_dir: "".into(),
        build_cmd: None,
        start_cmd: Some("node dist/server.js".into()),
        binary_name: Some("hello-api".into()),
        output_dir: "dist".into(),
        port: Some(8101),
        api_proxy_port: Some(8101),
        domains: "example.com www.example.com".into(),
        health_path: "/".into(),
        status: "idle".into(),
        current_commit: None,
        current_release: None,
        webhook_token: "x".into(),
        redis_db: None,
        backup_schedule: "off".into(),
        backup_keep: 7,
        backup_last_scheduled: None,
        source: "git".into(),
        site_user: None,
        site_root: None,
        web_root: "".into(),
        proxy_target: None,
        ssl_mode: "none".into(),
        force_https: false,
        client_max_body_mb: 64,
        runtime_version: None,
        frontend_dir: None,
        app_role: None,
        csp_mode: "off".into(),
        csp_policy: None,
        low_ports: false,
        image: None,
        container_port: None,
        docker_host_network: false,
        docker_volumes: String::new(),
        docker_memory_mb: 0,
        registry_login: None,
        created_at: Utc::now(),
        updated_at: Utc::now(),
    }
}

/// helper 함수를 source 해서 검증 함수만 실행
fn validate(func: &str, content: &str, slug: &str) -> (bool, String) {
    let dir = std::env::temp_dir().join(format!(
        "rpanel-helper-test-{}-{}",
        std::process::id(),
        rand_id()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("file");
    std::fs::write(&f, content).unwrap();
    let script = format!(
        "set -euo pipefail; source '{}'; {func} '{}' '{slug}'",
        helper(),
        f.display()
    );
    let out = Command::new("bash")
        .arg("-c")
        .arg(script)
        .output()
        .expect("bash");
    let _ = std::fs::remove_dir_all(&dir);
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

fn rand_id() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos()
}

fn unit(kind: &str) -> String {
    let a = app(kind);
    let p = AppPaths::new(Path::new(DATA), &a.slug);
    systemd_unit(&UnitInput {
        app: &a,
        paths: &p,
        run_user: "rpanel-app",
        path_env: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    })
    .unwrap()
}

fn site(kind: &str) -> String {
    let a = app(kind);
    let p = AppPaths::new(Path::new(DATA), &a.slug);
    nginx_site(&SiteInput {
        app: &a,
        paths: &p,
        trusted_proxy: "10.0.0.10",
        ipv6: true,
    })
    .unwrap()
}

#[test]
fn generated_units_pass() {
    for kind in ["rust", "python"] {
        let (ok, err) = validate("validate_unit", &unit(kind), "example-api");
        assert!(ok, "{kind} unit rejected: {err}\n{}", unit(kind));
    }
}

#[test]
fn low_ports_unit_passes_and_other_caps_rejected() {
    let mut a = app("rust");
    a.low_ports = true;
    let p = AppPaths::new(Path::new(DATA), &a.slug);
    let u = systemd_unit(&UnitInput {
        app: &a,
        paths: &p,
        run_user: "rpanel-app",
        path_env: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    })
    .unwrap();
    let (ok, err) = validate("validate_unit", &u, "example-api");
    assert!(ok, "low_ports unit rejected: {err}\n{u}");
    // 다른 권한·다른 DATA_DIR 은 거부
    for (from, to) in [
        (
            "CAP_NET_BIND_SERVICE\nCapabilityBoundingSet",
            "CAP_SYS_ADMIN\nCapabilityBoundingSet",
        ),
        (
            "CapabilityBoundingSet=CAP_NET_BIND_SERVICE",
            "CapabilityBoundingSet=CAP_NET_BIND_SERVICE CAP_NET_RAW",
        ),
        ("Environment=DATA_DIR=", "Environment=DATA_DIR=/etc"),
        (
            "Environment=DATA_DIR=",
            "Environment=LD_PRELOAD=/tmp/x.so\nEnvironment=DATA_DIR=",
        ),
    ] {
        let bad = u.replacen(from, to, 1);
        assert_ne!(bad, u, "{from}");
        let (ok, _) = validate("validate_unit", &bad, "example-api");
        assert!(!ok, "should reject: {to}");
    }
}

#[test]
fn generated_sites_pass() {
    for kind in ["rust", "python", "static"] {
        let (ok, err) = validate("validate_site", &site(kind), "example-api");
        assert!(ok, "{kind} site rejected: {err}\n{}", site(kind));
    }
}

/// 보안 헤더(HSTS · CSP)가 들어간 설정도 helper 를 통과
#[test]
fn security_header_sites_pass() {
    for kind in ["rust", "static"] {
        for mode in ["off", "report", "enforce"] {
            let mut a = app(kind);
            a.ssl_mode = "letsencrypt".into();
            a.force_https = true;
            a.csp_mode = mode.into();
            a.csp_policy = Some(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; \
                 img-src 'self' https: data: blob:; object-src 'none'; frame-ancestors 'none'"
                    .into(),
            );
            let p = AppPaths::new(Path::new(DATA), &a.slug);
            let conf = nginx_site(&SiteInput {
                app: &a,
                paths: &p,
                trusted_proxy: "",
                ipv6: false,
            })
            .unwrap();
            assert!(conf.contains("Strict-Transport-Security"));
            assert_eq!(conf.contains("Content-Security-Policy"), mode != "off");
            let (ok, err) = validate("validate_site", &conf, "example-api");
            assert!(ok, "{kind}/{mode} rejected: {err}\n{conf}");
        }
    }
}

#[test]
fn dangerous_units_rejected() {
    let base = unit("rust");
    let cases = [
        base.replace("User=rpanel-app", "User=root"),
        base.replace("NoNewPrivileges=true", "NoNewPrivileges=false"),
        base.replace("[Service]\n", "[Service]\nExecStartPre=+/bin/sh -c id\n"),
        base.replace(
            "ExecStart=/var/lib/rpanel/apps/example-api/current/hello-api",
            "ExecStart=/bin/sh -c id",
        ),
        base.replace(
            "ExecStart=/var/lib/rpanel/apps/example-api/current/hello-api",
            "ExecStart=/var/lib/rpanel/apps/other/current/x",
        ),
        base.replace(
            "ReadWritePaths=/var/lib/rpanel/apps/example-api/data",
            "ReadWritePaths=/etc",
        ),
        base.replace(
            "EnvironmentFile=/var/lib/rpanel/apps/example-api/app.env",
            "EnvironmentFile=/etc/shadow",
        ),
        base.replace(
            "Environment=PATH=",
            "Environment=LD_PRELOAD=/tmp/x.so PATH=",
        ),
        format!("{base}\n[Service]\nAmbientCapabilities=CAP_NET_ADMIN\n"),
    ];
    for (i, c) in cases.iter().enumerate() {
        assert_ne!(c, &base, "case {i} did not change the unit");
        let (ok, _) = validate("validate_unit", c, "example-api");
        assert!(!ok, "dangerous unit case {i} was accepted:\n{c}");
    }
    // 다른 slug 경로로 검증하면 거부
    assert!(!validate("validate_unit", &base, "other-app").0);
}

#[test]
fn dangerous_sites_rejected() {
    let base = site("static");
    let cases = [
        base.replace("listen 80;", "listen 80 default_server;"),
        base.replace(
            "root /var/lib/rpanel/www/example-api/current;",
            "root /etc;",
        ),
        base.replace(
            "    index index.html;\n",
            "    index index.html;\n    include /etc/nginx/secret.conf;\n",
        ),
        base.replace(
            "    index index.html;\n",
            "    location /x { alias /etc/; }\n",
        ),
        base.replace(
            "proxy_pass http://127.0.0.1:8101;",
            "proxy_pass http://unix:/var/run/docker.sock:/;",
        ),
        base.replace(
            "access_log /var/log/nginx/rpanel-example-api-access.log;",
            "access_log /var/www/html/leak.log;",
        ),
        base.replace(
            "server_name example.com www.example.com;",
            "server_name example.com; return 301 http://evil;",
        ),
        base.replace(
            "client_max_body_size 64m;",
            "client_max_body_size 64m;\n    load_module /tmp/x.so;",
        ),
        // SEO 프록시: 변수는 로컬 백엔드 /api/seo/$1 에서만, error_page 는 @seo_static 만
        base.replace(
            "proxy_pass http://127.0.0.1:8101/api/seo/$1;",
            "proxy_pass http://evil.example/api/seo/$1;",
        ),
        base.replace(
            "proxy_pass http://127.0.0.1:8101/api/seo/$1;",
            "proxy_pass http://127.0.0.1:8101/api/seo/$request_uri;",
        ),
        base.replace(
            "error_page 404 502 503 504 = @seo_static;",
            "error_page 404 502 503 504 = /etc/passwd;",
        ),
        base.replace("location = /robots.txt {", "location = /etc {"),
        // add_header 는 정해진 헤더만, 한 줄에 지시어 하나
        base.replace(
            "add_header X-Frame-Options \"SAMEORIGIN\" always;",
            "add_header X-Frame-Options \"ALLOWALL\" always;",
        ),
        base.replace(
            "add_header Referrer-Policy \"strict-origin-when-cross-origin\" always;",
            "add_header Referrer-Policy \"x\" always; include /etc/nginx/secret.conf;",
        ),
        base.replace(
            "add_header X-Frame-Options \"SAMEORIGIN\" always;",
            "add_header Content-Security-Policy \"default-src 'self'\" always; include /etc/passwd;",
        ),
        base.replace(
            "add_header X-Frame-Options \"SAMEORIGIN\" always;",
            "add_header Content-Security-Policy \"a\" always; } server { listen 81; root /etc; location / { \"x\" always;",
        ),
        base.replace(
            "add_header X-Frame-Options \"SAMEORIGIN\" always;",
            "add_header Set-Cookie \"admin=1\" always;",
        ),
    ];
    for (i, c) in cases.iter().enumerate() {
        assert_ne!(c, &base, "case {i} did not change the site");
        let (ok, _) = validate("validate_site", c, "example-api");
        assert!(!ok, "dangerous site case {i} was accepted:\n{c}");
    }
}

#[test]
fn slug_validation_in_helper() {
    for bad in ["../etc", "Bad", "-x", "a b", "", "a;id"] {
        let out = Command::new("bash")
            .arg(helper())
            .arg("status")
            .arg(bad)
            .output()
            .unwrap();
        assert!(!out.status.success(), "slug {bad:?} accepted");
    }
    let out = Command::new("bash")
        .arg(helper())
        .arg("svc")
        .arg("reboot")
        .arg("ok-slug")
        .output()
        .unwrap();
    assert!(!out.status.success());
    let out = Command::new("bash")
        .arg(helper())
        .arg("journal")
        .arg("ok-slug")
        .arg("99999")
        .output()
        .unwrap();
    assert!(!out.status.success());
}

fn cron_job() -> rpanel::models::CronJob {
    rpanel::models::CronJob {
        id: 42,
        app_id: 1,
        name: "정리 작업".into(),
        schedule: "*-*-* 03:00:00".into(),
        command: "./hello-api --cleanup \"old\" $HOME".into(),
        enabled: true,
        created_at: Utc::now(),
        updated_at: Utc::now(),
    }
}

fn validate_args(func: &str, content: &str, args: &str) -> (bool, String) {
    let dir = std::env::temp_dir().join(format!(
        "rpanel-helper-test-{}-{}",
        std::process::id(),
        rand_id()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("file");
    std::fs::write(&f, content).unwrap();
    let script = format!(
        "set -euo pipefail; source '{}'; {func} '{}' {args}",
        helper(),
        f.display()
    );
    let out = Command::new("bash")
        .arg("-c")
        .arg(script)
        .output()
        .expect("bash");
    let _ = std::fs::remove_dir_all(&dir);
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn cron_units_pass_and_dangerous_rejected() {
    use rpanel::deploy::templates::{cron_service, cron_timer};
    let a = app("rust");
    let p = AppPaths::new(Path::new(DATA), &a.slug);
    let svc = cron_service(
        &a,
        &p,
        &cron_job(),
        "rpanel-app",
        "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    );
    let tmr = cron_timer(&a, &cron_job());
    let (ok, err) = validate_args("validate_unit", &svc, "example-api cron");
    assert!(ok, "cron service rejected: {err}\n{svc}");
    let (ok, err) = validate_args("validate_timer", &tmr, "example-api 42");
    assert!(ok, "timer rejected: {err}\n{tmr}");

    // 서비스 유닛 검증 모드로 cron 유닛을 넣으면 거부 (Type=oneshot)
    assert!(!validate_args("validate_unit", &svc, "example-api service").0);
    for bad in [
        svc.replace("User=rpanel-app", "User=root"),
        svc.replace("Type=oneshot", "Type=simple"),
        format!("{svc}Restart=always\n"),
    ] {
        assert!(
            !validate_args("validate_unit", &bad, "example-api cron").0,
            "accepted:\n{bad}"
        );
    }
    for bad in [
        tmr.replace(
            "Unit=rpanel-cron-example-api-42.service",
            "Unit=ssh.service",
        ),
        tmr.replace("OnCalendar=*-*-* 03:00:00", "OnCalendar=$(id)"),
        tmr.replace("WantedBy=timers.target", "WantedBy=multi-user.target"),
        tmr.replace("Persistent=true", "Persistent=true\nOnBootSec=1"),
    ] {
        assert!(
            !validate_args("validate_timer", &bad, "example-api 42").0,
            "accepted:\n{bad}"
        );
    }
    // 다른 id 로 검증하면 Unit= 불일치로 거부
    assert!(!validate_args("validate_timer", &tmr, "example-api 43").0);
}

#[test]
fn helper_rejects_bad_db_and_backup_args() {
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .output()
            .unwrap()
    };
    for (a, b) in [
        ("mysql", "x_user"),
        ("Bad", "u_ser"),
        ("ok_db", "root"),
        ("a`b", "u_ser"),
        ("db'x", "u_ser"),
        ("rpanel", "u_ser"),
    ] {
        let out = run(&["db-create", a, b]);
        assert!(!out.status.success(), "db-create {a} {b} accepted");
        let out = run(&["db-drop", a, b]);
        assert!(!out.status.success(), "db-drop {a} {b} accepted");
    }
    // 비밀번호는 표준입력으로만 — 세 번째 인자로 비밀번호를 넘기면 거부 (명령줄에 남음)
    for third in ["My_password-123", "-", "stdin2"] {
        let out = run(&["db-create", "ok_db", "ok_user", third]);
        assert!(!out.status.success(), "db-create 3rd arg {third} accepted");
        assert!(String::from_utf8_lossy(&out.stderr).contains("stdin"));
    }
    assert!(!run(&["backup-db", "app", "ok_db", "2026-10-13"])
        .status
        .success());
    assert!(!run(&["restore-db", "app", "ok_db", "../../etc/passwd"])
        .status
        .success());
    assert!(
        !run(&["restore-data", "app", "20261013-030000-db-x.sql.gz"])
            .status
            .success()
    );
    assert!(!run(&["nginx-log", "app", "secret", "10"]).status.success());
    assert!(!run(&["nginx-log", "../x", "access", "10"]).status.success());
    assert!(!run(&["run-cron", "app", "1;id"]).status.success());
}

// ───────────── 파일 사이트 · SSL ─────────────

fn files_app(kind: &str) -> App {
    let mut a = app(kind);
    a.source = "files".into();
    a.git_url = None;
    a.site_user = Some("example".into());
    a.site_root = Some("/home/example/htdocs/example.com".into());
    a
}

/// 레지스트리를 임시 파일로 두고 helper 함수 실행
fn validate_site_reg(func: &str, content: &str, args: &str) -> (bool, String) {
    let dir = std::env::temp_dir().join(format!(
        "rpanel-helper-reg-{}-{}",
        std::process::id(),
        rand_id()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("file");
    let reg = dir.join("site-users");
    std::fs::write(&f, content).unwrap();
    std::fs::write(
        &reg,
        "example-api example /home/example/htdocs/example.com\n",
    )
    .unwrap();
    let script = format!(
        "set -euo pipefail; export RPANEL_TEST_SITES_REG='{}'; source '{}'; {func} '{}' {args}",
        reg.display(),
        helper(),
        f.display()
    );
    let out = Command::new("bash")
        .arg("-c")
        .arg(script)
        .output()
        .expect("bash");
    let _ = std::fs::remove_dir_all(&dir);
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

fn site_of(a: &App) -> String {
    let p = AppPaths::new(Path::new(DATA), &a.slug);
    nginx_site(&SiteInput {
        app: a,
        paths: &p,
        trusted_proxy: "",
        ipv6: true,
    })
    .unwrap()
}

#[test]
fn file_sites_pass() {
    for kind in ["rust", "python", "static"] {
        for (ssl, force) in [("none", false), ("letsencrypt", true), ("custom", false)] {
            let mut a = files_app(kind);
            a.ssl_mode = ssl.into();
            a.force_https = force;
            a.web_root = if kind == "static" {
                "public".into()
            } else {
                "".into()
            };
            let conf = site_of(&a);
            let (ok, err) = validate_site_reg("validate_site", &conf, "example-api");
            assert!(ok, "{kind}/{ssl} rejected: {err}\n{conf}");
        }
    }
    let mut p = app("proxy");
    p.source = "none".into();
    p.proxy_target = Some("https://10.0.0.11:8443/app".into());
    let (ok, err) = validate_site_reg("validate_site", &site_of(&p), "example-api");
    assert!(ok, "proxy rejected: {err}");
}

#[test]
fn dangerous_file_sites_rejected() {
    let mut a = files_app("static");
    a.ssl_mode = "letsencrypt".into();
    let base = site_of(&a);
    let cases = [
        base.replace(
            "root /home/example/htdocs/example.com;",
            "root /home/otheruser/htdocs/x;",
        ),
        base.replace("root /home/example/htdocs/example.com;", "root /etc;"),
        base.replace(
            "root /home/example/htdocs/example.com;",
            "root /home/example/htdocs/example.com/../../..;",
        ),
        base.replace(
            "try_files $uri $uri/ =404;",
            "try_files $uri $uri/ =404;\n        include /etc/passwd;",
        ),
        base.replace(
            "try_files $uri $uri/ =404;",
            "try_files $uri $uri/ =404;\n        fastcgi_pass 127.0.0.1:9000;",
        ),
        base.replace(
            "ssl_certificate /etc/letsencrypt/live/rpanel-example-api/fullchain.pem;",
            "ssl_certificate /etc/letsencrypt/live/rpanel-other/fullchain.pem;",
        ),
        base.replace(
            "listen 443 ssl http2;",
            "listen 443 ssl http2 default_server;",
        ),
        base.replace("deny all;", "allow all;"),
        format!("{base}\nserver {{\n    listen 80;\n    return 302 http://evil;\n}}\n"),
    ];
    for (i, c) in cases.iter().enumerate() {
        assert_ne!(c, &base, "case {i} did not change");
        let (ok, _) = validate_site_reg("validate_site", c, "example-api");
        assert!(!ok, "dangerous file-site case {i} accepted:\n{c}");
    }
    // 레지스트리에 없는 slug 의 사이트 루트는 거부
    let (ok, _) = validate_site_reg("validate_site", &base, "other-app");
    assert!(!ok);
}

#[test]
fn site_units_contract() {
    for kind in ["rust", "python"] {
        let a = files_app(kind);
        let p = AppPaths::new(Path::new(DATA), &a.slug);
        let u = systemd_unit(&UnitInput {
            app: &a,
            paths: &p,
            run_user: "rpanel-app",
            path_env: "/usr/bin:/bin",
        })
        .unwrap();
        let (ok, err) = validate_site_reg("validate_unit", &u, "example-api");
        assert!(ok, "site unit rejected: {err}\n{u}");
        for bad in [
            u.replace("User=example", "User=root"),
            u.replace("User=example", "User=rpanel-app"),
            u.replace("ReadWritePaths=/home/example", "ReadWritePaths=/"),
            u.replace(
                "WorkingDirectory=/home/example/htdocs/example.com",
                "WorkingDirectory=/root",
            ),
        ] {
            let (ok, _) = validate_site_reg("validate_unit", &bad, "example-api");
            assert!(!ok, "dangerous site unit accepted:\n{bad}");
        }
    }
}

#[test]
fn helper_rejects_bad_site_args() {
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .output()
            .unwrap()
    };
    for (user, domain) in [
        ("root", "a.com"),
        ("www-data", "a.com"),
        ("Ab", "a.com"),
        ("ok-user", "bad_domain"),
        ("ok-user", "a.com;id"),
        ("x;id", "a.com"),
    ] {
        assert!(
            !run(&["site-create", "app", user, domain, "rust"])
                .status
                .success(),
            "site-create {user} {domain}"
        );
    }
    assert!(!run(&["site-create", "app", "okuser", "a.com", "shell"])
        .status
        .success());
    assert!(!run(&["site-create", "app", "okuser", "a.com", "php"])
        .status
        .success());
    assert!(!run(&["ssl-issue", "app", "not-an-email", "a.com"])
        .status
        .success());
    assert!(
        !run(&["ssl-issue", "app", "a@b.com", "a.com", "--deploy-hook=id"])
            .status
            .success()
    );
    assert!(
        !run(&["restore-files", "app", "20261013-030000-data.tar.gz"])
            .status
            .success()
    );
}

/// helper 함수 하나를 인자와 함께 실행 (source 후 호출)
fn helper_fn(call: &str) -> bool {
    let script = format!("set -euo pipefail; source '{}'; {call}", helper());
    Command::new("bash")
        .arg("-c")
        .arg(script)
        .output()
        .expect("bash")
        .status
        .success()
}

#[test]
fn account_and_backup_args() {
    // Redis 계정 이름·키 패턴: 설정 파일·명령 주입에 쓰일 수 있는 문자는 거부
    assert!(helper_fn("valid_redis_user cache_ro"));
    for bad in [
        "default",
        "ab",
        "Bad",
        "'a b'",
        "'x\nuser evil on'",
        "'a;b'",
    ] {
        assert!(!helper_fn(&format!("valid_redis_user {bad}")), "{bad}");
    }
    assert!(helper_fn("valid_key_pattern 'myapp:*'"));
    for bad in ["'a b'", "'~* +@all'", "'x\nuser evil'", "''", "'&*'"] {
        assert!(!helper_fn(&format!("valid_key_pattern {bad}")), "{bad}");
    }
    // 비밀번호: URL·SQL 에 그대로 넣을 수 있는 문자만
    assert!(helper_fn("echo Good_pass-123 | read_password >/dev/null"));
    for bad in [
        "short",
        "\"has space 123\"",
        "\"quote'1234567\"",
        "\"semi;colon123\"",
    ] {
        assert!(
            !helper_fn(&format!("echo {bad} | read_password >/dev/null")),
            "{bad}"
        );
    }
    // 백업 폴더: 앱 slug 또는 _databases 만
    assert!(helper_fn("valid_backup_scope _databases"));
    assert!(helper_fn("valid_backup_scope example-api"));
    for bad in ["../etc", "_other", "''"] {
        assert!(!helper_fn(&format!("valid_backup_scope {bad}")), "{bad}");
    }
}

#[test]
fn helper_rejects_bad_runtime_args() {
    let tmp = std::env::temp_dir().join(format!("rpanel-rt-{}", std::process::id()));
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .env("RPANEL_TEST_RUNTIMES", &tmp)
            .output()
            .unwrap()
    };
    for (lang, v) in [
        ("python", "3"),
        ("python", "2.7"),
        ("python", "3.12;id"),
        ("python", "../3.12"),
        ("python", "3.12.1"),
        ("node", "v22"),
        ("node", "8"),
        ("node", "22/../../etc"),
        ("node", "lts"),
        ("java", "9"),
        ("java", "1.8"),
        ("java", "21;id"),
        ("java", "../21"),
        ("java", "jdk21"),
        ("java", "41"),
        ("maven", "2"),
        ("maven", "3.9.11"),
        ("maven", "3;id"),
        ("gradle", "6"),
        ("gradle", "../9"),
        ("gradle", "8.14.3"),
        ("ruby", "3.3"),
        ("rust", "1.85"),
        ("", ""),
    ] {
        let out = run(&["runtime-install", lang, v]);
        assert!(!out.status.success(), "runtime-install {lang} {v} accepted");
        let out = run(&["runtime-remove", lang, v]);
        assert!(!out.status.success(), "runtime-remove {lang} {v} accepted");
    }
    // 정상 인자로 지우기는 (없어도) 성공하고, 지정 폴더 밖은 건드리지 않음
    std::fs::create_dir_all(tmp.join("node/22/bin")).unwrap();
    std::fs::create_dir_all(tmp.join("node/20/bin")).unwrap();
    std::fs::create_dir_all(tmp.join("java/21/bin")).unwrap();
    std::fs::create_dir_all(tmp.join("java/17/bin")).unwrap();
    let out = run(&["runtime-remove", "java", "21"]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(!tmp.join("java/21").exists());
    assert!(tmp.join("java/17").exists());
    let out = run(&["runtime-remove", "node", "22"]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(!tmp.join("node/22").exists());
    assert!(tmp.join("node/20").exists());
    let out = run(&["runtime-remove", "python", "3.12"]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn helper_system_log_whitelist() {
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .output()
            .unwrap()
    };
    for (kind, n) in [
        ("auth", "10"),
        ("../etc/shadow", "10"),
        ("panel;id", "10"),
        ("", "10"),
        ("panel", "0"),
        ("panel", "99999"),
        ("panel", "1;id"),
    ] {
        assert!(
            !run(&["system-log", kind, n]).status.success(),
            "system-log {kind} {n} accepted"
        );
    }
    for kind in ["panel", "nginx", "ssh", "mariadb", "redis"] {
        assert!(run(&["system-log", kind, "5"]).status.success(), "{kind}");
    }
    for n in ["0", "1001", "5;id", "-1", "abc"] {
        assert!(
            !run(&["system-events", n]).status.success(),
            "system-events {n} accepted"
        );
    }
    assert!(run(&["system-events", "5"]).status.success());

    // 패널 서비스 전체(_SYSTEMD_UNIT=rpanel.service 단독)를 고르면 helper 를 부를 때마다
    // sudo 가 남기는 기록이 최근 이벤트를 다 채워 다른 서비스가 안 보임 (v0.22.2 에서 고침)
    let src = std::fs::read_to_string(helper()).unwrap();
    let start = src.find("  system-events)").unwrap();
    let block = &src[start..start + src[start..].find(";;").unwrap()];
    assert!(
        block.contains("_SYSTEMD_UNIT=rpanel.service SYSLOG_IDENTIFIER=rpanel"),
        "system-events must select only the panel's own log lines"
    );
    for u in ["nginx", "mariadb", "redis-server", "cron"] {
        assert!(
            block.contains(&format!("UNIT={u}.service")),
            "{u} start/stop/fail lines"
        );
    }
}

#[test]
fn helper_rejects_bad_mongo_backup_args() {
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .env("RPANEL_TEST_ENV_FILE", "/nonexistent")
            .output()
            .unwrap()
    };
    for db in [
        "admin",
        "local",
        "config",
        "rpanel_logs",
        "Shop",
        "a;b",
        "../x",
        "x",
    ] {
        let out = run(&["backup-mongo", "_databases", db, "20261016-120000"]);
        assert!(!out.status.success(), "backup-mongo {db} accepted");
        let out = run(&[
            "restore-mongo",
            "_databases",
            db,
            &format!("20261016-120000-mongo-{db}.archive.gz"),
        ]);
        assert!(!out.status.success(), "restore-mongo {db} accepted");
    }
    // 다른 DB 의 백업 파일로 복원 금지, 잘못된 파일 이름 거부
    assert!(!run(&[
        "restore-mongo",
        "_databases",
        "shop",
        "20261016-120000-mongo-other.archive.gz"
    ])
    .status
    .success());
    assert!(
        !run(&["restore-mongo", "_databases", "shop", "../../etc/passwd"])
            .status
            .success()
    );
    assert!(
        !run(&["backup-mongo", "bad scope", "shop", "20261016-120000"])
            .status
            .success()
    );
    // MONGODB_URL 이 없으면 덤프하지 않음
    let out = run(&["backup-mongo", "_databases", "shop", "20261016-120000"]);
    assert!(!out.status.success());
}

#[test]
fn helper_panel_domain() {
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .output()
            .unwrap()
    };
    for (d, e) in [
        ("", "a@b.co"),
        ("panel", "a@b.co"),
        ("Panel.Example.com", "a@b.co"),
        ("panel.example.com;id", "a@b.co"),
        ("panel.example.com", "not-an-email"),
        ("panel.example.com", ""),
    ] {
        assert!(
            !run(&["panel-domain-set", d, e]).status.success(),
            "{d} {e} accepted"
        );
    }
    // 만들어지는 설정: 인증서 전에는 80(ACME)만, 뒤에는 443 + 패널 API 프록시
    let tmp = std::env::temp_dir().join(format!("rpanel-pd-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).unwrap();
    std::fs::write(
        tmp.join("rpanel-shop.conf"),
        "server {\n    server_name shop.example.com www.shop.example.com;\n}\n",
    )
    .unwrap();
    let script = |body: &str| {
        Command::new("bash")
            .arg("-c")
            .arg(format!(
                "source '{}'; AVAIL='{}'; {body}",
                helper(),
                tmp.display()
            ))
            .output()
            .unwrap()
    };
    let out = script("panel_domain_conf panel.example.com");
    let s = String::from_utf8_lossy(&out.stdout);
    assert!(
        s.contains("server_name panel.example.com;")
            && s.contains("acme-challenge")
            && !s.contains("443"),
        "{s}"
    );
    let out = script("panel_domain_conf panel.example.com /etc/letsencrypt/live/rpanel-panel-domain/fullchain.pem /k.pem");
    let s = String::from_utf8_lossy(&out.stdout);
    assert!(
        s.contains("listen 443 ssl http2;")
            && s.contains("proxy_pass http://127.0.0.1:8090;")
            && s.contains("return 301 https://$host$request_uri;"),
        "{s}"
    );
    assert!(!script("panel_domain_conflict www.shop.example.com")
        .status
        .success());
    assert!(script("panel_domain_conflict panel.example.com")
        .status
        .success());
    assert!(
        script("panel_domain_conflict shop.example")
            .status
            .success(),
        "no partial match"
    );
    let _ = std::fs::remove_dir_all(&tmp);
}

#[test]
fn helper_db_engine_and_panel_access() {
    let run = |args: &[&str], env: Option<&std::path::Path>| {
        let mut c = Command::new("bash");
        c.arg(helper()).args(args);
        if let Some(p) = env {
            c.env("RPANEL_TEST_PANEL_ALLOW", p);
        }
        c.output().unwrap()
    };
    for (e, v) in [
        ("mariadb", "10.6"),
        ("mariadb", "11.4;id"),
        ("mysql", "8.0"),
        ("mongodb", "7.0"),
        ("redis", "6"),
        ("", ""),
    ] {
        let out = run(&["db-engine-downgrade", e, v], None);
        assert!(!out.status.success(), "downgrade {e} {v} accepted");
        assert!(String::from_utf8_lossy(&out.stderr).contains("고를 수 없는 버전"));
        let out = run(&["db-engine-upgrade", e, v], None);
        assert!(!out.status.success(), "{e} {v} accepted");
        assert!(
            String::from_utf8_lossy(&out.stderr).contains("고를 수 없는 버전"),
            "{e} {v}: validation must run first"
        );
    }
    let f = std::env::temp_dir().join(format!("rpanel-allow-{}.conf", std::process::id()));
    for bad in [
        "",
        "1.2.3.4;deny all",
        "300.1.1.1",
        "10.0.0.0/33",
        "abc",
        "1.2.3.4 5.6.7.8",
        "::1/129",
    ] {
        assert!(
            !run(&["panel-access", bad], Some(&f)).status.success(),
            "{bad} accepted"
        );
    }
    assert!(run(
        &["panel-access", "203.0.113.5,10.0.0.0/24,2001:db8::/32"],
        Some(&f)
    )
    .status
    .success());
    let s = std::fs::read_to_string(&f).unwrap();
    assert!(s.starts_with("# managed by rpanel"), "{s}");
    assert!(s.contains("allow 203.0.113.5;\nallow 10.0.0.0/24;\nallow 2001:db8::/32;\nallow 127.0.0.1;\ndeny all;"), "{s}");
    assert!(run(&["panel-access", "any"], Some(&f)).status.success());
    let s = std::fs::read_to_string(&f).unwrap();
    assert!(!s.contains("deny"), "{s}");
    let _ = std::fs::remove_file(&f);
}

#[test]
fn helper_storage_path_rules() {
    for ok in [
        "/data/backups",
        "/srv/rpanel",
        "/mnt/hdd1/rp_files",
        "/backup",
    ] {
        assert!(helper_fn(&format!("valid_storage_path '{ok}'")), "{ok}");
    }
    for bad in [
        "",
        "/",
        "data",
        "/data/",
        "/data//x",
        "/data/../etc",
        "/data/./x",
        "/etc/x",
        "/var/lib/rpanel/x",
        "/var",
        "/home/me/b",
        "/tmp/x",
        "/usr",
        "/data/a b",
        "/data/$(id)",
        "/root",
        "/proc/1",
    ] {
        assert!(!helper_fn(&format!("valid_storage_path '{bad}'")), "{bad}");
    }
    assert!(!helper_fn("storage_subdirs etc"));
    // 다른 종류 위치와 겹침
    let dir = std::env::temp_dir().join(format!("rp-storage-{}", rand_id()));
    std::fs::create_dir_all(&dir).unwrap();
    let reg = dir.join("storage");
    std::fs::write(&reg, "projects /data/projects\n").unwrap();
    let with = |call: &str| helper_fn(&format!("STORAGE_REG='{}'; {call}", reg.display()));
    assert!(!with("storage_no_overlap backups /data/projects/b"));
    assert!(!with("storage_no_overlap backups /data"));
    assert!(with("storage_no_overlap backups /data/projects2"));
    assert!(with("[[ $(storage_get projects) == /data/projects ]]"));
    // 같은 위치 · 기본 위치로 되돌리기(이미 기본)는 거부
    assert!(!with("storage_set projects /data/projects"));
    assert!(!with("storage_set backups default"));
    std::fs::remove_dir_all(&dir).ok();
}

// ───────────── 웹 터미널 ─────────────

fn run_helper(args: &[&str], env: &[(&str, &str)]) -> (bool, String, String) {
    let mut c = Command::new("bash");
    c.arg(helper()).args(args);
    for (k, v) in env {
        c.env(k, v);
    }
    let out = c.output().expect("bash");
    (
        out.status.success(),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn root_terminal_is_off_without_root_owned_flag() {
    let dir =
        std::env::temp_dir().join(format!("rpanel-term-{}-{}", std::process::id(), rand_id()));
    std::fs::create_dir_all(&dir).unwrap();
    let flag = dir.join("terminal-root");
    let f = flag.display().to_string();
    let env = [("RPANEL_TEST_TERM_FLAG", f.as_str())];

    // 파일이 없으면 꺼짐, 서버 터미널도 열리지 않음
    let (ok, out, _) = run_helper(&["term-root-status"], &env);
    assert!(ok);
    assert_eq!(out.trim(), "off");
    let (ok, _, err) = run_helper(&["term-root", "1"], &env);
    assert!(!ok);
    assert!(err.contains("꺼져"), "{err}");

    // root 가 아닌 사용자가 만든 파일은 무시 (패널이 스스로 켜지 못함)
    std::fs::write(&flag, "x\n").unwrap();
    // SAFETY: getuid 는 항상 성공
    if unsafe { libc::getuid() } != 0 {
        let (_, out, _) = run_helper(&["term-root-status"], &env);
        assert_eq!(out.trim(), "off");
    }
    // 심볼릭 링크도 무시
    std::fs::remove_file(&flag).unwrap();
    std::os::unix::fs::symlink("/etc/hostname", &flag).unwrap();
    let (_, out, _) = run_helper(&["term-root-status"], &env);
    assert_eq!(out.trim(), "off");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn terminal_commands_validate_arguments() {
    for bad in ["", "abc", "1;id", "-1", "12345678901234"] {
        let (ok, _, err) = run_helper(&["term-root", bad], &[]);
        assert!(!ok, "term-root {bad:?} accepted");
        assert!(err.contains("invalid panel user id"), "{err}");
    }
    for bad in ["", "../etc", "Blog", "a b", "-x"] {
        let (ok, _, err) = run_helper(&["term-site", bad], &[]);
        assert!(!ok, "term-site {bad:?} accepted");
        assert!(err.contains("invalid slug"), "{err}");
    }
}

#[test]
fn site_terminal_needs_a_registered_site_user() {
    let dir = std::env::temp_dir().join(format!(
        "rpanel-term-reg-{}-{}",
        std::process::id(),
        rand_id()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let reg = dir.join("site-users");
    std::fs::write(
        &reg,
        "blog root /root\nshop nosuchuser-xyz /home/nosuchuser-xyz\n",
    )
    .unwrap();
    let r = reg.display().to_string();
    let env = [("RPANEL_TEST_SITES_REG", r.as_str())];
    // 등록 안 된 사이트
    let (ok, _, err) = run_helper(&["term-site", "unknown"], &env);
    assert!(!ok);
    assert!(err.contains("사이트 계정이 없습니다"), "{err}");
    // 예약된 이름(root 등)은 등록돼 있어도 거부
    let (ok, _, err) = run_helper(&["term-site", "blog"], &env);
    assert!(!ok);
    assert!(err.contains("reserved user name"), "{err}");
    // 리눅스 계정이 없는 경우
    let (ok, _, err) = run_helper(&["term-site", "shop"], &env);
    assert!(!ok);
    assert!(err.contains("리눅스 계정이 없습니다"), "{err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn helper_server_protection_args() {
    let tmp = std::env::temp_dir().join(format!("rpanel-protect-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).unwrap();
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .env("RPANEL_TEST_F2B_CONF", tmp.join("f2b.local"))
            .env("RPANEL_TEST_AU_DIR", &tmp)
            .env("RPANEL_TEST_PANEL_REALIP", tmp.join("realip.conf"))
            .env("RPANEL_TEST_AV", tmp.join("av"))
            .output()
            .unwrap()
    };
    // fail2ban: 숫자 범위 · 예외 IP 목록 검사
    for bad in [
        ["59", "600", "5", "1", "none"],
        ["3600", "600", "0", "1", "none"],
        ["3600", "600", "5", "2", "none"],
        ["3600", "600", "5", "1", "1.2.3.4;x"],
        ["3600", "600", "5", "1", "1.2.3.4\nenabled = false"],
        ["3600", "99999", "5", "1", "none"],
    ] {
        let mut a = vec!["fail2ban-enable"];
        a.extend(bad);
        assert!(!run(&a).status.success(), "{bad:?} accepted");
    }
    assert!(run(&[
        "fail2ban-enable",
        "3600",
        "600",
        "5",
        "0",
        "203.0.113.5,10.0.0.0/24"
    ])
    .status
    .success());
    let s = std::fs::read_to_string(tmp.join("f2b.local")).unwrap();
    assert!(s.starts_with("# managed by rpanel"), "{s}");
    assert!(
        s.contains("ignoreip = 127.0.0.1/8 ::1 203.0.113.5 10.0.0.0/24\n"),
        "{s}"
    );
    assert!(s.contains("[sshd]\nenabled = true"), "{s}");
    assert!(s.contains("[recidive]\nenabled  = false"), "{s}");
    for bad in [
        &["fail2ban-ban", "nginx", "1.2.3.4"][..],
        &["fail2ban-unban", "1.2.3.4/8"],
        &["fail2ban-ban", "sshd", "127.0.0.1"],
    ] {
        assert!(!run(bad).status.success(), "{bad:?} accepted");
    }

    // 자동 업데이트: 범위 · 시각
    for bad in [
        ["maybe", "security", "0", "04:00", "1"],
        ["on", "everything", "0", "04:00", "1"],
        ["on", "security", "0", "24:00", "1"],
        ["on", "security", "0", "4:00", "1"],
        ["on", "security", "2", "04:00", "1"],
    ] {
        let mut a = vec!["autoupdate-set"];
        a.extend(bad);
        assert!(!run(&a).status.success(), "{bad:?} accepted");
    }
    assert!(
        run(&["autoupdate-set", "on", "security", "1", "03:15", "1"])
            .status
            .success()
    );
    let s = std::fs::read_to_string(tmp.join("52rpanel-unattended")).unwrap();
    assert!(
        s.contains("Automatic-Reboot \"true\";") && s.contains("Reboot-Time \"03:15\";"),
        "{s}"
    );
    assert!(
        !s.contains("-updates"),
        "security scope must not add -updates: {s}"
    );
    let p = std::fs::read_to_string(tmp.join("20auto-upgrades")).unwrap();
    assert!(
        p.contains("APT::Periodic::Unattended-Upgrade \"1\";"),
        "{p}"
    );

    // 바이러스 검사: 대상 · 예약 · 격리 번호
    for bad in [
        &["av-scan", "../etc"][..],
        &["av-scan", "all", "root"],
        &["av-scan-run", "all"],
        &["av-schedule", "hourly"],
        &["av-schedule", "daily", "25:00"],
        &["av-quarantine", "x", "/etc/passwd"],
        &["av-quarantine", "1", "/etc/passwd"],
        &["av-restore", "../../etc/passwd"],
        &["av-delete", "20261113000306-48A66A0B"],
    ] {
        assert!(!run(bad).status.success(), "{bad:?} accepted");
    }

    // 패널 실제 IP: 프록시 하나만, 모든 주소 금지
    for bad in [
        "",
        "0.0.0.0/0",
        "::/0",
        "1.2.3.4;",
        "10.0.0.10 real_ip_header X",
    ] {
        assert!(
            !run(&["panel-realip", bad]).status.success(),
            "{bad} accepted"
        );
    }
    assert!(run(&["panel-realip", "10.0.0.10"]).status.success());
    let s = std::fs::read_to_string(tmp.join("realip.conf")).unwrap();
    assert!(
        s.contains("set_real_ip_from 10.0.0.10;\nreal_ip_header X-Forwarded-For;"),
        "{s}"
    );
    assert!(run(&["panel-realip", "none"]).status.success());
    assert!(!tmp.join("realip.conf").exists());
    let _ = std::fs::remove_dir_all(&tmp);
}

/// `명령 | grep -q …` 는 set -o pipefail 에서 앞 명령이 SIGPIPE 로 끝나 "못 찾음"이 될 수 있습니다
/// (출력이 큰 apt-config dump · tar 목록에서 실제로 발생 → 보안 점검 오판 · 아카이브 검사 통과).
/// grep -q 대신 `grep … >/dev/null` 로 끝까지 읽게 합니다.
#[test]
fn helper_has_no_pipefail_grep_q() {
    let src = std::fs::read_to_string(helper()).unwrap();
    let bad: Vec<String> = src
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.trim_start().starts_with('#'))
        .filter(|(_, l)| {
            l.split('|').skip(1).any(|seg| {
                let seg = seg.trim_start();
                seg.starts_with("grep -")
                    && seg[5..].split_whitespace().next().is_some_and(|f| {
                        f.starts_with('-') && !f.starts_with("--") && f.contains('q')
                    })
            })
        })
        .map(|(i, l)| format!("{}: {}", i + 1, l.trim()))
        .collect();
    assert!(
        bad.is_empty(),
        "pipefail 에서 틀릴 수 있는 grep -q:\n{}",
        bad.join("\n")
    );
}

#[test]
fn helper_reboot_args() {
    for bad in ["4", "601", "x", "10;id", ""] {
        let out = Command::new("bash")
            .arg(helper())
            .args(["server-reboot", bad])
            .output()
            .unwrap();
        assert!(!out.status.success(), "{bad} accepted");
    }
}

#[test]
fn helper_ssh_and_tls_args() {
    let tmp = std::env::temp_dir().join(format!("rpanel-ssh-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).unwrap();
    let conf = tmp.join("05-rpanel.conf");
    let run = |args: &[&str]| {
        Command::new("bash")
            .arg(helper())
            .args(args)
            .env("RPANEL_TEST_SSHD_CONF", &conf)
            .output()
            .unwrap()
    };
    // sshd 설정: 포트 · 값 검사
    for bad in [
        ["0", "yes", "no", "0"],
        ["65536", "yes", "no", "0"],
        ["22;id", "yes", "no", "0"],
        ["2222", "maybe", "no", "0"],
        ["2222", "no", "yes", "1"],
        ["2222", "yes", "without-password", "0"],
        ["2222", "yes", "no", "2"],
        ["2222\nPermitRootLogin yes", "yes", "no", "0"],
    ] {
        let mut a = vec!["ssh-config"];
        a.extend(bad);
        assert!(!run(&a).status.success(), "{bad:?} accepted");
    }
    assert!(run(&["ssh-config", "2222", "no", "prohibit-password", "1"])
        .status
        .success());
    let s = std::fs::read_to_string(&conf).unwrap();
    assert!(s.starts_with("# managed by rpanel"), "{s}");
    assert!(
        s.contains("\nPort 2222\n") && s.contains("\nPasswordAuthentication no\n"),
        "{s}"
    );
    assert!(
        s.contains("Match Group rpanel-sites\n    PasswordAuthentication yes"),
        "{s}"
    );
    assert!(run(&["ssh-config", "22", "yes", "no", "0"])
        .status
        .success());
    let s = std::fs::read_to_string(&conf).unwrap();
    assert!(
        !s.contains("Match"),
        "비밀번호 로그인이 켜져 있으면 예외 블록 없음: {s}"
    );

    // 키: 계정 이름 · 키 형식 · 지문 형식
    let key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq0b2ZmZXJz me@laptop";
    for bad in [
        &["ssh-key-add", "../root", key][..],
        &["ssh-key-add", "root;id", key],
        &[
            "ssh-key-add",
            "root",
            "command=\"id\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA x",
        ],
        &["ssh-key-add", "root", "ssh-ed25519 short"],
        &["ssh-key-add", "root", "-----BEGIN OPENSSH PRIVATE KEY-----"],
        &[
            "ssh-key-add",
            "root",
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA\nssh-rsa AAAAB3NzaC1yc2EAAAA",
        ],
        &["ssh-key-remove", "root", "MD5:aa:bb"],
        &["ssh-key-remove", "root", "SHA256:short"],
        &["ssh-keys", "Bad User"],
    ] {
        assert!(!run(bad).status.success(), "{bad:?} accepted");
    }

    // 앞단 HTTPS 확인 · 바이러스 검사 옵션
    for bad in [
        &["tls-check", "x;id"][..],
        &["tls-check", "-connect evil"],
        &["tls-check", "shop.example.com", "1.2.3.4;id"],
        &["tls-check", "shop.example.com", "10.0.0.0/8"],
        &["av-scan", "all", "panel", "2"],
        &["av-scan", "all", "panel", "1;id"],
    ] {
        assert!(!run(bad).status.success(), "{bad:?} accepted");
    }
    let _ = std::fs::remove_dir_all(&tmp);
}

// ───────────── Docker 이미지 앱 ─────────────

/// docker · systemctl 을 가짜 함수로 바꾸고 helper 함수를 실행. (성공 여부, 출력, 만든 유닛, env 파일)
fn docker_run(script: &str) -> (bool, String, String, String) {
    let dir = std::env::temp_dir().join(format!(
        "rpanel-helper-docker-{}-{}",
        std::process::id(),
        rand_id()
    ));
    std::fs::create_dir_all(dir.join("units")).unwrap();
    let full = format!(
        "set -euo pipefail; export RPANEL_TEST_DOCKER_DIR='{0}/docker' RPANEL_TEST_UNIT_DIR='{0}/units'; source '{1}'; \
         docker() {{ echo \"docker $*\"; }}; systemctl() {{ :; }}; {script}",
        dir.display(),
        helper()
    );
    let out = Command::new("bash").arg("-c").arg(full).output().unwrap();
    let read = |p: &str| {
        std::fs::read_to_string(dir.join(p))
            .unwrap_or_default()
            .replace(dir.to_str().unwrap(), "")
    };
    let res = (
        out.status.success(),
        String::from_utf8_lossy(&out.stdout).into_owned() + &String::from_utf8_lossy(&out.stderr),
        read("units/rpanel-app-shop.service"),
        read("docker/shop/env"),
    );
    let _ = std::fs::remove_dir_all(&dir);
    res
}

#[test]
fn docker_unit_is_built_by_helper() {
    let (ok, out, unit, env) = docker_run(
        "printf 'A=x \"y\" $z\\nPORT=80\\n' | main docker-install shop 7 8101 80 256 /data /app/up",
    );
    assert!(ok, "{out}");
    let run = unit
        .lines()
        .find(|l| l.starts_with("ExecStart="))
        .unwrap()
        .to_string();
    for want in [
        "--name rpanel-app-shop",
        "--publish 127.0.0.1:8101:80/tcp",
        "--security-opt no-new-privileges",
        "--pull never",
        "--memory 256m",
        ":/data --volume rpanel-shop-",
        ":/app/up rpanel.local/app:shop.7",
    ] {
        assert!(run.contains(want), "{want}\n{run}");
    }
    for never in ["--privileged", "docker.sock", "--network", "--device"] {
        assert!(!run.contains(never), "{never}\n{run}");
    }
    // 환경변수 값은 유닛(누구나 읽음)이 아니라 root 전용 파일에 그대로
    assert_eq!(env, "A=x \"y\" $z\nPORT=80\n");
    assert!(!unit.contains("\"y\""));

    // 서버 네트워크: 포트를 열지 않고 낮은 포트 권한도 뺌
    let (ok, out, unit, _) =
        docker_run("printf 'PORT=8101\\n' | main docker-install shop 7 8101 host 0");
    assert!(ok, "{out}");
    assert!(unit.contains("--network host --cap-drop NET_BIND_SERVICE"));
    assert!(!unit.contains("--publish") && !unit.contains("--memory"));
}

#[test]
fn docker_rejects_dangerous_args() {
    for args in [
        "shop 7 80 80 0",
        "shop 7 8101 '80 --privileged' 0",
        "shop 7 8101 bridge 0",
        "shop 'x --privileged' 8101 80 0",
        "shop 7 8101 80 '1 --privileged'",
        "'../x' 7 8101 80 0",
        "shop 7 8101 80 0 /data:/etc",
        "shop 7 8101 80 0 '/a --privileged'",
        "shop 7 8101 80 0 /a/../b",
        "shop 7 8101 80 0 /proc",
        "shop 7 8101 80 0 relative",
        "shop 7 8101",
    ] {
        let (ok, out, unit, _) =
            docker_run(&format!("printf 'A=1\\n' | main docker-install {args}"));
        assert!(!ok && unit.is_empty(), "accepted: {args}\n{out}");
    }
    // 값 없는 KEY 는 Docker 가 root 의 환경변수를 넣어 주므로 거부
    for env in ["SECRET", "A=1\\nSECRET", "--x=1"] {
        let (ok, _, unit, _) = docker_run(&format!(
            "printf -- '{env}\\n' | main docker-install shop 7 8101 80 0"
        ));
        assert!(!ok && unit.is_empty(), "accepted env: {env}");
    }
    for image in [
        "''",
        "--help",
        "'nginx --all'",
        "'nginx;id'",
        "Nginx",
        "https://x/y",
        "rpanel.local/app:other.1",
    ] {
        let (ok, out, ..) = docker_run(&format!("main docker-pull shop 7 {image}"));
        assert!(!ok && !out.contains("docker pull"), "{image}: {out}");
    }
    for (reg, user) in [
        ("--help", "me"),
        ("ghcr.io/x", "me"),
        ("ghcr.io", "-p"),
        ("ghcr.io", "'a b'"),
    ] {
        let (ok, ..) = docker_run(&format!("echo pw | main docker-login shop {reg} {user}"));
        assert!(!ok, "{reg} {user}");
    }
}

#[test]
fn docker_revert_restores_previous_unit_and_env() {
    let (ok, out, unit, env) = docker_run(
        "printf 'V=1\\n' | main docker-install shop 1 8101 80 0; \
         printf 'V=2\\n' | main docker-install shop 2 8101 80 0; main docker-revert shop",
    );
    assert!(ok, "{out}");
    assert!(out.contains("REVERTED"), "{out}");
    assert!(unit.contains("rpanel.local/app:shop.1\n"), "{unit}");
    assert_eq!(env, "V=1\n");
    let (ok, out, ..) = docker_run(
        "printf 'V=1\\n' | main docker-install shop 1 8101 80 0; main docker-revert shop",
    );
    assert!(ok && out.contains("NONE"), "{out}");
}

/// 백엔드와 helper 의 이미지 이름 규칙이 같은지 (한쪽만 바뀌면 화면에서는 저장되고 배포에서 실패)
#[test]
fn docker_image_rules_match_backend() {
    for image in [
        "nginx",
        "nginx:1.29-alpine",
        "me/my_app",
        "me/my__app",
        "ghcr.io/me/app:v1.2.3",
        "10.0.0.5:5000/team/app",
        "a..b",
        "nginx:",
        "nginx:-x",
        "me//app",
        "UPPER/app",
        "a@sha256:12",
    ] {
        let (ok, ..) = docker_run(&format!("valid_image '{image}'"));
        assert_eq!(ok, rpanel::validate::image(image).is_ok(), "{image}");
    }
}

#[test]
fn docker_sites_and_env() {
    let mut a = app("docker");
    a.source = "image".into();
    a.container_port = Some(3000);
    let conf = site_of(&a);
    assert!(conf.contains("proxy_pass http://127.0.0.1:8101;"));
    let (ok, err) = validate("validate_site", &conf, "example-api");
    assert!(ok, "{err}\n{conf}");

    use rpanel::{deploy::docker::env_lines, models::EnvVar};
    let v = |k: &str, v: &str| EnvVar {
        key: k.into(),
        value: v.into(),
    };
    assert_eq!(
        env_lines(&a, &[v("Q", "a \"b\" $c\n")]),
        "PORT=3000\nBIND_ADDR=0.0.0.0:3000\nQ=a \"b\" $c\n"
    );
    a.docker_host_network = true;
    assert_eq!(
        env_lines(&a, &[v("PORT", "9")]),
        "BIND_ADDR=127.0.0.1:8101\nPORT=9\n"
    );
}
