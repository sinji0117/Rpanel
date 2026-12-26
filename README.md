# Rpanel

[![license](https://img.shields.io/github/license/sinji0117/Rpanel?label=license&color=blue)](LICENSE)
[![language](https://img.shields.io/badge/language-Rust-dea584?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![apps](https://img.shields.io/badge/apps-Rust%20%C2%B7%20Python%20%C2%B7%20Node.js%20%C2%B7%20Java-3776ab)](#이런-걸-할-수-있어요)
[![frontend](https://img.shields.io/badge/frontend-React%2019-61dafb?logo=react&logoColor=black)](frontend)
[![os](https://img.shields.io/badge/OS-Ubuntu%2024.04-e95420?logo=ubuntu&logoColor=white)](#준비물)
[![CI](https://github.com/sinji0117/Rpanel/actions/workflows/ci.yml/badge.svg)](https://github.com/sinji0117/Rpanel/actions/workflows/ci.yml)
[![version](https://img.shields.io/badge/dynamic/toml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fsinji0117%2FRpanel%2Fmain%2Fbackend%2FCargo.toml&query=%24.package.version&label=version&color=brightgreen&prefix=v)](backend/Cargo.toml)
[![stars](https://img.shields.io/github/stars/sinji0117/Rpanel?label=stars&color=yellow)](https://github.com/sinji0117/Rpanel/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-%ED%9B%84%EC%9B%90%ED%95%98%EA%B8%B0-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/bandiuri)

**Rust·Python·Node.js·Java로 만든 웹 서비스를 내 서버에 올리고 관리하는 무료 관리 화면(웹 패널)입니다.**

리눅스 명령어를 잘 몰라도 브라우저에서 클릭으로 사이트를 만들고, 프로그램을 올리고, https 자물쇠를 붙이고, 백업할 수 있습니다.
누구나 무료로 쓰고 고칠 수 있는 오픈소스(MIT 라이선스)입니다.

<p align="center">
  <a href="https://buymeacoffee.com/bandiuri" target="_blank" rel="noopener noreferrer"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee — 후원하기" width="320"></a>
</p>
<p align="center"><b>Rpanel이 도움이 되셨다면 커피 한 잔으로 응원해 주세요 ☕</b></p>

---

## 이런 걸 할 수 있어요

- **사이트 만들기**: 주소(도메인)만 넣으면 사이트가 생깁니다.
  - **Rust 프로그램**: 내 컴퓨터에서 빌드한 실행 파일을 올리면 서비스로 실행됩니다.
  - **Python 프로그램**: Flask·FastAPI·Django 등. 파일과 `requirements.txt`를 올리면 가상환경을 만들고 패키지를 설치해서 실행합니다.
  - **Node.js 프로그램**: Express·Next.js 등. 파일과 `package.json`을 올리면 npm 패키지를 설치해서 실행합니다.
  - **Java 프로그램**: Spring Boot 등. 빌드한 실행용 jar 를 올리면 실행합니다.
  - **HTML 사이트**: HTML·CSS·JS 파일을 올리면 바로 보입니다. React·Vue 등을 빌드한 결과물도 됩니다.
  - **연결(리버스 프록시)**: 다른 서버나 포트로 넘겨줍니다.
- **Git 자동 배포**: GitHub·GitLab에 코드를 올리면 서버가 알아서 빌드(`cargo build`, Python은 패키지 설치, Node.js는 `npm`, Java는 Maven·Gradle)하고 새 버전으로 바꿉니다. 실패하면 이전 버전으로 되돌아갑니다.
  - **프로젝트 화면**: 프런트 · 백엔드(API) · 관리자 화면을 한 화면에서 보고, 프런트의 `/api/`를 백엔드에 연결하고, 한 번에 배포합니다. 관리자 화면은 `admin.example.com`처럼 다른 도메인으로 붙입니다.
- **Docker 이미지 실행**: Docker Hub·GHCR 등에 있는 이미지 이름만 넣으면 받아서 실행하고 도메인에 연결합니다. 비공개 이미지 로그인, 데이터 폴더 보존, 메모리 제한, 되돌리기, 백업을 지원합니다.
- **파일 올리기**: 브라우저에서 끌어다 놓거나, FileZilla 같은 프로그램으로 올립니다.
- **사이트 계정 (SSH · SFTP)**: 사이트마다 접속 계정을 여러 개 만들고, 수정·잠금·비밀번호 변경·삭제를 할 수 있습니다. 외주 개발자·디자이너에게 계정을 따로 줄 때 좋습니다.
- **웹 터미널**: SSH 프로그램 없이 브라우저에서 바로 명령을 실행합니다. 사이트 터미널은 그 사이트 계정으로, 서버(root) 터미널은 서버에서 `sudo rpanel-terminal on` 으로 켰을 때만 2단계 인증 코드로 엽니다.
- **https 자물쇠**: 무료 인증서(Let's Encrypt)를 클릭 한 번으로 받고, 자동으로 갱신합니다.
- **데이터베이스**: MariaDB · MongoDB · Redis를 클릭 한 번으로 만들고, 접속 주소를 프로그램에 자동으로 알려 줍니다.
  - **DB 버전** (시스템 → 런타임): MariaDB(10.11 · 11.4 · 11.8) · MongoDB · Redis 버전을 올리거나 내립니다 (바꾸기 전 자동 전체 백업, 만든 DB 가 있으면 잠김).
  - **DB 웹 관리** (MariaDB · MongoDB · Redis): 브라우저에서 테이블 데이터를 보고 추가·수정·삭제하거나 SQL을 실행합니다. 개발자는 패널 계정 없이 `/db` 주소에서 DB 계정으로만 로그인할 수 있습니다.
  - **DB 계정 관리**: 데이터베이스마다 계정을 더 만들거나 지울 수 있습니다 (예: 통계용 읽기 전용 계정).
  - **Redis 계정 관리**: 프로그램마다 따로 쓸 Redis 계정을 만들고, 쓸 수 있는 키와 읽기 전용 여부를 정합니다.
- **백업과 복원**: 백업 예약을 원하는 만큼 추가·수정·삭제합니다 (매시간·매일·매주, 앱·DB·전체). 문제가 생기면 그때로 되돌립니다.
- **저장 위치** (설정): 백업과 프로젝트 파일을 다른 디스크·폴더(예: `/data`)로 옮깁니다. 데이터를 옮긴 뒤 원래 경로에 연결하므로 앱 설정은 그대로입니다.
- **예약 작업(크론)**: 정해진 시간마다 명령을 실행합니다.
- **모니터링**: CPU·메모리·디스크·Load average 그래프(최근 30분 ~ 7일), 코어별 사용률, 90% 임계값 경보, 가동 시간, 서버 정보를 대시보드에서 봅니다. 실시간 갱신을 잠시 멈출 수 있습니다.
- **시스템 이벤트 · 스냅샷**: 패널·nginx·MariaDB·Redis·cron 기록과 서버 오류를 대시보드에서 바로 보고 걸러 냅니다. 지금 상태(자원·상위 프로세스·최근 오류)를 스냅샷 텍스트로 복사·저장하고, 자원 현황·로그를 JSON/CSV 로 내려받습니다.
- **로그**: 활동 기록, 배포, 서비스, 사이트 접속, 크론, 서버(패널·Nginx·SSH·DB) 로그를 **로그** 메뉴에서 종류별로 봅니다. MongoDB가 설치되어 있으면 패널 로그(활동·배포·알림·모니터링)는 MongoDB에 저장합니다.
- **패널 도메인 · 접속 IP**: 패널을 `https://panel.example.com`처럼 도메인으로 열고 (인증서 자동 발급), 정해 둔 IP 에서만 열리게 할 수 있습니다.
- **알림**: 배포·백업 실패, 사이트 응답 없음, 디스크·메모리 부족, 보안 변경·로그인 차단·인증서 만료 임박, 새 버전 등을 종 아이콘으로 알려 주고, Discord·Slack·Telegram·웹훅으로도 보냅니다. 알림 목록은 배포·백업·사이트·서버·보안·시스템으로 나눠 봅니다.
- **관리자 여러 명 · 보기 전용 계정**: 패널에 로그인할 계정을 추가·수정·삭제합니다. 보기 전용 계정은 둘러보기만 하고 비밀값(환경변수·DB 접속 정보·파일)은 볼 수 없습니다.
- **보안**: 보안 점검(방화벽·SSH·자동 업데이트·인증서 등), 방화벽(ufw) 포트 열기·IP 차단, 클릭 한 번으로 설치하는 fail2ban · 자동 보안 업데이트 · 바이러스 검사(ClamAV, 격리·예약 검사), 로그인 시도 제한 해제, 내 로그인 세션(다른 기기 로그아웃), 앞단 프록시 뒤 실제 접속자 IP · 앞단 프록시 HTTPS 인증서 확인, SSH 포트 바꾸기 · SSH 키 로그인, 2단계 인증(OTP)과 '모든 관리자 필수' 정책.
- **배포 중지**: 진행 중이거나 대기 중인 배포를 앱 화면·헤더에서 바로 멈춥니다. 헤더에서 모든 앱의 진행 중 배포를 한눈에 봅니다.
- **언어 버전 고르기**: Rust 툴체인 · Python · Node.js · Java(JDK) 버전을 여러 개 설치해 두고, 기본 버전과 앱별 버전을 고릅니다.
- **버전 확인**: 지금 패널 버전과 GitHub 의 최신 버전을 대시보드에서 보여 주고, 새 버전이 나오면 알려 줍니다.
- **낮·밤 화면, 22개 언어**: 화면 테마(낮·밤·자동)와 언어(한국어·English·Deutsch·Español·Français·日本語·中文 등 22개)를 고를 수 있습니다.

사이트마다 별도의 리눅스 계정으로 나뉘어 있어서, 한 사이트에 문제가 생겨도 다른 사이트는 안전합니다.

> **Rust · Python · Node.js · Java 프로그램을 위한 패널입니다.** 다른 언어로 만든 프로그램은 Docker 이미지로 실행할 수 있습니다. PHP(WordPress 등)를 직접 실행하는 기능은 없습니다.
> (React·Vue 같은 화면은 빌드한 HTML 파일로 올리거나, Git 에서 빌드하게 하면 됩니다.)

---

## 준비물

| 항목 | 내용 |
|---|---|
| 서버 | **Ubuntu Server 24.04**를 새로 설치한 컴퓨터. 클라우드 서버(VPS)나 집의 남는 PC·가상머신 모두 됩니다. |
| 사양 | 메모리 **2GB 이상** 권장 (1GB 서버도 됩니다 — 스왑을 자동으로 만들고 MongoDB 는 빼고 설치), 디스크 20GB 이상. CPU 는 일반(x86_64) · ARM(aarch64) 모두 됩니다. |
| 인터넷 | 설치하는 동안 인터넷 연결이 필요합니다. |
| 도메인 (선택) | `example.com` 같은 주소. 없어도 설치와 둘러보기는 됩니다. |

> 다른 웹 호스팅 관리 패널이 이미 깔린 서버에는 설치하지 마세요. 아무것도 없는 깨끗한 서버를 권장합니다.

---

## 설치하기 (3단계)

### 1. 서버에 접속합니다

- **Windows**: `PowerShell`을 엽니다.
- **Mac**: `터미널`을 엽니다.

그리고 아래처럼 입력합니다. `사용자`와 `서버IP`는 내 서버 정보로 바꾸세요.

```bash
ssh 사용자@서버IP
```

### 2. 아래 한 줄을 복사해서 붙여 넣습니다

```bash
curl -fsSL https://raw.githubusercontent.com/sinji0117/Rpanel/main/install.sh | sudo bash
```

- 비밀번호를 물으면 서버 계정 비밀번호를 입력합니다. 입력하는 동안 화면에 아무것도 안 보이는 것이 정상입니다.
- 먼저 **서버 확인**(운영체제·메모리·디스크·포트)을 하고, **설치 마법사**가 몇 가지만 묻습니다. 잘 모르면 **그냥 Enter** 를 누르세요.
  1. 패널을 도메인으로 열까요? (없으면 Enter → `https://서버IP:8443`)
  2. MongoDB 도 설치할까요? (메모리가 적으면 기본값이 '아니오')
  3. 고급 설정을 바꿀까요? (앞단 프록시 · 접속 IP 제한 · 방화벽 — 처음이면 Enter)
- **올인원 설치**: 웹 서버(Nginx), 데이터베이스(MariaDB·MongoDB·Redis), Rust·Python·Node.js, 무료 인증서(Let's Encrypt), 방화벽까지 한 번에 설치·설정합니다. 패널은 **미리 빌드해 둔 묶음**을 받기 때문에 서버에서 컴파일하지 않고 **5~10분** 이면 끝납니다.
- 끝나면 `✔ Rpanel 설치 완료`와 접속 주소가 나옵니다.

> 묻지 않고 기본값으로 바로 설치하려면 끝에 `-s -- --yes` 를 붙입니다: `curl -fsSL …/install.sh | sudo bash -s -- --yes`
> 옵션 목록은 `-s -- --help`. 직접 받아서 설치하려면 [릴리스](https://github.com/sinji0117/Rpanel/releases/latest)에서 `rpanel-linux-x86_64.tar.gz`(ARM 서버는 `aarch64`)를 받아 `tar -xzf rpanel-linux-*.tar.gz && cd rpanel && sudo ./install.sh`.
> **Docker 로 실행**: 서버에 직접 설치하지 않고 컨테이너 하나로 쓰려면 [Rpanel 을 Docker 로 실행하기](docs/docker-image.md)를 보세요.

### 3. 브라우저로 접속합니다

```
https://서버IP:8443
```

1. **"안전하지 않음" 경고가 나와도 정상입니다.** 처음에는 임시 인증서를 쓰기 때문입니다.
   - Chrome: `고급` → `계속 진행`을 누릅니다.
   - Safari: `세부사항 보기` → `이 웹 사이트 방문`을 누릅니다.
2. 첫 화면에서 **관리자 계정(이메일·비밀번호)을 만듭니다.**
3. 끝입니다. 이제 패널을 쓸 수 있습니다.

> **클라우드 서버(AWS, 오라클, 네이버클라우드 등)를 쓰는 경우**
> 업체 관리 화면의 "방화벽"이나 "보안 그룹"에서 포트 **22, 80, 443, 8443**을 열어 주세요. 이것을 안 하면 접속이 안 됩니다.

---

## 사용 설명서

설치가 끝났다면 **[사용 설명서](docs/README.md)**를 보세요.

| 처음이라면 | 관리 | 도움말 |
|---|---|---|
| [첫 사이트 만들기 (Rust)](docs/first-site.md) | [사이트 계정 (SSH · SFTP)](docs/site-accounts.md) | [자주 묻는 질문](docs/faq.md) |
| [Python 프로그램 올리기](docs/python.md) · [Node.js · Java](docs/node-java.md) | [데이터베이스 쓰기](docs/database.md) | [문제가 생겼을 때](docs/troubleshooting.md) |
| [Git으로 자동 배포하기](docs/git-deploy.md) · [Docker 이미지](docs/docker.md) | [백업과 복원](docs/backup.md) | [기술 문서](docs/ADVANCED.md) |
| | [언어 버전 (런타임)](docs/runtimes.md) | |
| | [모니터링과 로그](docs/monitoring-logs.md) | |
| | [알림](docs/notifications.md) | |
| | [업데이트와 삭제](docs/update-uninstall.md) | |

---

버전별로 바뀐 점은 [변경 내역](CHANGELOG.md)을 보세요.

## 라이선스

MIT ([LICENSE](LICENSE)). 개인·회사 모두 무료로 쓰고 고치고 배포할 수 있습니다.

---

## 후원하기

Rpanel이 도움이 되셨다면 커피 한 잔으로 응원해 주세요. 후원은 기능 개선과 유지보수에 큰 힘이 됩니다. ☕

<p align="center">
  <a href="https://buymeacoffee.com/bandiuri" target="_blank" rel="noopener noreferrer"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee — 후원하기" width="320"></a>
</p>

<p align="center"><a href="https://buymeacoffee.com/bandiuri" target="_blank" rel="noopener noreferrer">buymeacoffee.com/bandiuri</a></p>

- 후원이 어렵다면 GitHub에서 ⭐ **Star**를 눌러 주는 것도 큰 응원이 됩니다.
- 버그나 아이디어는 [이슈](https://github.com/sinji0117/Rpanel/issues)로 남겨 주세요.

---

## 문의

설치·사용 문의, 협업 제안은 [beripick.com](https://beripick.com)으로 연락해 주세요.
