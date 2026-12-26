// 앱 종류 — 서비스(systemd, 포트)로 실행하는 것 (docker 는 언어가 아니라 이미지)
export const SERVICE_KINDS = ['rust', 'python', 'node', 'java', 'docker']

export const isServiceKind = (kind) => SERVICE_KINDS.includes(kind)

export const KIND_LABEL = { rust: 'Rust', python: 'Python', node: 'Node.js', java: 'Java', docker: 'Docker' }
