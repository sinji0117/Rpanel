# syntax=docker/dockerfile:1
# Rpanel 전체(패널 · Nginx · MariaDB · Redis · 사이트)를 담은 이미지 — 사용법: docs/docker-image.md
#
#   컨테이너 하나가 작은 Ubuntu 서버처럼 systemd 로 돕니다. 비밀번호 · SSH 키 · 인증서는 이미지에 넣지 않고
#   처음 켤 때 deploy/install.sh 가 만듭니다.
#
#   직접 만들기:  deploy/make-package.sh dist-pkg   (먼저 백엔드 · 화면 빌드)
#                docker build -f deploy/docker/Dockerfile -t rpanel .
ARG BASE_IMAGE=ubuntu:24.04
FROM node:22-bookworm-slim AS node

FROM ${BASE_IMAGE}
ARG TARGETARCH
ENV container=docker LANG=C.UTF-8
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]

# deploy/install.sh 의 기본 패키지와 같은 목록 + 컨테이너에 없는 것(systemd 등)
RUN export DEBIAN_FRONTEND=noninteractive \
 && apt-get update -q \
 && apt-get install -y -q --no-install-recommends \
      systemd systemd-sysv dbus libpam-systemd tzdata cron iproute2 iptables less nano logrotate \
      curl ca-certificates gnupg git rsync openssl sudo build-essential pkg-config libssl-dev \
      openssh-client openssh-server nginx mariadb-server mariadb-client redis-server ufw certbot unzip zip \
      python3 python3-venv python3-pip python3-dev acl xz-utils \
 && rm -rf /var/lib/apt/lists/*

# Node.js 22 (공식 이미지의 실행 파일)
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && node -v && npm -v

# Rust (Git Rust 앱 빌드용, 패널 사용자 소유)
RUN case "$TARGETARCH" in amd64) t=x86_64-unknown-linux-gnu ;; arm64) t=aarch64-unknown-linux-gnu ;; *) echo "지원하지 않는 CPU: $TARGETARCH" >&2; exit 1 ;; esac \
 && useradd --system --home-dir /var/lib/rpanel --create-home --shell /usr/sbin/nologin rpanel \
 && cd /tmp && curl -fsSL -o rustup-init "https://static.rust-lang.org/rustup/dist/$t/rustup-init" \
 && curl -fsSL "https://static.rust-lang.org/rustup/dist/$t/rustup-init.sha256" | awk '{print $1"  rustup-init"}' | sha256sum -c - \
 && chmod 0755 rustup-init && sudo -u rpanel -H --preserve-env=HTTPS_PROXY,https_proxy ./rustup-init -y --profile minimal --no-modify-path \
 && rm rustup-init

# 미리 빌드한 패널 묶음
COPY dist-pkg/rpanel-linux-*.tar.gz /tmp/pkg/
RUN case "$TARGETARCH" in amd64) a=x86_64 ;; arm64) a=aarch64 ;; esac \
 && tar -xzf "/tmp/pkg/rpanel-linux-$a.tar.gz" -C /opt && mv /opt/rpanel /opt/rpanel-pkg && rm -rf /tmp/pkg

COPY deploy/docker/rpanel-init deploy/docker/rpanel-firstboot /usr/local/sbin/
COPY deploy/docker/rpanel-firstboot.service /etc/systemd/system/

# - policy-rc.d: 도커용 Ubuntu 이미지가 서비스 시작을 막는 파일. 패널이 fail2ban 등을 설치할 때 켜져야 하므로 지움
# - 호스트 장치 · 커널을 건드리는 유닛은 끔
# - 이미지마다 같은 SSH 호스트 키 · 인증서 · machine-id 가 나가지 않게 지움 (처음 켤 때 새로 만듦)
RUN chmod 0755 /usr/local/sbin/rpanel-init /usr/local/sbin/rpanel-firstboot \
 && rm -f /etc/nginx/sites-enabled/default /usr/sbin/policy-rc.d /etc/apt/apt.conf.d/docker-disable-periodic-update \
 && systemctl mask systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-udev-trigger.service \
      systemd-modules-load.service systemd-sysctl.service systemd-remount-fs.service systemd-firstboot.service \
      dev-hugepages.mount dev-mqueue.mount sys-fs-fuse-connections.mount sys-kernel-config.mount sys-kernel-debug.mount sys-kernel-tracing.mount \
      proc-sys-fs-binfmt_misc.automount getty.target getty@.service console-getty.service serial-getty@.service \
 && systemctl enable rpanel-firstboot.service && systemctl set-default multi-user.target \
 && rm -f /etc/ssh/ssh_host_* /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem \
 && : > /etc/machine-id && rm -f /var/lib/dbus/machine-id \
 && rm -rf /var/log/*.log /var/log/apt/* /tmp/*

EXPOSE 80 443 8443 22
STOPSIGNAL SIGRTMIN+3
HEALTHCHECK --interval=30s --timeout=5s --start-period=15m CMD curl -fsSk https://127.0.0.1:8443/api/health || exit 1
ENTRYPOINT ["/usr/local/sbin/rpanel-init"]
