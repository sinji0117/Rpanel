[← Rpanel 처음 화면](../README.md)

# Rpanel 사용 설명서

설치는 [처음 화면의 설치하기](../README.md#설치하기-3단계)를 보세요. 설치한 다음부터는 아래 문서를 순서대로 보면 됩니다.

## 시작하기

| 문서 | 내용 |
|---|---|
| [첫 사이트 만들기 (Rust)](first-site.md) | 도메인 연결 → 사이트 추가 → 실행 파일 올리기 → https |
| [Python 프로그램 올리기](python.md) | Flask · FastAPI · Django, `requirements.txt`, Python 버전 |
| [Node.js · Java 프로그램 올리기](node-java.md) | Express · Next.js · Spring Boot, `package.json`, jar, Node.js · Java 버전 |
| [Git으로 자동 배포하기](git-deploy.md) | GitHub · GitLab 에서 서버가 직접 빌드 · 웹훅 자동 배포 · 프런트·백엔드·관리자 한 화면 |
| [Docker 이미지 실행하기](docker.md) | Docker Hub · GHCR 이미지를 컨테이너로 실행 · 비공개 이미지 · 데이터 폴더 · 자동 배포 |
| [메일 서버 올리기](mail-server.md) | 25·465·587·993 같은 낮은 포트를 쓰는 앱 · pickmail 설치 예 |
| [Rpanel 을 Docker 로 실행하기](docker-image.md) | 패널 전체를 컨테이너 하나로 실행 · 업데이트 · 주의할 점 |

## 관리하기

| 문서 | 내용 |
|---|---|
| [사이트 계정 (SSH · SFTP)](site-accounts.md) | 접속 계정 추가 · 수정 · 잠금 · 비밀번호 · 삭제 |
| [데이터베이스 쓰기](database.md) | MariaDB · MongoDB · Redis 만들기, 계정 관리, DB 웹 관리(`/db`) |
| [백업과 복원](backup.md) | 지금 백업, 백업 예약, 복원 |
| [언어 버전 (런타임)](runtimes.md) | Rust · Python · Node.js · Java 버전 설치 · 기본 버전 · 앱별 버전 |
| [웹 터미널](terminal.md) | 브라우저에서 사이트 계정 · 서버(root) 셸, 켜고 끄기, 기록 |
| [보안](security.md) | 보안 점검, 방화벽(ufw), 로그인 세션 · 시도 제한, 2단계 인증(OTP) · 필수 정책, 보기 전용 계정 |
| [모니터링과 로그](monitoring-logs.md) | 대시보드 그래프, 가동 시간, 로그 메뉴 |
| [알림](notifications.md) | 종 아이콘, 알림 받을 일, Discord · Slack · Telegram · 웹훅 |
| [업데이트와 삭제](update-uninstall.md) | 패널 버전 확인, 업데이트, 삭제 |

## 도움말

| 문서 | 내용 |
|---|---|
| [자주 묻는 질문](faq.md) | 프록시 모드, PHP, 비밀번호 분실, 패널 도메인 … |
| [문제가 생겼을 때](troubleshooting.md) | 접속 안 됨, 502, https 발급 실패 … |
| [기술 문서](ADVANCED.md) | 설치 옵션, 구조, 보안 설계, 개발 · 테스트, API |
| [테스트](testing.md) | 테스트 단계 · 통합 시나리오 목록 · 로컬에서 전체 돌리기 |
