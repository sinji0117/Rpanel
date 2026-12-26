-- Docker 이미지 앱 (kind = 'docker', source = 'image')
ALTER TABLE apps
    -- 예: ghcr.io/me/app:latest
    ADD COLUMN image               VARCHAR(300) NULL,
    -- 컨테이너 안에서 프로그램이 여는 포트 (docker_host_network 면 쓰지 않음)
    ADD COLUMN container_port      INT UNSIGNED NULL,
    -- 서버 네트워크를 그대로 씀 → 127.0.0.1 의 MariaDB · Redis · MongoDB 에 접속 가능
    ADD COLUMN docker_host_network TINYINT(1)   NOT NULL DEFAULT 0,
    -- 남겨 둘 컨테이너 폴더 (공백 구분, 예: "/data /app/uploads") — 폴더마다 Docker 볼륨 하나
    ADD COLUMN docker_volumes      VARCHAR(2100) NOT NULL DEFAULT '',
    -- 메모리 제한 (0 = 없음)
    ADD COLUMN docker_memory_mb    INT UNSIGNED NOT NULL DEFAULT 0,
    -- 로그인한 레지스트리와 계정 (비밀번호는 저장하지 않음, helper 가 root 전용 파일에 보관)
    ADD COLUMN registry_login      VARCHAR(400) NULL;
