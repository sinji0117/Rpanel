#!/bin/bash
# 이미지 시험: 실제로 켜서 관리자 · 사이트 · DB 를 만들고, 재시작 · 컨테이너 재생성 뒤에도 남는지 확인
#   deploy/docker/smoke-test.sh [추가 compose 파일]     ⚠ "rpanel-smoke" 프로젝트의 볼륨을 지우고 시작합니다
set -euo pipefail
cd "$(dirname "$0")"
# 호스트의 80 · 443 을 이미 쓰는 컴퓨터(GitHub 러너에서도 가끔 있음)에서도 되게 시험용 포트로 엽니다
PORTS="$(mktemp --suffix=.yml)"
cat > "$PORTS" <<'EOF'
services:
  rpanel:
    ports: !override ["127.0.0.1:18080:80", "127.0.0.1:18443:443", "127.0.0.1:18444:8443", "127.0.0.1:12222:22"]
EOF
DC=(docker compose -p rpanel-smoke -f compose.yml -f "$PORTS"); [[ -z "${1:-}" ]] || DC+=(-f "$1")
fail() {
  echo "✘ $*" >&2
  docker exec rpanel bash -c 'systemctl --failed --no-pager; journalctl -n 80 --no-pager' >&2 || docker logs --tail 80 rpanel >&2 || true
  exit 1
}
host() { # host <컨테이너 포트> → 호스트에서 접속할 주소 (network_mode: host 면 같은 포트)
  local a; a="$(docker port rpanel "$1/tcp" 2>/dev/null | head -n1)" || true
  echo "${a:-127.0.0.1:$1}"
}
wait_panel() {
  P="https://$(host 8443)"
  for _ in $(seq 90); do
    curl -fsSk "$P/api/health" 2>/dev/null | grep '"status":"ok"' >/dev/null && docker exec rpanel test -f /etc/rpanel/.docker-installed && return
    sleep 2
  done
  fail "패널이 켜지지 않음"
}
api() { # api <메서드> <경로> [본문]
  curl -sSk --fail-with-body -X "$1" "$P/api$2" -H "Authorization: Bearer ${TOKEN:-}" -H 'Content-Type: application/json' ${3:+-d "$3"}
}
wait_site() { # wait_site <도메인>
  for _ in $(seq 60); do
    curl -fsS -H "Host: $1" "http://$(host 80)/" >/dev/null 2>&1 && return
    sleep 2
  done
  fail "$1 이 응답하지 않음"
}
step() { echo "▶ $*"; }

"${DC[@]}" down -v >/dev/null 2>&1 || true
trap '"${DC[@]}" down -v >/dev/null 2>&1 || true; rm -f "$PORTS"' EXIT
step "처음 켜기"; "${DC[@]}" up -d; wait_panel
bad="$(docker exec rpanel systemctl --failed --no-legend --plain --no-pager)"; [[ -z "$bad" ]] || fail "실패한 서비스: $bad"

step "관리자 · 사이트 · DB"
TOKEN="$(api POST /auth/setup '{"email":"smoke@example.com","password":"smoke-test-pass-1"}' | jq -r .access_token)"
api POST /sites '{"type":"html","domains":"html.example.com"}' >/dev/null || fail "HTML 사이트"
id="$(api POST /sites '{"type":"node","domains":"node.example.com"}' | jq -r .app.id)" || fail "Node.js 사이트"
api POST "/apps/$id/databases" '{}' >/dev/null || fail "DB 만들기"
wait_site html.example.com; wait_site node.example.com
docker exec rpanel mariadb -N -e 'SHOW DATABASES' | grep node >/dev/null || fail "DB 가 없음"

step "재시작"; docker restart -t 60 rpanel >/dev/null; wait_panel; wait_site html.example.com; wait_site node.example.com
step "컨테이너 다시 만들기 (볼륨 유지)"; "${DC[@]}" up -d --force-recreate; wait_panel; wait_site html.example.com; wait_site node.example.com
[[ "$(curl -sSk "$P/api/auth/status" | jq -r .needs_setup)" == false ]] || fail "관리자 계정이 사라짐"
docker exec rpanel mariadb -N -e 'SHOW DATABASES' | grep node >/dev/null || fail "DB 가 사라짐"
echo "✔ 통과"
