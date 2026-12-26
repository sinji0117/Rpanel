use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct User {
    pub id: u64,
    pub email: String,
    pub password_hash: String,
    pub role: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct UserView {
    pub id: u64,
    pub email: String,
    pub role: String,
    pub created_at: DateTime<Utc>,
}

impl From<User> for UserView {
    fn from(u: User) -> Self {
        Self {
            id: u.id,
            email: u.email,
            role: u.role,
            created_at: u.created_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Project {
    pub id: u64,
    pub name: String,
    pub description: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppKind {
    Rust,
    Python,
    Node,
    Java,
    Static,
    Proxy,
    /// 레지스트리에서 받은 Docker 이미지
    Docker,
}

impl AppKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            AppKind::Rust => "rust",
            AppKind::Python => "python",
            AppKind::Node => "node",
            AppKind::Java => "java",
            AppKind::Static => "static",
            AppKind::Proxy => "proxy",
            AppKind::Docker => "docker",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "rust" => Some(Self::Rust),
            "python" => Some(Self::Python),
            "node" => Some(Self::Node),
            "java" => Some(Self::Java),
            "static" => Some(Self::Static),
            "proxy" => Some(Self::Proxy),
            "docker" => Some(Self::Docker),
            _ => None,
        }
    }
    /// systemd 서비스로 상주하는 앱인가 (포트 필요)
    pub fn is_service(&self) -> bool {
        matches!(
            self,
            AppKind::Rust | AppKind::Python | AppKind::Node | AppKind::Java | AppKind::Docker
        )
    }

    /// 시작 명령으로 실행하는 서비스 앱의 기본 시작 명령
    pub fn default_start(&self, source: Source) -> &'static str {
        match (self, source) {
            (AppKind::Python, _) => crate::deploy::templates::PYTHON_DEFAULT_START,
            (AppKind::Node, Source::Git) => "npm start",
            (AppKind::Node, _) => "node server.js",
            (AppKind::Java, Source::Git) => "java $JAVA_OPTS -jar app.jar",
            (AppKind::Java, _) => "java $JAVA_OPTS App.java",
            _ => "./app",
        }
    }
}

/// 앱 소스
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// Git 저장소에서 빌드
    Git,
    /// 사이트 유저 홈(/home/<유저>/htdocs/<도메인>)의 파일을 그대로 서비스
    Files,
    /// 파일 없음 (리버스 프록시)
    None,
    /// Docker 이미지
    Image,
}

impl Source {
    pub fn as_str(&self) -> &'static str {
        match self {
            Source::Git => "git",
            Source::Files => "files",
            Source::None => "none",
            Source::Image => "image",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "git" => Some(Self::Git),
            "files" => Some(Self::Files),
            "none" => Some(Self::None),
            "image" => Some(Self::Image),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct App {
    pub id: u64,
    pub project_id: Option<u64>,
    pub name: String,
    pub slug: String,
    pub kind: String,
    pub git_url: Option<String>,
    pub git_branch: String,
    pub root_dir: String,
    pub build_cmd: Option<String>,
    pub start_cmd: Option<String>,
    pub binary_name: Option<String>,
    pub output_dir: String,
    pub port: Option<u32>,
    pub api_proxy_port: Option<u32>,
    pub domains: String,
    pub health_path: String,
    pub status: String,
    pub current_commit: Option<String>,
    /// 현재 활성 릴리스(배포 id)
    pub current_release: Option<u64>,
    #[serde(skip_serializing)]
    pub webhook_token: String,
    /// 배정된 Redis DB 번호
    pub redis_db: Option<u32>,
    /// off | daily | weekly
    pub backup_schedule: String,
    pub backup_keep: u32,
    pub backup_last_scheduled: Option<DateTime<Utc>>,
    pub source: String,
    pub site_user: Option<String>,
    pub site_root: Option<String>,
    pub web_root: String,
    pub proxy_target: Option<String>,
    /// none | letsencrypt | custom
    pub ssl_mode: String,
    pub force_https: bool,
    pub client_max_body_mb: u32,
    /// 언어 런타임 버전 (None = 기본 버전)
    pub runtime_version: Option<String>,
    /// Rust·Python Git 앱: 먼저 npm 으로 빌드할 프런트엔드 폴더 (저장소 기준, 없으면 None)
    pub frontend_dir: Option<String>,
    /// Static 앱의 용도: front(사용자 화면) · admin(관리자 화면)
    pub app_role: Option<String>,
    /// Content-Security-Policy: off | report (Report-Only) | enforce
    pub csp_mode: String,
    /// CSP 정책 문자열 (validate::csp 통과한 값만)
    pub csp_policy: Option<String>,
    /// 1024 미만 포트를 직접 열 수 있음 (메일 서버 등, CAP_NET_BIND_SERVICE 만 부여)
    pub low_ports: bool,
    /// Docker 앱의 이미지 (예: ghcr.io/me/app:latest)
    pub image: Option<String>,
    /// 컨테이너 안에서 여는 포트
    pub container_port: Option<u32>,
    /// 서버 네트워크로 실행 (127.0.0.1 의 DB·Redis 접속)
    pub docker_host_network: bool,
    /// 남겨 둘 컨테이너 폴더 (공백 구분)
    pub docker_volumes: String,
    /// 메모리 제한 MB (0 = 없음)
    pub docker_memory_mb: u32,
    /// 로그인한 "레지스트리 계정" (비밀번호는 저장하지 않음)
    pub registry_login: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl App {
    pub fn kind(&self) -> AppKind {
        AppKind::parse(&self.kind).unwrap_or(AppKind::Static)
    }
    pub fn source(&self) -> Source {
        Source::parse(&self.source).unwrap_or(Source::Git)
    }
    pub fn git_url(&self) -> &str {
        self.git_url.as_deref().unwrap_or("")
    }
    pub fn image(&self) -> &str {
        self.image.as_deref().unwrap_or("")
    }
    /// Nginx 가 서비스하는 디렉토리 (파일 기반 사이트)
    pub fn document_root(&self) -> Option<String> {
        let root = self.site_root.as_deref()?;
        Some(if self.web_root.is_empty() {
            root.to_string()
        } else {
            format!("{root}/{}", self.web_root)
        })
    }
    pub fn has_ssl(&self) -> bool {
        self.ssl_mode == "letsencrypt" || self.ssl_mode == "custom"
    }
    pub fn domain_list(&self) -> Vec<&str> {
        self.domains.split_whitespace().collect()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct EnvVar {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Deployment {
    pub id: u64,
    pub app_id: u64,
    pub status: String,
    pub triggered_by: Option<u64>,
    pub commit_sha: Option<String>,
    pub error: Option<String>,
    pub started_at: Option<DateTime<Utc>>,
    pub finished_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AuditLog {
    pub id: u64,
    pub user_id: Option<u64>,
    pub email: Option<String>,
    pub action: String,
    pub target: String,
    pub ip: String,
    pub created_at: DateTime<Utc>,
}

pub const APP_COLUMNS: &str = "id, project_id, name, slug, kind, git_url, git_branch, root_dir, build_cmd, start_cmd, \
     binary_name, output_dir, port, api_proxy_port, domains, health_path, status, current_commit, current_release, webhook_token, redis_db, backup_schedule, backup_keep, backup_last_scheduled, source, site_user, site_root, web_root, \
     proxy_target, ssl_mode, force_https, client_max_body_mb, runtime_version, frontend_dir, app_role, \
     csp_mode, csp_policy, low_ports, image, container_port, docker_host_network, docker_volumes, docker_memory_mb, registry_login, created_at, updated_at";

pub const DEPLOY_COLUMNS: &str =
    "id, app_id, status, triggered_by, commit_sha, error, started_at, finished_at, created_at";

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AppDatabase {
    pub id: u64,
    /// None = 앱에 연결하지 않은 독립 데이터베이스
    pub app_id: Option<u64>,
    pub name: String,
    pub username: String,
    #[serde(skip_serializing)]
    pub password: String,
    pub env_key: String,
    pub created_at: DateTime<Utc>,
}

pub const DB_COLUMNS: &str = "id, app_id, name, username, password, env_key, created_at";

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct Backup {
    pub id: u64,
    /// None = 앱에 연결하지 않은 데이터베이스의 백업
    pub app_id: Option<u64>,
    pub database_id: Option<u64>,
    pub job_id: Option<u64>,
    pub kind: String,
    pub target: String,
    pub file: String,
    pub size_bytes: u64,
    pub status: String,
    pub error: Option<String>,
    pub trigger_by: String,
    pub created_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

pub const BACKUP_COLUMNS: &str =
    "id, app_id, database_id, job_id, kind, target, file, size_bytes, status, error, trigger_by, created_at, finished_at";

/// 데이터베이스에 추가로 만든 계정
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DbUser {
    pub id: u64,
    pub database_id: u64,
    pub username: String,
    #[serde(skip_serializing)]
    pub password: String,
    /// all | read
    pub privileges: String,
    pub created_at: DateTime<Utc>,
}

pub const DB_USER_COLUMNS: &str = "id, database_id, username, password, privileges, created_at";

/// Redis ACL 계정
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RedisUser {
    pub id: u64,
    pub username: String,
    #[serde(skip_serializing)]
    pub password: String,
    pub key_pattern: String,
    pub readonly: bool,
    pub db_index: u32,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

pub const REDIS_USER_COLUMNS: &str =
    "id, username, password, key_pattern, readonly, db_index, note, created_at";

/// 백업 예약
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct BackupJob {
    pub id: u64,
    pub name: String,
    /// app | database | all
    pub target: String,
    pub app_id: Option<u64>,
    pub database_id: Option<u64>,
    /// hourly | daily | weekly
    pub schedule: String,
    pub hour: u8,
    pub minute: u8,
    /// 0 = 일요일 … 6 = 토요일
    pub weekday: u8,
    pub keep_count: u32,
    pub enabled: bool,
    pub last_run_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

pub const BACKUP_JOB_COLUMNS: &str = "id, name, target, app_id, database_id, schedule, hour, minute, weekday, keep_count, enabled, last_run_at, created_at, updated_at";

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct CronJob {
    pub id: u64,
    pub app_id: u64,
    pub name: String,
    pub schedule: String,
    pub command: String,
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

pub const CRON_COLUMNS: &str =
    "id, app_id, name, schedule, command, enabled, created_at, updated_at";
