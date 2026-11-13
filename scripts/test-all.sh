#!/usr/bin/env bash
# 전체 테스트 한 번에 — CI(.github/workflows/ci.yml)와 같은 순서
#
#   RPANEL_TEST_DATABASE_URL=mysql://rpanel:pw@127.0.0.1:3306/rpanel_test \
#   RPANEL_TEST_REDIS_URL=redis://:pw@127.0.0.1:6379/15 \
#   scripts/test-all.sh            # 전부
#   scripts/test-all.sh backend    # 백엔드만 · frontend 만 · e2e 만
#
# DB 주소가 없으면 DB 통합 테스트(api · server_protect)는 건너뜁니다 (나머지는 그대로).
# ⚠ 테스트 DB 와 Redis DB 의 데이터를 모두 지웁니다 — 운영 DB 를 넣지 마세요.
# e2e 에 쓸 브라우저를 직접 지정하려면 CHROME_PATH=/usr/bin/google-chrome
set -euo pipefail
cd "$(dirname "$0")/.."
only="${1:-all}"
step() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

if [[ "$only" == all || "$only" == backend ]]; then
  if [[ -z "${RPANEL_TEST_DATABASE_URL:-}" || -z "${RPANEL_TEST_REDIS_URL:-}" ]]; then
    echo "※ RPANEL_TEST_DATABASE_URL / RPANEL_TEST_REDIS_URL 이 없어 DB 통합 테스트는 건너뜁니다"
  fi
  ( cd backend
    step "백엔드 · 형식 (cargo fmt --check)";  cargo fmt --check
    step "백엔드 · 정적 검사 (cargo clippy)";  cargo clippy --all-targets -- -D warnings
    step "백엔드 · 단위 · helper 계약 · DB 통합 시나리오 (cargo test)"; cargo test
  )
fi

if [[ "$only" == all || "$only" == frontend ]]; then
  ( cd frontend
    [[ -d node_modules ]] || { step "프런트 · 의존성 (npm ci)"; npm ci; }
    step "프런트 · 단위 · 번역 검사 (npm test)"; npm test
    step "프런트 · 빌드 (npm run build)";       npm run build
  )
fi

if [[ "$only" == all || "$only" == e2e ]]; then
  ( cd frontend
    [[ -d node_modules ]] || npm ci
    step "화면 시나리오 (Playwright e2e)"; npm run e2e
  )
fi

printf '\n\033[1;32m✔ 모두 통과\033[0m\n'
