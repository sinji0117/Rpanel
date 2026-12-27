[← 사용 설명서 목차](README.md) · [Rpanel 처음 화면](../README.md)

# Rpanel 을 Docker 로 실행하기

Rpanel 전체(패널 · Nginx · MariaDB · Redis)를 컨테이너 하나로 실행합니다. 사이트와 DB 도 모두 이 컨테이너 안에 만들어지고, 호스트에는 아무것도 설치하지 않습니다.

> 서버를 Rpanel 전용으로 쓴다면 [일반 설치](../README.md#설치하기-3단계)를 권장합니다. 이미 다른 용도로 쓰는 서버에 함께 두거나, 먼저 써 보고 싶을 때 이 방법이 편합니다.
> 앱을 Docker 이미지로 실행하는 기능은 [Docker 이미지 실행하기](docker.md)를 보세요.

## 준비

- 리눅스 서버(x86_64 또는 ARM64), Docker 와 compose 플러그인
- 메모리 2GB 이상, 디스크 10GB 이상
- 비어 있는 포트 80 · 443 · 8443 · 2222. 이미 쓰는 포트는 `compose.yml` 의 **왼쪽** 숫자를 바꿉니다.

## 실행

```bash
mkdir rpanel && cd rpanel
curl -fsSLO https://raw.githubusercontent.com/beripick/Rpanel/main/deploy/docker/compose.yml
docker compose up -d
docker compose logs -f
```

`✔ Rpanel 설치 완료` 가 나오면 `https://서버IP:8443` 을 열고 관리자 계정을 만듭니다. 처음 한 번은 비밀번호와 인증서를 만드느라 조금 걸립니다. 임시 인증서라 브라우저 경고가 나오는 것이 정상입니다.

**관리자 계정은 켜자마자 만드세요.** 만들기 전에는 주소를 아는 누구나 첫 관리자가 될 수 있습니다.

## 설정

`compose.yml` 의 `environment` 에 넣습니다. **처음 켤 때만** 적용되고, 그 뒤에는 패널에서 바꿉니다.

| 변수 | 뜻 |
|---|---|
| `TZ` | 시간대 (기본 `Asia/Seoul`) |
| `RPANEL_MONGODB=1` | MongoDB 도 설치 |
| `RPANEL_PANEL_DOMAIN` · `RPANEL_EMAIL` | 패널 도메인과 https 인증서 |
| `RPANEL_ALLOW_FROM` | 방화벽을 켰을 때 패널 · SSH 를 허용할 대역. 컨테이너는 방화벽을 끄고 시작합니다 |
| `RPANEL_MODE=proxy` · `RPANEL_TRUSTED_PROXY` | 앞단 프록시 뒤에 둘 때 |

사이트 계정으로 SSH · SFTP 접속할 때 포트는 **2222** 입니다.

## 업데이트

패널의 업데이트 버튼이나 아래 명령을 씁니다.

```bash
docker exec -it rpanel rpanel-update
```

**`docker compose pull` 로는 업데이트되지 않습니다.** 서버 전체가 볼륨에 있어서, 새 이미지를 받아도 볼륨에 있는 기존 프로그램으로 실행됩니다. 대신 컨테이너를 지우고 다시 만들어도 사이트 · DB · 설정이 그대로 남습니다.

## 백업 · 삭제

- 패널의 **백업** 을 그대로 씁니다. 백업 파일도 볼륨에 있으므로 중요한 것은 내려받아 다른 곳에 보관하세요.
- `docker compose down` 은 컨테이너만 지웁니다. **`docker compose down -v` 는 사이트와 DB 까지 모두 지우며 되돌릴 수 없습니다.**

## 알아둘 점

- **권한**: 컨테이너 안에서 systemd 로 서비스를 나눠 실행하려고 `SYS_ADMIN` · `NET_ADMIN` · `SYS_PTRACE` 권한을 주고 AppArmor · seccomp 제한을 끕니다. 컨테이너의 root 는 호스트의 root 에 가까운 힘이 있으므로, 패널 관리자와 서버(root) 터미널은 믿을 수 있는 사람만 쓰게 하세요. 사이트 계정과 앱은 일반 사용자로 실행됩니다.
- **안 되는 것**: 이 컨테이너 안의 패널에서 앱 종류 **Docker** 를 실행하기, 스왑 만들기, 저장 위치를 호스트의 다른 디스크로 옮기기(호스트 폴더를 컨테이너에 먼저 연결해야 합니다).
- **방화벽**: Docker 가 연 포트는 호스트의 ufw 를 거치지 않습니다. 접속을 제한하려면 클라우드 방화벽을 쓰거나 `127.0.0.1:8443:8443` 처럼 묶으세요.
- **메모리**: MariaDB 는 호스트 전체 메모리의 35% 를 기준으로 설정됩니다. 다른 프로그램과 함께 쓰는 서버라면 `/etc/mysql/mariadb.conf.d/99-tuning.cnf` 의 `innodb_buffer_pool_size` 를 줄이세요.
- Windows · macOS 의 Docker Desktop 에서는 시험하지 않았습니다.

---

[← 사용 설명서 목차](README.md)
