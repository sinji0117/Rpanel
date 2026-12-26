#!/bin/bash
# Rpanel 설치 엔진 — Ubuntu 24.04 에 패널과 필요한 프로그램을 설치·설정합니다.
# (Nginx · MariaDB · Redis · Rust · Python · Node.js(프런트 빌드용) · Let's Encrypt)
#
#   보통은 저장소 맨 위의 install.sh / update.sh 로 실행합니다:
#     curl -fsSL https://raw.githubusercontent.com/sinji0117/Rpanel/main/install.sh | sudo bash
#
#   소스를 직접 받은 경우:
#     sudo ./deploy/install.sh [옵션]
#
# 옵션
#   --mode=standalone        (기본) 이 서버가 80/443 을 직접 받고 SSL 도 여기서 발급 (Let's Encrypt)
#   --mode=proxy             앞단 리버스 프록시(Nginx Proxy Manager 등)가 SSL 을 처리하고 :80 으로 전달
#   --trusted-proxy=IP       proxy 모드에서 앞단 프록시 IP (실제 접속자 IP 복원 + 80 포트 허용 대상)
#   --allow-from=CIDR,...    SSH·패널(8443) 접속 허용 대역 (기본: 어디서나, any 로 되돌림)
#   --panel-domain=DOMAIN    패널 접속 도메인 (standalone 에서 Let's Encrypt 인증서 발급, --email 필요)
#   --email=EMAIL            Let's Encrypt 계정 이메일
#   --no-firewall            ufw 를 건드리지 않음 (--firewall 로 다시 켬)
#   --no-ssh-password        사이트 유저의 SSH/SFTP 비밀번호 로그인을 켜지 않음 (--ssh-password 로 다시 켬)
#   --dry-run-mode           패널을 RPANEL_EXEC_MODE=dry-run 으로 시작 (둘러보기용)
#   --no-build               빌드 생략 (이미 빌드된 결과물 사용)
#   --no-mongodb             MongoDB 를 설치하지 않음 (패널 로그는 MariaDB 에 저장, --mongodb 로 다시 켬)
#   --no-swap                메모리가 2GB 보다 적어도 스왑 파일을 만들지 않음
#
# 환경변수 RPANEL_INSTALL_FROM=auto|release|source — 업데이트 때 미리 빌드한 묶음을 쓸지 (install.sh·update.sh 가 넘김)
#
# 여러 번 실행해도 안전합니다. 비밀값과 처음 고른 옵션은 /etc/rpanel/rpanel.env 에 저장돼 다음 실행(업데이트)에도 그대로 쓰입니다.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENVF=/etc/rpanel/rpanel.env
envget() { [[ -f $ENVF ]] && grep -E "^$1=" "$ENVF" | tail -n1 | cut -d= -f2- || true; }

# 옵션 기본값: 지난번 설치 때 저장한 값 → 없으면 기본
BUILD=1
EXEC_MODE=real
MODE_ARG=""
FIREWALL="$(envget RPANEL_FIREWALL)"; [[ "$FIREWALL" == 0 ]] || FIREWALL=1
SSH_PASSWORD="$(envget RPANEL_SSH_PASSWORD)"; [[ "$SSH_PASSWORD" == 0 ]] || SSH_PASSWORD=1
PROXY_IP="${RPANEL_TRUSTED_PROXY:-}"
ALLOW_FROM="$(envget RPANEL_ALLOW_FROM)"
PANEL_DOMAIN="$(envget RPANEL_PANEL_DOMAIN)"
EMAIL="$(envget RPANEL_EMAIL)"
MONGO="$(envget RPANEL_MONGODB)"; MONGO="${MONGO:-1}"
SWAP=1
INSTALL_FROM="${RPANEL_INSTALL_FROM:-$(envget RPANEL_INSTALL_FROM)}"
case "$INSTALL_FROM" in release|source) ;; *) INSTALL_FROM=auto ;; esac
for arg in "$@"; do
  case "$arg" in
    --mode=*) MODE_ARG="${arg#*=}" ;;
    --trusted-proxy=*) PROXY_IP="${arg#*=}" ;;
    --allow-from=any|--allow-from=) ALLOW_FROM="" ;;
    --allow-from=*) ALLOW_FROM="${arg#*=}" ;;
    --panel-domain=*) PANEL_DOMAIN="${arg#*=}" ;;
    --email=*) EMAIL="${arg#*=}" ;;
    --no-build) BUILD=0 ;;
    --no-mongodb) MONGO=0 ;;
    --mongodb) MONGO=1 ;;
    --no-swap) SWAP=0 ;;
    --no-firewall) FIREWALL=0 ;;
    --firewall) FIREWALL=1 ;;
    --no-ssh-password) SSH_PASSWORD=0 ;;
    --ssh-password) SSH_PASSWORD=1 ;;
    --dry-run-mode) EXEC_MODE=dry-run ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) echo "알 수 없는 옵션: $arg  (--help)" >&2; exit 2 ;;
  esac
done

PANEL_PORT=8443
# IPv6 가 꺼진 서버(일부 VM·컨테이너)에서는 [::] 리스닝을 쓰지 않음
if [[ -s /proc/net/if_inet6 ]]; then IPV6=true; else IPV6=false; fi
say()  { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✘ %s\033[0m\n' "$*" >&2; exit 1; }

# ── 진행 표시: 단계 번호 + 진행 바, 오래 걸리는 명령은 경과 시간 표시 ──
# (터미널 글꼴에 따라 깨지지 않도록 ASCII 문자만 사용)
STEP=0
STEP_TOTAL="${STEP_TOTAL:-8}"
STEP_LABEL="${RPANEL_STEP_LABEL:-}"
TTY=0; [[ -t 1 ]] && TTY=1
bar() { # bar <현재> <전체> <폭>
  local n="$1" total="$2" w="${3:-30}" fill
  fill=$(( n * w / total ))
  printf '[%s%s] %3d%%' "$(printf '%*s' "$fill" '' | tr ' ' '#')" "$(printf '%*s' "$(( w - fill ))" '' | tr ' ' '-')" $(( n * 100 / total ))
}
step() { # step <제목> — 다음 단계로
  STEP=$(( STEP + 1 ))
  printf '\n\033[1;32m%s%s %d/%d  %s\033[0m\n' "$STEP_LABEL" "$(bar "$STEP" "$STEP_TOTAL")" "$STEP" "$STEP_TOTAL" "$*"
}
# spin <설명> <명령…> — 명령 출력은 로그 파일로, 화면에는 경과 시간. 실패하면 로그 끝부분을 보여 주고 실패 반환
SPIN_LOG="${SPIN_LOG:-/var/log/rpanel-install.log}"
spin() {
  local msg="$1"; shift
  local start=$SECONDS pid rc i=0 el frames='|/-\'
  printf '\n==== %s: %s\n' "$(date '+%F %T')" "$msg" >> "$SPIN_LOG" 2>/dev/null || SPIN_LOG=/dev/null
  local from=0; [[ "$SPIN_LOG" != /dev/null ]] && from=$(wc -l < "$SPIN_LOG")
  "$@" >> "$SPIN_LOG" 2>&1 &
  pid=$!
  if (( TTY )); then
    while kill -0 "$pid" 2>/dev/null; do
      el=$(( SECONDS - start ))
      printf '\r  %s %s  %d분 %02d초 ' "${frames:i++%4:1}" "$msg" $(( el / 60 )) $(( el % 60 ))
      sleep 0.5
    done
  fi
  if wait "$pid"; then rc=0; else rc=$?; fi
  el=$(( SECONDS - start ))
  if (( TTY )); then printf '\r\033[K'; fi
  if (( rc == 0 )); then
    printf '  %s (%d분 %02d초)\n' "$msg" $(( el / 60 )) $(( el % 60 ))
  else
    printf '\033[1;31m  %s — 실패 (로그: %s)\033[0m\n' "$msg" "$SPIN_LOG"
    if [[ "$SPIN_LOG" != /dev/null ]]; then tail -n +"$(( from + 1 ))" "$SPIN_LOG" | tail -n 30 | sed 's/^/    /'; fi
  fi
  return "$rc"
}

[[ $EUID -eq 0 ]] || die "root 로 실행하세요: sudo $0"
. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || warn "Ubuntu 24.04 기준 스크립트입니다 — 현재: ${PRETTY_NAME:-unknown}"
export DEBIAN_FRONTEND=noninteractive

genpw() { openssl rand -hex 24; }
mem_mb() { awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo; }

# 모드: 인자 > 기존 설정 > standalone
EDGE="${MODE_ARG:-}"
if [[ -z "$EDGE" ]]; then
  case "$(envget RPANEL_EDGE_MODE)" in proxy) EDGE=proxy ;; *) EDGE=standalone ;; esac
fi
[[ "$EDGE" == standalone || "$EDGE" == proxy ]] || die "--mode 는 standalone 또는 proxy"
[[ -n "$PROXY_IP" ]] || PROXY_IP="$(envget RPANEL_TRUSTED_PROXY)"
if [[ "$EDGE" == proxy ]]; then
  [[ -n "$PROXY_IP" ]] || die "proxy 모드에는 --trusted-proxy=<앞단 프록시 IP> 가 필요합니다"
  [[ "$PROXY_IP" =~ ^[0-9a-fA-F.:/]+$ ]] || die "--trusted-proxy 형식 오류: $PROXY_IP"
else
  PROXY_IP=""
fi
[[ -z "$ALLOW_FROM" ]] || [[ "$ALLOW_FROM" =~ ^[0-9a-fA-F.:/,]+$ ]] || die "--allow-from 형식 오류 (예: 10.0.0.0/24,100.64.0.0/10)"
[[ -z "$PANEL_DOMAIN" ]] || [[ "$PANEL_DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "--panel-domain 형식 오류"
[[ -z "$PANEL_DOMAIN" || -n "$EMAIL" ]] || die "--panel-domain 에는 --email 이 필요합니다"
info "설치 모드: $EDGE${PROXY_IP:+ (앞단 프록시 $PROXY_IP)}"

# ───────────────────────── 1. 기본 ─────────────────────────
STEP_TOTAL=$(( 8 + MONGO ))
step "기본 패키지"
spin "패키지 목록 받기 (apt-get update)" apt-get update -q || die "apt-get update 실패"
spin "기본 패키지 설치 (Nginx · MariaDB · Redis · Python …)" apt-get install -y -q curl ca-certificates gnupg git rsync openssl sudo build-essential pkg-config libssl-dev \
  openssh-client openssh-server nginx mariadb-server mariadb-client redis-server ufw certbot unzip zip \
  python3 python3-venv python3-pip python3-dev acl xz-utils || die "기본 패키지 설치 실패"
# 컨테이너(Docker · LXC): 스왑 · 게스트 에이전트는 호스트가 맡음
IN_CONTAINER=0; systemd-detect-virt -cq 2>/dev/null && IN_CONTAINER=1
(( IN_CONTAINER )) && SWAP=0
# 가상머신이면 게스트 에이전트 (없어도 무관)
(( IN_CONTAINER )) || apt-get install -y -q qemu-guest-agent >/dev/null 2>&1 || true
# 시간대가 UTC 기본값이면 서울로 (이미 정했다면 유지)
[[ "$(timedatectl show -p Timezone --value 2>/dev/null || echo UTC)" == "Etc/UTC" || "$(timedatectl show -p Timezone --value 2>/dev/null || echo UTC)" == "UTC" ]] \
  && timedatectl set-timezone "${RPANEL_TZ:-Asia/Seoul}" 2>/dev/null || true
systemctl enable --now qemu-guest-agent >/dev/null 2>&1 || true
# 메모리가 2GB 보다 적고 스왑이 없으면 2GB 스왑 파일 (DB 여러 개 + 빌드 중 메모리 부족 방지)
if [[ $SWAP -eq 1 && "$(mem_mb)" -lt 2000 && -z "$(swapon --show=NAME --noheadings 2>/dev/null)" && ! -e /swapfile ]]; then
  if [[ "$(df -Pm / | awk 'NR==2 {print $4}')" -gt 8192 ]]; then
    if { fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none; } \
      && chmod 0600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
      grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
      info "메모리가 $(mem_mb)MB 라서 2GB 스왑 파일을 만들었습니다 (/swapfile)"
    else
      rm -f /swapfile
      warn "스왑 파일을 만들지 못했습니다 — 메모리가 부족하면 설치·빌드가 멈출 수 있습니다"
    fi
  fi
fi
info "$(nginx -v 2>&1) · $(mariadb --version | awk '{print $5}' | tr -d ,) · $(redis-server --version | awk '{print $3}')"

# ───────────────────────── 2. MariaDB ─────────────────────────
step "MariaDB"
systemctl enable --now mariadb >/dev/null 2>&1 || true
# 다른 설정 파일보다 나중에 읽히도록 z- 접두어 (bind-address 를 덮어쓰는 설정이 있어도 확실히 적용)
cat > /etc/mysql/mariadb.conf.d/z-rpanel-bind.cnf <<'EOF'
# managed by rpanel install.sh — DB는 이 서버 안에서만 접속
[mysqld]
bind-address = 127.0.0.1
EOF
if [[ ! -f /etc/mysql/mariadb.conf.d/99-tuning.cnf ]]; then
  BP=$(( $(mem_mb) * 35 / 100 )); (( BP < 256 )) && BP=256
  cat > /etc/mysql/mariadb.conf.d/99-tuning.cnf <<EOF
# rpanel install.sh 가 RAM $(mem_mb)MB 기준으로 생성 — 자유롭게 수정하세요
[mysqld]
innodb_buffer_pool_size = ${BP}M
innodb_log_file_size = 512M
innodb_flush_log_at_trx_commit = 2
innodb_flush_method = O_DIRECT
max_connections = 200
tmp_table_size = 64M
max_heap_table_size = 64M
slow_query_log = 1
slow_query_log_file = /var/log/mysql/slow.log
long_query_time = 2
EOF
  info "innodb_buffer_pool_size = ${BP}M"
fi
systemctl restart mariadb
for _ in $(seq 1 30); do mariadb -e "SELECT 1" >/dev/null 2>&1 && break; sleep 1; done
mariadb -e "SELECT 1" >/dev/null 2>&1 || die "MariaDB 가 시작되지 않았습니다: journalctl -u mariadb -n 50"
# mariadb-secure-installation 과 같은 정리 (root 는 unix_socket 그대로)
mariadb <<'SQL'
DELETE FROM mysql.global_priv WHERE User = '';
DELETE FROM mysql.global_priv WHERE User = 'root' AND Host NOT IN ('localhost', '127.0.0.1', '::1');
DROP DATABASE IF EXISTS test;
DELETE FROM mysql.db WHERE Db = 'test' OR Db = 'test\_%';
FLUSH PRIVILEGES;
SQL
if ss -Htln 2>/dev/null | awk '{print $4}' | grep -E ':3306$' | grep -vE '^(127\.0\.0\.1|\[::1\]):' >/dev/null; then
  warn "3306 이 127.0.0.1 밖에서도 리스닝 중입니다: ss -tlnp | grep 3306"
else
  info "3306 → 127.0.0.1 만 리스닝"
fi

DB_URL="$(envget DATABASE_URL)"
if [[ -z "$DB_URL" || "$DB_URL" == *"<"* ]]; then
  DB_PW="$(genpw)"
  mariadb <<SQL
CREATE DATABASE IF NOT EXISTS rpanel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'rpanel'@'localhost' IDENTIFIED BY '$DB_PW';
ALTER USER 'rpanel'@'localhost' IDENTIFIED BY '$DB_PW';
GRANT ALL PRIVILEGES ON rpanel.* TO 'rpanel'@'localhost';
FLUSH PRIVILEGES;
SQL
  DB_URL="mysql://rpanel:$DB_PW@127.0.0.1:3306/rpanel"
  info "패널 DB 'rpanel' 과 계정 생성"
else
  info "기존 패널 DB 설정 유지"
fi

# ───────────────────────── 3. Redis ─────────────────────────
step "Redis"
RCONF=/etc/redis/redis.conf
[[ -f $RCONF ]] || die "$RCONF 가 없습니다"
redis_set() { # 활성 줄만 지우고 끝에 다시 씀 (주석 예시는 보존)
  sed -i -E "/^[[:space:]]*$1[[:space:]]/d" "$RCONF"
  echo "$1 $2" >> "$RCONF"
}
REDIS_PW="$(grep -E '^[[:space:]]*requirepass[[:space:]]' "$RCONF" | tail -n1 | awk '{print $2}' | tr -d '"' || true)"
if [[ -z "$REDIS_PW" ]]; then
  REDIS_PW="$(genpw)"
  info "Redis 비밀번호(requirepass) 새로 설정"
else
  info "기존 Redis 비밀번호 유지"
fi
redis_set bind "127.0.0.1 -::1"
redis_set protected-mode yes
redis_set requirepass "$REDIS_PW"
redis_set supervised systemd
grep -Eq '^[[:space:]]*maxmemory[[:space:]]' "$RCONF" || redis_set maxmemory 1gb
grep -Eq '^[[:space:]]*maxmemory-policy[[:space:]]' "$RCONF" || redis_set maxmemory-policy allkeys-lru
# 패널에서 만드는 Redis 계정(ACL)은 별도 파일에 저장 (비밀번호는 해시로만)
RUSERS=/etc/redis/rpanel-users.conf
[[ -f $RUSERS ]] || { echo "# managed by rpanel — 패널의 데이터베이스 화면에서 관리합니다" > "$RUSERS"; }
chown root:redis "$RUSERS"; chmod 0640 "$RUSERS"
grep -qx "include $RUSERS" "$RCONF" || echo "include $RUSERS" >> "$RCONF"
chmod 0640 "$RCONF"
systemctl enable redis-server >/dev/null 2>&1 || true
systemctl restart redis-server
for _ in $(seq 1 20); do REDISCLI_AUTH="$REDIS_PW" redis-cli ping 2>/dev/null | grep -q PONG && break; sleep 0.5; done
REDISCLI_AUTH="$REDIS_PW" redis-cli ping 2>/dev/null | grep -q PONG || die "Redis 가 응답하지 않습니다: journalctl -u redis-server -n 50"
REDIS_URL_V="$(envget REDIS_URL)"
if [[ -z "$REDIS_URL_V" || "$REDIS_URL_V" == *"<"* || "$REDIS_URL_V" != *":$REDIS_PW@"* ]]; then
  REDIS_URL_V="redis://:$REDIS_PW@127.0.0.1:6379/10"
fi

# ───────────────────────── 3-1. MongoDB ─────────────────────────
# 패널 로그 저장 + 프로젝트용 MongoDB. 127.0.0.1 에서만, 인증 필수. root 권한 관리자 계정을 패널에 넘김.
MONGO_URL_V="$(envget MONGODB_URL)"
if (( MONGO )); then
  step "MongoDB"
  ARCH="$(dpkg --print-architecture)"
  if [[ "$ARCH" == amd64 ]] && ! grep -qw avx /proc/cpuinfo; then
    warn "이 CPU(가상머신)에 AVX 기능이 없어 MongoDB 5 이상을 실행할 수 없습니다 — MongoDB 설치를 건너뜁니다"
    warn "가상머신이면 CPU 종류를 host 로 바꾼 뒤 'sudo rpanel-update --force --mongodb' 로 다시 설치하세요. 패널 로그는 MariaDB 에 저장됩니다"
    MONGO_URL_V=""
  else
    if ! command -v mongod >/dev/null; then
      curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | gpg --dearmor --yes -o /usr/share/keyrings/mongodb-server-8.0.gpg \
        || die "MongoDB 저장소 키를 받지 못했습니다 (인터넷 연결 확인, 또는 --no-mongodb)"
      echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse" \
        > /etc/apt/sources.list.d/mongodb-org-8.0.list
      spin "MongoDB 저장소 갱신" apt-get update -q || die "apt-get update 실패"
      spin "MongoDB 설치" apt-get install -y -q mongodb-org || die "MongoDB 설치 실패 (--no-mongodb 로 건너뛸 수 있습니다)"
    fi
    MCONF=/etc/mongod.conf
    # 바인드는 127.0.0.1 만
    if grep -qE '^\s*bindIp:' "$MCONF"; then sed -i -E 's/^(\s*)bindIp:.*/\1bindIp: 127.0.0.1/' "$MCONF"; fi
    # 커널 6.19+ 에서 MongoDB 8.x 시작 거부(SERVER-121912) 우회
    install -d -m 0755 /etc/systemd/system/mongod.service.d
    printf '%s\n' '# Rpanel: 커널 6.19+ 에서 MongoDB 8.x 가 시작을 거부하는 문제(SERVER-121912) 우회 — 다른 커널에서는 영향 없음' \
      '[Service]' 'Environment=GLIBC_TUNABLES=glibc.pthread.rseq=1' > /etc/systemd/system/mongod.service.d/rpanel-kernel.conf
    systemctl daemon-reload
    systemctl enable mongod >/dev/null 2>&1 || true
    mongo_up() { for _ in $(seq 1 40); do mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' "$@" 2>/dev/null | grep -q 1 && return 0; sleep 0.5; done; return 1; }
    MONGO_PW=""
    [[ -n "$MONGO_URL_V" ]] && MONGO_PW="$(echo "$MONGO_URL_V" | sed -nE 's#^mongodb://rpanel_admin:([^@]+)@.*#\1#p')"
    if [[ -z "$MONGO_PW" ]]; then
      # 처음: 인증 없이 띄워 관리자 계정을 만든 뒤 인증 켜기
      sed -i -E '/^security:/,/^[^ ]/{/^security:/d;/^\s+authorization:/d}' "$MCONF"
      systemctl restart mongod
      mongo_up || die "MongoDB 가 시작되지 않았습니다: journalctl -u mongod -n 50"
      MONGO_PW="$(genpw)"
      mongosh --quiet admin --eval "if (!db.getUser('rpanel_admin')) { db.createUser({user:'rpanel_admin', pwd:'$MONGO_PW', roles:['root']}) } else { db.changeUserPassword('rpanel_admin', '$MONGO_PW') }" >/dev/null \
        || die "MongoDB 관리자 계정을 만들지 못했습니다"
      info "MongoDB 관리자 계정 생성"
    fi
    grep -qE '^security:' "$MCONF" || printf '\nsecurity:\n  authorization: enabled\n' >> "$MCONF"
    systemctl restart mongod
    MONGO_URL_V="mongodb://rpanel_admin:$MONGO_PW@127.0.0.1:27017/?authSource=admin"
    mongo_up "$MONGO_URL_V" || die "MongoDB 인증 접속 실패: journalctl -u mongod -n 50"
    info "MongoDB $(mongod --version | awk 'NR==1{print $3}') · 127.0.0.1:27017 (인증 필수)"
  fi
else
  MONGO_URL_V=""
fi

# ───────────────────────── 4. Node.js ─────────────────────────
step "Node.js 22"
node_ok() {
  command -v node >/dev/null && command -v npm >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit((a>22||(a===22&&b>=12)||(a===20&&b>=19))?0:1)'
}
if ! node_ok; then
  spin "Node.js 저장소 추가" bash -c "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -" || die "Node.js 저장소 추가 실패"
  spin "Node.js 설치" apt-get install -y -q nodejs || die "Node.js 설치 실패"
fi
node_ok || die "Node.js 20.19+/22.12+ 설치 실패 (현재: $(node -v 2>/dev/null || echo 없음))"
info "node $(node -v) · npm $(npm -v)"

# ───────────────────────── 5. 사용자 · 빌드 ─────────────────────────
if [[ $BUILD -eq 1 ]]; then step "사용자 · Rust · 빌드"; else step "사용자 · Rust"; fi
id rpanel >/dev/null 2>&1 || useradd --system --home-dir /var/lib/rpanel --create-home --shell /usr/sbin/nologin rpanel
id rpanel-app >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin rpanel-app
install -d -o rpanel -g rpanel -m 0755 /var/lib/rpanel /var/lib/rpanel/builds /var/lib/rpanel/apps /var/lib/rpanel/www
install -d -o rpanel -g rpanel -m 0750 /var/lib/rpanel/staging /var/lib/rpanel/backups
install -d -o rpanel -g rpanel -m 0700 /var/lib/rpanel/keys
install -d -o root -g rpanel -m 0750 /etc/rpanel
install -d -o root -g root -m 0755 /var/lib/rpanel/acme
# 언어 런타임 (Python · Node.js 여러 버전) — 패널 런타임 메뉴에서 설치
install -d -o root -g root -m 0755 /opt/rpanel /opt/rpanel/runtimes /opt/rpanel/runtimes/bin
getent group rpanel-sites >/dev/null || groupadd --system rpanel-sites
getent group rpanel-sftp >/dev/null || groupadd --system rpanel-sftp       # SFTP 전용 사이트 계정
getent group rpanel-locked >/dev/null || groupadd --system rpanel-locked   # 잠근 사이트 계정

# rpanel 사용자로 실행 (프록시를 쓰는 서버라면 프록시 설정도 함께 전달)
PROXY_ENV=()
for v in http_proxy https_proxy HTTP_PROXY HTTPS_PROXY no_proxy NO_PROXY SSL_CERT_FILE NODE_EXTRA_CA_CERTS; do
  [[ -n "${!v:-}" ]] && PROXY_ENV+=("$v=${!v}")
done
as_rpanel() { sudo -u rpanel -H env "${PROXY_ENV[@]}" "$@"; }

CARGO=/var/lib/rpanel/.cargo/bin/cargo
if [[ ! -x $CARGO ]]; then
  info "Rust 설치 (rustup — 앱 빌드에도 사용)"
  RUSTUP_INIT="$(mktemp /tmp/rustup-init.XXXXXX.sh)"
  curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs -o "$RUSTUP_INIT" \
    || die "Rust 설치 파일을 받지 못했습니다 — 인터넷 연결(https://sh.rustup.rs)을 확인하세요"
  chmod 0644 "$RUSTUP_INIT"
  spin "Rust 설치 (rustup)" as_rpanel sh "$RUSTUP_INIT" -y --profile minimal --no-modify-path \
    || { rm -f "$RUSTUP_INIT"; die "Rust 설치에 실패했습니다 — 인터넷 연결을 확인하고 다시 실행하세요"; }
  rm -f "$RUSTUP_INIT"
fi
[[ -x $CARGO ]] || die "Rust(cargo)가 설치되지 않았습니다: $CARGO"
info "$(as_rpanel "$CARGO" --version)"

# 소스 저장소는 건드리지 않고 rpanel 소유 사본에서 빌드 (target/node_modules 보존 → 증분 빌드)
SRC=/var/lib/rpanel/.self-build
if [[ $BUILD -eq 1 ]]; then
  install -d -o rpanel -g rpanel -m 0755 "$SRC"
  rsync -a --delete --exclude .git --exclude target --exclude node_modules --exclude dist "$REPO/" "$SRC/"
  chown -R rpanel:rpanel "$SRC"
  info "처음 빌드는 5~10분, 다음부터는 바뀐 부분만 빌드합니다"
  spin "백엔드 빌드 (cargo build --release)" as_rpanel bash -c "cd '$SRC/backend' && '$CARGO' build --release --locked --quiet --bins" \
    || die "백엔드 빌드에 실패했습니다 (위 오류 참고)"
  spin "화면 패키지 설치 (npm ci)" as_rpanel bash -c "cd '$SRC/frontend' && npm ci --no-audit --no-fund --loglevel=error" \
    || die "화면 패키지 설치에 실패했습니다 (위 오류 참고)"
  spin "화면 빌드 (npm run build)" as_rpanel bash -c "cd '$SRC/frontend' && npm run build" \
    || die "화면(프런트) 빌드에 실패했습니다 (위 오류 참고)"
elif [[ -x "$REPO/backend/target/release/rpanel" && -f "$REPO/frontend/dist/index.html" ]]; then
  SRC="$REPO"
  [[ -f "$REPO/VERSION" ]] && info "미리 빌드한 묶음 사용: $(cut -d' ' -f1 "$REPO/VERSION") (서버에서 빌드하지 않음)"
fi
[[ -x "$SRC/backend/target/release/rpanel" ]] || die "백엔드 바이너리가 없습니다: $SRC/backend/target/release/rpanel"
[[ -x "$SRC/backend/target/release/rpanel-files" ]] || die "파일 관리 도구가 없습니다: $SRC/backend/target/release/rpanel-files"
[[ -f "$SRC/frontend/dist/index.html" ]] || die "프런트 빌드 결과가 없습니다: $SRC/frontend/dist"

# ───────────────────────── 6. 설치 ─────────────────────────
step "패널 설치"
install -m 0755 -o root -g root "$SRC/backend/target/release/rpanel" /usr/local/bin/rpanel
install -d -m 0755 /usr/share/rpanel/www
rsync -a --delete "$SRC/frontend/dist/" /usr/share/rpanel/www/
chmod -R a+rX /usr/share/rpanel/www
# 설치된 버전 기록 (rpanel-update 가 새 버전과 비교)
if [[ -f "$REPO/VERSION" && "$SRC" == "$REPO" ]]; then
  # 미리 빌드한 묶음: "v0.16.0 2026-11-05 ab12cd3" (rpanel-update 가 릴리스 태그와 비교)
  head -n1 "$REPO/VERSION" > /usr/share/rpanel/VERSION
elif git -C "$REPO" rev-parse --short HEAD >/dev/null 2>&1; then
  git -C "$REPO" log -1 --format='%h %cd' --date=format:'%Y-%m-%d' > /usr/share/rpanel/VERSION
else
  echo "local $(date +%Y-%m-%d)" > /usr/share/rpanel/VERSION
fi
install -d -m 0755 /usr/local/lib/rpanel
install -m 0755 -o root -g root "$REPO/deploy/rpanel-helper" /usr/local/lib/rpanel/rpanel-helper
install -m 0755 -o root -g root "$SRC/backend/target/release/rpanel-files" /usr/local/lib/rpanel/rpanel-files
# 관리 명령: sudo rpanel-update / sudo rpanel-uninstall
install -m 0755 -o root -g root "$REPO/update.sh" /usr/local/sbin/rpanel-update
install -m 0755 -o root -g root "$REPO/uninstall.sh" /usr/local/sbin/rpanel-uninstall
# 서버(root) 웹 터미널 켜기·끄기: sudo rpanel-terminal on|off (기본 꺼짐)
install -m 0755 -o root -g root "$REPO/deploy/rpanel-terminal" /usr/local/sbin/rpanel-terminal

cat > /etc/sudoers.d/rpanel.tmp <<'EOF'
# Rpanel: 패널은 이 helper 하나만 root로 실행할 수 있습니다 (인자·파일은 helper가 검증)
#         사이트 파일은 해당 사이트 유저 권한으로만 다룹니다 (rpanel-files)
Defaults:rpanel !requiretty, env_reset
rpanel ALL=(root) NOPASSWD: /usr/local/lib/rpanel/rpanel-helper
rpanel ALL=(%rpanel-sites) NOPASSWD: /usr/local/lib/rpanel/rpanel-files
EOF
chmod 0440 /etc/sudoers.d/rpanel.tmp
visudo -cf /etc/sudoers.d/rpanel.tmp >/dev/null || die "sudoers 문법 오류"
mv /etc/sudoers.d/rpanel.tmp /etc/sudoers.d/rpanel

# 환경 파일: 비밀값은 기존 값을 유지하고, 없으면 생성
JWT="$(envget JWT_SECRET)"; [[ ${#JWT} -ge 32 && "$JWT" != *"<"* ]] || JWT="$(openssl rand -hex 32)"
MODE="$(envget RPANEL_EXEC_MODE)"; [[ -n "$MODE" ]] || MODE="$EXEC_MODE"
[[ "$EXEC_MODE" == dry-run ]] && MODE=dry-run
# 패널은 항상 HTTPS(8443) 로 서비스 → 리프레시 쿠키 Secure
COOKIE=true
EXTRA=""
if [[ -f $ENVF ]]; then
  # 스크립트가 관리하지 않는 사용자 추가 설정은 보존
  EXTRA="$(grep -Ev '^(#|$|DATABASE_URL=|REDIS_URL=|MONGODB_URL=|RPANEL_MONGODB=|JWT_SECRET=|BIND_ADDR=|RPANEL_EXEC_MODE=|COOKIE_SECURE=|RPANEL_EDGE_MODE=|RPANEL_TRUSTED_PROXY=|RPANEL_IPV6=|RPANEL_ALLOW_FROM=|RPANEL_FIREWALL=|RPANEL_SSH_PASSWORD=|RPANEL_PANEL_DOMAIN=|RPANEL_EMAIL=|RPANEL_INSTALL_FROM=)' "$ENVF" || true)"
  cp -p "$ENVF" "$ENVF.bak"
fi
{
  echo "# /etc/rpanel/rpanel.env — install.sh 가 관리 (비밀값은 재실행해도 유지됩니다)"
  echo "DATABASE_URL=$DB_URL"
  echo "REDIS_URL=$REDIS_URL_V"
  echo "MONGODB_URL=$MONGO_URL_V"
  echo "JWT_SECRET=$JWT"
  echo "BIND_ADDR=127.0.0.1:8090"
  echo "RPANEL_EXEC_MODE=$MODE"
  echo "COOKIE_SECURE=$COOKIE"
  echo "RPANEL_EDGE_MODE=$([[ $EDGE == proxy ]] && echo proxy || echo direct)"
  echo "RPANEL_TRUSTED_PROXY=$PROXY_IP"
  echo "RPANEL_IPV6=$IPV6"
  echo "# 설치 옵션 (업데이트 때 그대로 다시 적용)"
  echo "RPANEL_ALLOW_FROM=$ALLOW_FROM"
  echo "RPANEL_FIREWALL=$FIREWALL"
  echo "RPANEL_SSH_PASSWORD=$SSH_PASSWORD"
  echo "RPANEL_PANEL_DOMAIN=$PANEL_DOMAIN"
  echo "RPANEL_EMAIL=$EMAIL"
  echo "RPANEL_MONGODB=$MONGO"
  echo "RPANEL_INSTALL_FROM=$INSTALL_FROM"
  if [[ -n "$EXTRA" ]]; then
    echo "$EXTRA"
  else
    echo "RUST_LOG=info"
    echo "RPANEL_APP_PORT_MIN=8100"
    echo "RPANEL_APP_PORT_MAX=8999"
    echo "RPANEL_MAX_CONCURRENT_BUILDS=2"
    echo "RPANEL_BACKUP_HOUR=3"
  fi
} > "$ENVF.new"
chown root:rpanel "$ENVF.new"; chmod 0640 "$ENVF.new"; mv "$ENVF.new" "$ENVF"

install -m 0644 "$REPO/deploy/systemd/rpanel.service" /etc/systemd/system/rpanel.service
systemctl daemon-reload
systemctl enable rpanel >/dev/null 2>&1

# ───────────────────────── Nginx ─────────────────────────
[[ -L /etc/nginx/sites-enabled/default ]] && rm -f /etc/nginx/sites-enabled/default && info "Nginx 기본 사이트 비활성화"

# 기본 서버(등록되지 않은 도메인·IP 직접 접속)는 응답 없이 끊고, 인증서용 ACME 경로만 엽니다
CERT_DIR=/etc/rpanel/panel-cert
install -d -m 0700 -o root -g root "$CERT_DIR"
if [[ ! -f "$CERT_DIR/selfsigned.pem" ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=rpanel" \
    -keyout "$CERT_DIR/selfsigned.key" -out "$CERT_DIR/selfsigned.pem" >/dev/null 2>&1
  chmod 0600 "$CERT_DIR/selfsigned.key"
  info "패널용 자체 서명 인증서 생성"
fi
if [[ "$EDGE" == proxy ]]; then
  PROTO_MAP='map $http_x_forwarded_proto $rpanel_proto { default $scheme; https https; http http; }'
else
  PROTO_MAP='map $scheme $rpanel_proto { default $scheme; }'
fi
cat > /etc/nginx/conf.d/rpanel.conf <<EOF
# managed by rpanel install.sh
server_names_hash_bucket_size 128;
$PROTO_MAP
map \$rpanel_proto \$rpanel_https { https on; default ""; }

server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    location ^~ /.well-known/acme-challenge/ {
        root /var/lib/rpanel/acme;
        default_type "text/plain";
        try_files \$uri =404;
    }
    location / { return 444; }
}

server {
    listen 443 ssl http2 default_server;
    listen [::]:443 ssl http2 default_server;
    server_name _;
    ssl_reject_handshake on;
}
EOF
[[ $IPV6 == true ]] || sed -i '/listen \[::\]/d' /etc/nginx/conf.d/rpanel.conf

PANEL_CERT="$CERT_DIR/selfsigned.pem"; PANEL_KEY="$CERT_DIR/selfsigned.key"
if [[ -f "/etc/letsencrypt/live/rpanel-panel/fullchain.pem" ]]; then
  PANEL_CERT=/etc/letsencrypt/live/rpanel-panel/fullchain.pem; PANEL_KEY=/etc/letsencrypt/live/rpanel-panel/privkey.pem
fi
# 앞단 프록시 뒤라면 패널도 실제 접속자 IP 를 복원 (로그인 기록 · 패널 접속 IP 제한이 이 IP 를 씀)
# 이미 있으면(보안 화면에서 바꾼 값) 그대로 둡니다
REALIP_CONF=/etc/nginx/rpanel-panel-realip.conf
if [[ -n "$PROXY_IP" && ! -f "$REALIP_CONF" ]]; then
  if grep -qsF "allow $PROXY_IP;" /etc/nginx/rpanel-panel-allow.conf; then
    warn "패널 접속 IP 에 앞단 프록시($PROXY_IP)가 들어 있어 실제 IP 복원을 건너뜁니다 — 보안 → 로그인 보안 → 접속자 IP 에서 켜세요"
  else
    printf '%s\n' "# managed by rpanel — 앞단 프록시가 보낸 실제 접속자 IP 복원 (보안 › 로그인 보안 에서 바꿉니다)" \
      "set_real_ip_from $PROXY_IP;" "real_ip_header X-Forwarded-For;" "real_ip_recursive on;" > "$REALIP_CONF"
    chmod 0644 "$REALIP_CONF"
    info "패널 접속자 IP: 앞단 프록시($PROXY_IP)가 보낸 실제 IP 를 씁니다"
  fi
fi
write_panel_conf() {
  sed -e "s|__CERT__|$PANEL_CERT|; s|__KEY__|$PANEL_KEY|; s|__PORT__|$PANEL_PORT|g" \
    "$REPO/deploy/nginx/rpanel-panel.conf" > /etc/nginx/sites-available/rpanel-panel.conf
  [[ $IPV6 == true ]] || sed -i '/listen \[::\]/d' /etc/nginx/sites-available/rpanel-panel.conf
  ln -sfn /etc/nginx/sites-available/rpanel-panel.conf /etc/nginx/sites-enabled/rpanel-panel.conf
}
write_panel_conf
nginx -t >/dev/null 2>&1 || { nginx -t; die "Nginx 설정 오류"; }
systemctl enable nginx >/dev/null 2>&1 || true
systemctl reload nginx 2>/dev/null || systemctl restart nginx

# Let's Encrypt 갱신 시 Nginx 재적용
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/rpanel-nginx-reload <<'EOF'
#!/bin/sh
# managed by rpanel — 인증서 갱신 후 Nginx 재적용
systemctl reload nginx
EOF
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/rpanel-nginx-reload
systemctl enable --now certbot.timer >/dev/null 2>&1 || true

# 패널 도메인 인증서 (standalone)
if [[ -n "$PANEL_DOMAIN" ]]; then
  if [[ "$EDGE" == standalone ]]; then
    if certbot certonly --webroot -w /var/lib/rpanel/acme --cert-name rpanel-panel -d "$PANEL_DOMAIN" \
         --non-interactive --agree-tos -m "$EMAIL" --keep-until-expiring >/dev/null 2>&1; then
      PANEL_CERT=/etc/letsencrypt/live/rpanel-panel/fullchain.pem; PANEL_KEY=/etc/letsencrypt/live/rpanel-panel/privkey.pem
      write_panel_conf
      nginx -t >/dev/null 2>&1 && systemctl reload nginx
      info "패널 인증서 발급: https://$PANEL_DOMAIN:$PANEL_PORT"
    else
      warn "패널 도메인 인증서 발급 실패 — DNS 가 이 서버를 가리키는지, 80 포트가 열려 있는지 확인하세요 (자체 서명 인증서로 계속)"
    fi
  else
    warn "proxy 모드에서는 --panel-domain 인증서를 발급하지 않습니다 (앞단 프록시에서 처리하세요)"
  fi
fi

# ───────────────────────── 사이트 유저 SSH/SFTP ─────────────────────────
# 잠근 계정은 접속 거부, SFTP 전용 계정은 셸 대신 SFTP 만
if [[ -d /etc/ssh/sshd_config.d ]]; then
  cat > /etc/ssh/sshd_config.d/49-rpanel-access.conf <<'EOF'
# managed by rpanel — 사이트 계정 잠금 · SFTP 전용
DenyGroups rpanel-locked
Match Group rpanel-sftp
    ForceCommand internal-sftp -u 0002
    AllowTcpForwarding no
    X11Forwarding no
Match all
EOF
  install -d -m 0755 /run/sshd
  if sshd -t 2>/dev/null; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
  else
    rm -f /etc/ssh/sshd_config.d/49-rpanel-access.conf; warn "sshd 설정 검사 실패 — 사이트 계정 잠금·SFTP 전용 설정을 건너뜁니다"
  fi
fi
if [[ $SSH_PASSWORD -eq 0 && -f /etc/ssh/sshd_config.d/50-rpanel-sites.conf ]]; then
  rm -f /etc/ssh/sshd_config.d/50-rpanel-sites.conf
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
  info "사이트 유저 SSH/SFTP 비밀번호 로그인 끔 (공개키만)"
fi
if [[ $SSH_PASSWORD -eq 1 && -d /etc/ssh/sshd_config.d ]]; then
  cat > /etc/ssh/sshd_config.d/50-rpanel-sites.conf <<'EOF'
# managed by rpanel — 사이트 유저(rpanel-sites 그룹)는 비밀번호로 SSH/SFTP 접속 가능
Match Group rpanel-sites
    PasswordAuthentication yes
    KbdInteractiveAuthentication yes
Match all
EOF
  install -d -m 0755 /run/sshd   # sshd -t 에 필요 (ssh 서비스가 아직 안 떴을 때)
  if sshd -t 2>/dev/null; then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
    info "사이트 유저 SSH/SFTP 비밀번호 로그인 허용"
  else
    rm -f /etc/ssh/sshd_config.d/50-rpanel-sites.conf; warn "sshd 설정 검사 실패 — 사이트 유저 비밀번호 로그인 설정을 건너뜁니다"
  fi
fi

# ───────────────────────── 7. 시작 ─────────────────────────
step "패널 시작"
systemctl restart rpanel
ok=0
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8090/api/health 2>/dev/null | grep -q '"status":"ok"'; then ok=1; break; fi
  sleep 1
done
(( ok )) || die "패널이 시작되지 않았습니다: journalctl -u rpanel -n 50 --no-pager"
info "패널 동작 확인 (db·redis ok)"

# ───────────────────────── 8. 방화벽 ─────────────────────────
step "방화벽 (ufw)"
if [[ $FIREWALL -eq 1 ]]; then
  # 지금 SSH 로 접속해 있는 주소는 잠기지 않도록 허용 (sudo·파이프 실행에서도 동작하도록 소켓에서 직접 읽음)
  SSH_FROM="$(ss -Htn state established '( sport = :22 )' 2>/dev/null | awk '{print $4}' | sed -E 's/:[0-9]+$//; s/^\[//; s/\]$//; s/^::ffff://' | sort -u | tr '\n' ' ')"
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  if [[ -n "$ALLOW_FROM" ]]; then
    for net in ${ALLOW_FROM//,/ }; do
      ufw allow from "$net" to any port 22 proto tcp >/dev/null
      ufw allow from "$net" to any port "$PANEL_PORT" proto tcp >/dev/null
    done
    for ip in $SSH_FROM; do
      ufw allow from "$ip" to any port 22 proto tcp >/dev/null && info "현재 SSH 접속 주소 $ip 허용"
    done
    ADMIN_DESC="${ALLOW_FROM//,/, }"
  else
    ufw allow 22/tcp >/dev/null
    ufw allow "$PANEL_PORT/tcp" >/dev/null
    ADMIN_DESC="어디서나"
  fi
  if [[ "$EDGE" == proxy ]]; then
    ufw allow from "$PROXY_IP" to any port 80 proto tcp >/dev/null
    WEB_DESC="80 ← $PROXY_IP (앞단 프록시)"
  else
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    WEB_DESC="80·443 ← 어디서나"
  fi
  ufw --force enable >/dev/null
  info "22·$PANEL_PORT ← $ADMIN_DESC  |  $WEB_DESC"
else
  info "건너뜀 (--no-firewall)"
fi

if [[ -n "$PANEL_DOMAIN" && "$PANEL_CERT" == /etc/letsencrypt/* ]]; then
  URL="https://$PANEL_DOMAIN:$PANEL_PORT"
else
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  URL="https://${IP:-<서버IP>}:$PANEL_PORT   (자체 서명 인증서 — 브라우저 경고에서 '계속' 선택)"
fi
cat <<EOF

$(printf '\033[1;32m')✔ Rpanel ${RPANEL_DONE_WORD:-설치} 완료$(printf '\033[0m')

  접속      $URL
$([[ -z "${RPANEL_DONE_WORD:-}" ]] && echo "            → 첫 화면에서 관리자 계정을 만드세요")
  모드      $EDGE$([[ $EDGE == proxy ]] && echo " — SSL 은 앞단 프록시($PROXY_IP)에서, 도메인은 프록시에서 이 서버 :80 으로 연결")
  실행 모드  $MODE$( [[ $MODE == dry-run ]] && echo "  — 실제 배포하려면 $ENVF 에서 RPANEL_EXEC_MODE=real 후 systemctl restart rpanel")
  설정·비밀  $ENVF
  서버 터미널 sudo rpanel-terminal on   (패널에서 root 터미널 쓰기, 기본 꺼짐)
  업데이트   sudo rpanel-update
  삭제      sudo rpanel-uninstall
  로그      journalctl -u rpanel -f
$([[ -z "${RPANEL_DONE_WORD:-}" ]] && printf '\n  %s\n  %s\n' "! 클라우드 서버(AWS·오라클·네이버클라우드 등)라면 업체 관리 화면의 방화벽(보안 그룹)에서" "  포트 22 · 80 · 443 · $PANEL_PORT 를 열어야 접속됩니다.")
EOF
