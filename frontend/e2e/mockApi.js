// Playwright용 가짜 백엔드. 실제 API와 같은 모양의 응답을 메모리에서 돌려줍니다.

import { readFileSync } from 'node:fs'

// 화면 묶음과 같은 버전 (다르면 화면이 새로 고침 안내를 띄움)
export const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

export function createMockBackend({ needsSetup = false } = {}) {
  const now = () => new Date().toISOString()
  const db = {
    needsSetup,
    user: needsSetup ? null : { id: 1, email: 'admin@example.com', role: 'admin', created_at: now() },
    password: 'correct-horse-1',
    loggedIn: false,
    projects: [],
    apps: [],
    env: {},
    deployments: [],
    dbs: [],
    backups: [],
    jobs: [],
    dbUsers: [],
    redisUsers: [],
    crons: [],
    files: {},
    ssl: {},
    accounts: [],
    admins: [],
    mongos: [],
    panelDomain: null,
    terminal: { root: false, twofa: false, opened: [] },
    panelAllow: [],
    f2b: { installed: false, active: false, settings: { bantime: 3600, findtime: 600, maxretry: 5, recidive: true, ignore: [] }, bans: [] },
    au: { installed: true, enabled: false, scope: 'security', reboot: false, reboot_time: '04:00', remove_unused: true, running: false },
    av: { installed: false, running: false, last: null, found: [], quarantine: [], schedule: { when: 'off', time: '03:30' } },
    realipProxy: null,
    reboot: false,
    ssh: { port: 22, password_login: true, root_login: 'prohibit-password', sites_password: true, keys: { root: [], admin1: [] } },
    edgeHttps: { enabled: false, via: 'auto', checked_at: null, results: {} },
    update: { status: 'none', running: false, started: null, finished: null, rc: null, from: '', to: '', log: '', polls: 0 },
    // 2단계 인증 (인증 앱 코드는 항상 123456 으로 가정)
    totp: { enabled: false, recovery: [] },
    require2fa: false,
    sessions: [
      { id: 'sess-current', ip: '203.0.113.9', user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36', created_at: 1793500000, last_seen: 1793530000 },
      { id: 'sess-phone', ip: '198.51.100.20', user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', created_at: 1793400000, last_seen: 1793410000 },
    ],
    firewall: {
      active: true,
      rules: [
        { to: '22/tcp', action: 'ALLOW IN', from: 'Anywhere' },
        { to: '8443/tcp', action: 'ALLOW IN', from: 'Anywhere' },
        { to: '80/tcp', action: 'ALLOW IN', from: 'Anywhere' },
        { to: '443/tcp', action: 'ALLOW IN', from: 'Anywhere' },
        { to: '3000/tcp', action: 'ALLOW IN', from: 'Anywhere' },
      ],
    },
    loginCounters: [{ bucket: 'login:ip:198.51.100.7', kind: 'ip', who: '198.51.100.7', count: 11, limit: 10, blocked: true, ttl: 240 }],
    engines: [
      {
        engine: 'mariadb',
        label: 'MariaDB',
        installed: true,
        version: '10.11.13-MariaDB',
        series: '10.11',
        list: [
          ['10.11', 'LTS · Ubuntu 24.04 기본'],
          ['11.4', 'LTS'],
          ['11.8', 'LTS'],
        ],
        job: null,
      },
      {
        engine: 'mongodb',
        label: 'MongoDB',
        installed: true,
        version: '8.0.4',
        series: '8.0',
        list: [
          ['8.0', '기본'],
          ['8.2', ''],
        ],
        job: null,
      },
      {
        engine: 'redis',
        label: 'Redis',
        installed: true,
        version: '7.0.15',
        series: '7.0',
        list: [
          ['7.0', 'Ubuntu 24.04 기본'],
          ['8', 'packages.redis.io 최신 8.x'],
        ],
        job: null,
      },
    ],
    dbweb: {
      columns: ['id', 'name', 'price'],
      rows: [
        [1, '사과', '1200.00'],
        [2, '배', null],
      ],
      next: 3,
    },
    dbSessions: {},
    notifications: [],
    notifySettings: {
      events: {
        deploy_failed: true,
        deploy_success: false,
        backup_failed: true,
        backup_success: false,
        site_down: true,
        disk_high: true,
        mem_high: true,
        update_available: true,
        runtime_install: true,
        admin_login: false,
      },
      disk_threshold: 90,
      mem_threshold: 90,
      channels: { discord_url: '', slack_url: '', telegram_token: '', telegram_chat_id: '', webhook_url: '' },
    },
    version: { current: PKG_VERSION, latest: '9.9.9', update_available: true, repo_url: 'https://github.com/sinji0117/Rpanel', checked_at: now(), error: null },
    runtimes: [
      { id: 901, lang: 'rust', version: 'stable', status: 'ready', is_default: true, is_system: true, detail: '1.90.0', log: null, updated_at: now() },
      { id: 902, lang: 'python', version: 'system', status: 'ready', is_default: true, is_system: true, detail: '3.12.3', log: null, updated_at: now() },
      { id: 903, lang: 'node', version: 'system', status: 'ready', is_default: true, is_system: true, detail: '22.11.0', log: null, updated_at: now() },
      { id: 904, lang: 'java', version: 'system', status: 'ready', is_default: true, is_system: true, detail: '21.0.4', log: null, updated_at: now() },
      { id: 905, lang: 'maven', version: 'system', status: 'failed', is_default: true, is_system: true, detail: '', log: null, updated_at: now() },
      { id: 906, lang: 'gradle', version: 'system', status: 'failed', is_default: true, is_system: true, detail: '', log: null, updated_at: now() },
    ],
    seq: 1,
  }
  const id = () => db.seq++

  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) })
  const token = () => ({ access_token: 'test-access-token', token_type: 'Bearer', expires_at: Date.now() / 1000 + 900, user: db.user })
  const TOTP_CODE = '123456'
  const MFA_TOKEN = 'cd'.repeat(24)
  const newRecovery = () => Array.from({ length: 10 }, (_, i) => `a1b2-c3d${i}`)
  /** 6자리 코드 또는 복구 코드 (복구 코드는 쓰면 지움) */
  const checkCode = (code) => {
    const c = (code ?? '').trim()
    if (c === TOTP_CODE) return true
    const i = db.totp.recovery.indexOf(c.toLowerCase())
    if (i < 0) return false
    db.totp.recovery.splice(i, 1)
    return true
  }
  const PROTECTED = [22, 8443, 80, 443]
  const fwView = () => {
    const f = db.firewall
    return {
      installed: true,
      active: f.active,
      ssh_port: 22,
      panel_port: 8443,
      protected: PROTECTED,
      rules: f.active
        ? f.rules.map((r, i) => ({ num: i + 1, ...r, v6: false, comment: null, protected: r.action.startsWith('ALLOW') && PROTECTED.includes(parseInt(r.to, 10)) }))
        : [],
      added: f.active ? [] : f.rules.map((r) => `ufw ${r.action.startsWith('DENY') ? 'deny' : 'allow'} ${r.to}`),
    }
  }

  async function handle(route) {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace(/^\/api/, '')
    const method = req.method()
    let body
    try {
      body = req.postData() ? JSON.parse(req.postData()) : undefined
    } catch {
      body = undefined // 파일 업로드 (원본 바이트)
    }
    const authed = req.headers()['authorization'] === 'Bearer test-access-token'

    // ── auth ──
    if (path === '/auth/status') return json(route, 200, { needs_setup: db.needsSetup })
    if (path === '/auth/setup' && method === 'POST') {
      if (!db.needsSetup) return json(route, 403, { error: 'forbidden', message: '이미 설정이 완료되었습니다' })
      if ((body.password ?? '').length < 10) return json(route, 400, { error: 'bad_request', message: '비밀번호는 10자 이상이어야 합니다' })
      db.needsSetup = false
      db.user = { id: 1, email: body.email.toLowerCase(), role: 'admin', created_at: now() }
      db.password = body.password
      db.loggedIn = true
      return json(route, 201, token())
    }
    if (path === '/auth/login' && method === 'POST') {
      if (body.email !== db.user?.email || body.password !== db.password) return json(route, 400, { error: 'bad_request', message: '이메일 또는 비밀번호가 올바르지 않습니다' })
      if (db.totp.enabled) return json(route, 200, { mfa_required: true, mfa_token: MFA_TOKEN, expires_in: 300 })
      db.loggedIn = true
      return json(route, 200, token())
    }
    if (path === '/auth/login/otp' && method === 'POST') {
      if (body.mfa_token !== MFA_TOKEN) return json(route, 400, { error: 'bad_request', message: '로그인 시간이 지났습니다. 처음부터 다시 로그인하세요' })
      if (!checkCode(body.code)) return json(route, 400, { error: 'bad_request', message: '인증 코드가 맞지 않습니다' })
      db.loggedIn = true
      return json(route, 200, token())
    }
    if (path === '/auth/refresh') return db.loggedIn ? json(route, 200, token()) : json(route, 401, { error: 'unauthorized', message: '세션이 만료되었습니다' })
    if (path === '/auth/logout') {
      db.loggedIn = false
      return json(route, 204)
    }
    if (!authed && !/^\/dbweb\/(login|logout|s\/)/.test(path)) return json(route, 401, { error: 'unauthorized', message: '인증이 필요합니다' })
    if (path === '/auth/ws-ticket') return json(route, 200, { ticket: 'a'.repeat(48), expires_in: 30 })

    // ── 2단계 인증 ──
    if (path === '/auth/2fa') return json(route, 200, { enabled: db.totp.enabled, recovery_left: db.totp.enabled ? db.totp.recovery.length : 0, required: db.require2fa })
    if (path === '/auth/sessions') return json(route, 200, { sessions: db.sessions, current: 'sess-current' })
    if (path === '/auth/sessions/revoke-others' && method === 'POST') {
      const n = db.sessions.length - 1
      db.sessions = db.sessions.filter((x) => x.id === 'sess-current')
      return json(route, 200, { revoked: n })
    }
    const sm = path.match(/^\/auth\/sessions\/([\w-]+)$/)
    if (sm && method === 'DELETE') {
      if (sm[1] === 'sess-current') return json(route, 400, { error: 'bad_request', message: '지금 쓰는 세션은 로그아웃으로 끝내세요' })
      db.sessions = db.sessions.filter((x) => x.id !== sm[1])
      return json(route, 204)
    }
    if (path === '/security/policy') {
      if (method === 'PUT') {
        if (body.require_2fa && !db.totp.enabled) return json(route, 400, { error: 'bad_request', message: '먼저 내 2단계 인증을 켜세요.' })
        db.require2fa = body.require_2fa
      }
      return json(route, 200, { require_2fa: db.require2fa })
    }
    if (path === '/auth/2fa/setup' && method === 'POST') {
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
      return json(route, 200, { secret, uri: `otpauth://totp/Rpanel:admin%40example.com?secret=${secret}&issuer=Rpanel&algorithm=SHA1&digits=6&period=30`, expires_in: 600 })
    }
    if (path === '/auth/2fa/enable' && method === 'POST') {
      if (body.code !== TOTP_CODE) return json(route, 400, { error: 'bad_request', message: '코드가 맞지 않습니다. 휴대폰 시간이 자동으로 맞춰져 있는지 확인하세요' })
      db.totp = { enabled: true, recovery: newRecovery() }
      return json(route, 200, { recovery_codes: [...db.totp.recovery] })
    }
    if ((path === '/auth/2fa/disable' || path === '/auth/2fa/recovery') && method === 'POST') {
      if (body.password !== db.password) return json(route, 400, { error: 'bad_request', message: '비밀번호가 올바르지 않습니다' })
      if (!checkCode(body.code)) return json(route, 400, { error: 'bad_request', message: '인증 코드가 맞지 않습니다' })
      if (path.endsWith('/disable')) {
        if (db.require2fa) return json(route, 400, { error: 'bad_request', message: '2단계 인증이 필수로 정해져 있어 끌 수 없습니다' })
        db.totp = { enabled: false, recovery: [] }
        return json(route, 204)
      }
      db.totp.recovery = newRecovery()
      return json(route, 200, { recovery_codes: [...db.totp.recovery] })
    }

    // ── 보안 ──
    if (path === '/security/check') {
      const items = [
        { id: 'firewall', level: db.firewall.active ? 'ok' : 'fail', data: { state: db.firewall.active ? 'active' : 'inactive' } },
        { id: 'ssh_password', level: 'warn', data: { value: 'yes', fail2ban: 'missing' } },
        { id: 'panel_access', level: db.panelAllow.length ? 'ok' : 'warn', data: { my_ip: '203.0.113.9' } },
        { id: 'two_factor', level: db.totp.enabled ? 'ok' : 'warn', data: { total: 1, enabled: db.totp.enabled ? 1 : 0, me: db.totp.enabled } },
        { id: 'certificates', level: 'fail', data: { expired: ['Example API'], soon: [], total: 1 } },
      ]
      const count = (lv) => items.filter((i) => i.level === lv).length
      return json(route, 200, { items, summary: { ok: count('ok'), warn: count('warn'), fail: count('fail'), info: count('info') } })
    }
    if (path === '/security/firewall') return json(route, 200, fwView())
    if (path === '/security/firewall/allow' && method === 'POST') {
      const mm = String(body.port).match(/^(\d{1,5})(?::(\d{1,5}))?$/)
      if (!mm || Number(mm[1]) < 1 || Number(mm[2] ?? mm[1]) > 65535)
        return json(route, 400, { error: 'bad_request', message: '포트는 3000 또는 3000:3010 처럼 1~65535 사이로 넣으세요' })
      db.firewall.rules.push({ to: body.proto === 'any' ? body.port : `${body.port}/${body.proto}`, action: 'ALLOW IN', from: body.from || 'Anywhere' })
      return json(route, 200, fwView())
    }
    if (path === '/security/firewall/block' && method === 'POST') {
      if (body.ip === '203.0.113.9') return json(route, 400, { error: 'bad_request', message: '지금 접속한 IP 203.0.113.9 가 들어 있어 막을 수 없습니다' })
      db.firewall.rules.unshift({ to: 'Anywhere', action: 'DENY IN', from: body.ip })
      return json(route, 200, fwView())
    }
    if (path === '/security/firewall/delete' && method === 'POST') {
      const r = fwView().rules.find((x) => x.num === body.num)
      if (!r || r.to !== body.to) return json(route, 400, { error: 'bad_request', message: `규칙 #${body.num} 이 바뀌었습니다 (목록을 새로고침하세요)` })
      if (r.protected) return json(route, 400, { error: 'bad_request', message: 'SSH·패널·웹(80·443) 포트를 여는 규칙은 지울 수 없습니다' })
      db.firewall.rules.splice(body.num - 1, 1)
      return json(route, 200, fwView())
    }
    if (path === '/security/firewall/enable' || path === '/security/firewall/disable') {
      db.firewall.active = path.endsWith('enable')
      return json(route, 200, fwView())
    }
    // ── 서버 보호 ──
    const f2bView = () => ({
      installed: db.f2b.installed,
      active: db.f2b.active,
      enabled: db.f2b.active,
      managed: db.f2b.installed,
      version: db.f2b.installed ? '1.0.2' : '',
      ssh_port: '22',
      settings: db.f2b.settings,
      auto_ignore: ['203.0.113.9'],
      jails: db.f2b.active ? [{ name: 'sshd', failed: 1, failed_total: 40, banned: db.f2b.bans.length, banned_total: 12 }] : [],
      bans: db.f2b.active ? db.f2b.bans.map((ip) => ({ jail: 'sshd', ip })) : [],
    })
    if (path === '/security/fail2ban' && method === 'GET') return json(route, 200, f2bView())
    if (path === '/security/fail2ban' && method === 'PUT') {
      const { enabled, ...settings } = body
      if (enabled && !db.f2b.installed) db.f2b = { ...db.f2b, installed: true, bans: ['198.51.100.7'] }
      db.f2b.active = enabled
      db.f2b.settings = settings
      return json(route, 200, f2bView())
    }
    if (path === '/security/fail2ban/unban' && method === 'POST') {
      db.f2b.bans = db.f2b.bans.filter((x) => x !== body.ip)
      return json(route, 200, f2bView())
    }
    if (path === '/security/fail2ban/ban' && method === 'POST') {
      if (body.ip === '203.0.113.9') return json(route, 400, { error: 'bad_request', message: '지금 접속한 IP 203.0.113.9 는 막을 수 없습니다' })
      db.f2b.bans.push(body.ip)
      return json(route, 200, f2bView())
    }
    const auView = () => ({ ...db.au, managed: true, reboot_required: false, reboot_pkgs: [], last_run: '', last_result: '', pending: 3, pending_security: 1 })
    if (path === '/security/updates' && method === 'GET') return json(route, 200, auView())
    if (path === '/security/updates' && method === 'PUT') {
      Object.assign(db.au, body)
      return json(route, 200, auView())
    }
    if (path === '/security/updates/run' && method === 'POST') return json(route, 200, auView())
    if (path === '/security/updates/log') return json(route, 200, { log: '2026-11-13 06:10:01,000 INFO No packages found that can be upgraded unattended' })
    const avView = () => ({
      installed: db.av.installed,
      version: db.av.installed ? '1.4.3' : '',
      freshclam: db.av.installed,
      db_ready: db.av.installed,
      db_time: Math.floor(Date.now() / 1000) - 3600,
      mem_mb: 3900,
      swap_mb: 0,
      running: db.av.running,
      progress: db.av.running ? db.av.progress ?? null : null,
      schedule: db.av.schedule,
      last: db.av.last,
      found: db.av.found,
      quarantine: db.av.quarantine,
      history: db.av.last ? [{ finished: db.av.last.finished, target: 'all', status: db.av.last.status, infected: db.av.last.infected, scanned: db.av.last.scanned }] : [],
      sites: [{ slug: 'example-api', name: 'Example API' }],
    })
    if (path === '/security/antivirus') return json(route, 200, avView())
    if (path === '/security/antivirus/install' && method === 'POST') {
      db.av.installed = true
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/scan' && method === 'POST') {
      // 검사는 바로 끝난 것으로 (웹셸 1개)
      const t = Math.floor(Date.now() / 1000)
      db.av.last = { status: 'infected', target: body.target, started: t, finished: t, infected: 1, scanned: 842, data: '12.5 MiB', errors: 0, by: 'panel' }
      db.av.found = [{ n: 1, exists: true, sig: 'Php.Webshell.Generic', path: '/home/example/htdocs/up.php' }]
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/quarantine' && method === 'POST') {
      const f = db.av.found.find((x) => x.n === body.n && x.path === body.path)
      if (!f) return json(route, 400, { error: 'bad_request', message: '목록이 바뀌었습니다 (새로고침하세요)' })
      f.exists = false
      db.av.quarantine.unshift({ id: '20261113000306-48a66a0b', at: Math.floor(Date.now() / 1000), sig: f.sig, path: f.path })
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/restore' && method === 'POST') {
      const q = db.av.quarantine.find((x) => x.id === body.id)
      db.av.quarantine = db.av.quarantine.filter((x) => x.id !== body.id)
      const f = db.av.found.find((x) => x.path === q?.path)
      if (f) f.exists = true
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/delete' && method === 'POST') {
      db.av.quarantine = db.av.quarantine.filter((x) => x.id !== body.id)
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/schedule' && method === 'PUT') {
      db.av.schedule = { when: body.when, time: body.time }
      return json(route, 200, avView())
    }
    if (path === '/security/antivirus/cancel' || path === '/security/antivirus/update-db') return json(route, 200, avView())
    if (path === '/security/realip') {
      if (method === 'PUT') db.realipProxy = body.proxy || null
      const seen = db.realipProxy ? '203.0.113.9' : '10.0.0.10'
      return json(route, 200, { proxy: db.realipProxy, seen_ip: seen, seen_private: !db.realipProxy, forwarded: db.realipProxy ? null : '203.0.113.9', added_allow: null })
    }
    // ── 서버 SSH ──
    const sshView = () => {
      const x = db.ssh
      const admins = Object.entries(x.keys).map(([user, keys]) => ({ user, keys }))
      return { ...x, keys: undefined, admins, key_total: admins.reduce((n, a) => n + a.keys.length, 0), managed: true, socket: true, ufw: true }
    }
    if (path === '/security/ssh' && method === 'GET') return json(route, 200, sshView())
    if (path === '/security/ssh' && method === 'PUT') {
      if (body.password !== 'correct-horse-1') return json(route, 400, { error: 'bad_request', message: '비밀번호가 올바르지 않습니다' })
      if (!body.password_login && !sshView().key_total) return json(route, 400, { error: 'bad_request', message: 'SSH 키가 등록된 관리 계정이 없어 비밀번호 로그인을 끌 수 없습니다' })
      Object.assign(db.ssh, { port: body.port, password_login: body.password_login, root_login: body.root_login, sites_password: body.sites_password })
      return json(route, 200, sshView())
    }
    if (path === '/security/ssh/keys' && method === 'POST') {
      if (body.password !== 'correct-horse-1') return json(route, 400, { error: 'bad_request', message: '비밀번호가 올바르지 않습니다' })
      if (body.key.includes('PRIVATE KEY')) return json(route, 400, { error: 'bad_request', message: '개인 키입니다. 공개 키(.pub 파일 내용)를 넣으세요' })
      db.ssh.keys[body.user].push({ type: body.key.split(' ')[0], fingerprint: 'SHA256:/LUYEQROjzr6MC5PA970t3+yNpUnNDLaQeMYMoN8yp0', comment: body.key.split(' ')[2] ?? '' })
      return json(route, 200, sshView())
    }
    if (path === '/security/ssh/keys/remove' && method === 'POST') {
      db.ssh.keys[body.user] = db.ssh.keys[body.user].filter((k) => k.fingerprint !== body.fingerprint)
      return json(route, 200, sshView())
    }
    // ── 앞단 프록시 HTTPS ──
    const edgeView = () => {
      const sites = [
        { id: 901, name: 'Shop', domain: 'shop.example.com' },
        { id: 902, name: 'Blog', domain: 'blog.example.com' },
      ].map((x) => ({ ...x, result: db.edgeHttps.results[x.id] ?? null }))
      return { edge_mode: 'proxy', enabled: db.edgeHttps.enabled, via: db.edgeHttps.via, connect: db.edgeHttps.via === 'dns' ? 'none' : '10.0.0.10', checked_at: db.edgeHttps.checked_at, sites }
    }
    const edgeCheck = () => {
      db.edgeHttps.checked_at = Math.floor(Date.now() / 1000)
      db.edgeHttps.results = {
        901: { ok: true, days: 61, issuer: "Let's Encrypt", error: '', checked_at: db.edgeHttps.checked_at },
        902: { ok: false, days: null, issuer: '', error: '인증서 확인 실패: hostname mismatch', checked_at: db.edgeHttps.checked_at },
      }
    }
    if (path === '/system/edge-https' && method === 'GET') return json(route, 200, edgeView())
    if (path === '/system/edge-https' && method === 'PUT') {
      Object.assign(db.edgeHttps, { enabled: body.enabled, via: body.via })
      if (body.enabled) edgeCheck()
      return json(route, 200, edgeView())
    }
    if (path === '/system/edge-https/check' && method === 'POST') {
      edgeCheck()
      return json(route, 200, edgeView())
    }
    if (path === '/system/update') {
      const u = db.update
      if (method === 'POST') {
        if (body.password !== 'correct-horse-1') return json(route, 400, { error: 'bad_request', message: '비밀번호가 올바르지 않습니다' })
        if (u.running) return json(route, 400, { error: 'bad_request', message: '이미 업데이트 중입니다' })
        Object.assign(u, { status: 'running', running: true, started: 1, from: `v${PKG_VERSION}`, log: '▶ 업데이트 [##########--------------------] 1/3  새 버전 확인\n', polls: 0 })
      } else if (u.running && ++u.polls >= 2) {
        // 두 번 확인하면 끝난 것으로
        Object.assign(u, { status: 'done', running: false, finished: 2, rc: 0, to: 'v9.9.9 2026-11-13 abc1234', log: u.log + '▶ 업데이트 [##############################] 3/3  새 버전 설치\n✔ 업데이트 완료\n' })
      }
      const { polls: _p, ...view } = u
      return json(route, 200, { ...view, current: PKG_VERSION, installed: `v${PKG_VERSION}` })
    }
    if (path === '/system/reboot' && method === 'POST') {
      if (body.password !== 'correct-horse-1') return json(route, 400, { error: 'bad_request', message: '비밀번호가 올바르지 않습니다' })
      db.reboot = true
      return json(route, 200, { scheduled: true, required: false, uptime: 100, booted: 0 })
    }
    if (path === '/system/reboot/cancel' && method === 'POST') {
      db.reboot = false
      return json(route, 200, { scheduled: false, required: false, uptime: 100, booted: 0 })
    }
    if (path === '/security/logins')
      return json(route, 200, {
        failures: [{ id: 1, user_id: null, email: null, action: 'auth.login_failed', target: 'admin@example.com', ip: '198.51.100.7', created_at: now() }],
        counters: db.loginCounters,
        limit: 10,
        window_secs: 300,
      })
    if (path === '/security/unblock' && method === 'POST') {
      db.loginCounters = db.loginCounters.filter((c) => c.bucket !== body.bucket)
      return json(route, 200, { counters: db.loginCounters })
    }

    // ── system ──
    if (path === '/system/info')
      return json(route, 200, {
        version: '0.1.0',
        exec_mode: 'dry-run',
        host: { hostname: 'app-server', os: 'Linux 24.04 Ubuntu 24.04.3 LTS', kernel: '6.8.0', cpu_brand: 'Intel Xeon E5-2690', cpu_count: 8 },
        app_port_range: [8100, 8999],
        boot_time: Math.floor(Date.now() / 1000) - (3 * 86400 + 4 * 3600 + 5 * 60 + 30),
        panel_started_at: Math.floor(Date.now() / 1000) - 7200,
      })
    if (path === '/system/overview')
      return json(route, 200, {
        projects: db.projects.length,
        apps: { total: db.apps.length, by_status: {} },
        deployments_24h: { total: db.deployments.length, failed: 0 },
        recent_deployments: db.deployments.map((d) => ({ ...d, app_name: db.apps.find((a) => a.id === d.app_id)?.name, app_slug: '' })),
      })
    if (path === '/audit') return json(route, 200, [])
    if (path === '/system/version') return json(route, 200, db.version)
    if (path === '/terminal' && method === 'GET') {
      const sites = db.apps.filter((a) => a.site_user).map((a) => ({ id: a.id, name: a.name, slug: a.slug, user: a.site_user, domain: (a.domains || '').split(' ')[0] }))
      return json(route, 200, { available: true, sites, root: { enabled: db.terminal.root, twofa: db.terminal.twofa }, limits: { per_user: 4, idle_minutes: 30 } })
    }
    if (path === '/terminal/ticket' && method === 'POST') {
      if (body.kind === 'root') {
        if (!db.terminal.root) return json(route, 403, { error: 'forbidden', message: '서버 터미널이 꺼져 있습니다. 서버에서 sudo rpanel-terminal on 으로 켜세요' })
        if (body.code !== '246810') return json(route, 400, { error: 'bad_request', message: '인증 코드가 맞지 않습니다' })
      }
      const ticket = 'ab'.repeat(24)
      db.terminal.opened.push(body)
      return json(route, 200, { ticket, expires_in: 30 })
    }
    // ── notifications ──
    if (path === '/notifications' && method === 'GET') {
      const unreadOnly = url.searchParams.get('unread') === 'true'
      const items = [...db.notifications]
        .reverse()
        .filter((n) => !unreadOnly || !n.read_at)
        .slice(0, Number(url.searchParams.get('limit') || 50))
      return json(route, 200, { items, unread: db.notifications.filter((n) => !n.read_at).length })
    }
    if (path === '/notifications' && method === 'DELETE') {
      db.notifications = []
      return json(route, 204)
    }
    if (path === '/notifications/read') {
      for (const n of db.notifications) if (body.all || body.ids?.includes(n.id)) n.read_at ??= now()
      return json(route, 200, { unread: db.notifications.filter((n) => !n.read_at).length })
    }
    if (path === '/notifications/settings') {
      const events = Object.keys(db.notifySettings.events).map((key) => ({
        key,
        label: {
          deploy_failed: '배포·적용 실패',
          deploy_success: '배포·적용 성공',
          backup_failed: '백업 실패',
          backup_success: '백업 완료',
          site_down: '사이트 응답 없음 · 복구',
          disk_high: '디스크 사용량 높음',
          mem_high: '메모리 사용량 높음',
          update_available: '새 버전 알림',
          runtime_install: '런타임 설치 결과',
          admin_login: '관리자 로그인',
        }[key],
        default: true,
      }))
      if (method === 'PUT') {
        if (body.channels.discord_url && !body.channels.discord_url.startsWith('https://discord.com/api/webhooks/'))
          return json(route, 400, { error: 'bad_request', message: 'Discord 웹훅 주소는 https://discord.com/api/webhooks/ 로 시작합니다' })
        db.notifySettings = body
      }
      return json(route, 200, { settings: db.notifySettings, events })
    }
    if (path === '/notifications/test') {
      db.notifications.push({
        id: id(),
        kind: 'test',
        level: 'info',
        title: '시험 알림입니다',
        params: {},
        body: 'Rpanel 알림이 잘 도착했습니다.',
        link: null,
        read_at: null,
        created_at: now(),
      })
      return json(route, 200, { results: db.notifySettings.channels.discord_url ? [{ channel: 'discord', ok: true, error: null }] : [] })
    }
    if (path === '/system/metrics') {
      const n = { '30m': 30, '1h': 60, '6h': 360, '24h': 1440, '7d': 10080 }[url.searchParams.get('range') || '30m']
      const nowS = Math.floor(Date.now() / 1000)
      const step = Math.max(1, Math.ceil(n / 120))
      const points = []
      for (let i = n - 1; i >= 0; i -= step)
        points.push({ t: nowS - i * 60, c: 5 + (i % 7), m: 4 * 2 ** 30, mt: 47 * 2 ** 30, l: [0.3, 0.2, 0.15], d: [['/', 41 * 2 ** 30, 371 * 2 ** 30]] })
      return json(route, 200, { range: url.searchParams.get('range') || '30m', interval: 60, cpu_count: 6, points })
    }
    if (path === '/system/events') {
      const ago = (s) => new Date(Date.now() - s * 1000).toISOString()
      const events = [
        { id: 1, timestamp: ago(120), level: 'info', source: 'rpanel', message: 'rpanel: listening on 127.0.0.1:8090' },
        { id: 2, timestamp: ago(60), level: 'warn', source: 'redis', message: 'WARNING overcommit_memory is set to 0' },
        { id: 3, timestamp: ago(30), level: 'error', source: 'nginx', message: 'connect() failed (111: Connection refused) while connecting to upstream' },
      ]
      return json(route, 200, { events, summary: { total: 3, errors: 1, warnings: 1, info: 1 } })
    }
    if (path === '/system/processes')
      return json(route, 200, {
        processes: [{ pid: 812, name: 'rpanel', user: 'rpanel', cpu: 1.2, mem_mb: 48.3, status: 'sleep', command: '/usr/local/bin/rpanel' }],
        summary: { total: 1, running: 0, sleeping: 1, zombie: 0 },
      })
    if (path === '/logs/deployments')
      return json(
        route,
        200,
        db.deployments
          .filter((d) => url.searchParams.get('active') !== 'true' || ['queued', 'running'].includes(d.status))
          .map((d) => ({ ...d, app_name: db.apps.find((a) => a.id === d.app_id)?.name, app_slug: '' })),
      )
    if (path === '/logs/system') {
      const kind = url.searchParams.get('kind')
      if (!['panel', 'nginx', 'ssh', 'mariadb', 'redis'].includes(kind)) return json(route, 400, { error: 'bad_request', message: '로그 종류가 올바르지 않습니다' })
      const lines =
        {
          panel: ['2026-10-16T12:00:00+0900 rpanel[1]: starting rpanel 0.4.0', '2026-10-16T12:00:01+0900 rpanel[1]: WARN slow request'],
          ssh: ['Accepted publickey for shop from 1.2.3.4', 'Failed password for root from 5.6.7.8'],
        }[kind] ?? []
      return json(route, 200, { kind, lines })
    }

    // ── runtimes ── (설치는 GET 두 번째에 끝난 것으로)
    if (path === '/runtimes' && method === 'GET') {
      for (const r of db.runtimes)
        if (r.status === 'installing' && (r.polls = (r.polls ?? 0) + 1) > 1) {
          Object.assign(r, {
            status: 'ready',
            detail: r.lang === 'python' ? `${r.version}.9` : r.lang === 'node' ? `${r.version}.3.0` : `${r.version}.0`,
            log: `$ install ${r.lang} ${r.version}\nOK`,
          })
          if (r.makeDefault) for (const x of db.runtimes) if (x.lang === r.lang) x.is_default = x === r
        }
      const usage = {}
      for (const a of db.apps) {
        const lang = ['python', 'node', 'java'].includes(a.kind) ? a.kind : a.source === 'git' && a.kind === 'rust' ? 'rust' : a.source === 'git' && a.kind === 'static' ? 'node' : null
        if (!lang) continue
        const v = a.runtime_version ?? db.runtimes.find((r) => r.lang === lang && r.is_default)?.version
        usage[`${lang}:${v}`] = (usage[`${lang}:${v}`] ?? 0) + 1
      }
      return json(route, 200, {
        runtimes: db.runtimes,
        candidates: { rust: ['stable', 'beta', 'nightly', '1.90', '1.89'], python: ['system', '3.14', '3.13', '3.12', '3.11'], node: ['system', '24', '22', '20'], java: ['system', '25', '21', '17', '11'], maven: ['system', '3'], gradle: ['system', '9', '8'] },
        usage,
      })
    }
    if (path === '/runtimes' && method === 'POST') {
      if (body.lang === 'python' && !/^(system|3\.\d{1,2})$/.test(body.version))
        return json(route, 400, { error: 'bad_request', message: 'Python 버전은 3.8 ~ 3.20 형식입니다 (예: 3.12)' })
      const ex = db.runtimes.find((r) => r.lang === body.lang && r.version === body.version)
      if (ex?.status === 'ready') {
        if (body.make_default) for (const x of db.runtimes) if (x.lang === ex.lang) x.is_default = x === ex
        return json(route, 200, ex)
      }
      const r = ex ?? { id: id(), lang: body.lang, version: body.version, is_default: false, is_system: false, detail: '', log: null, updated_at: now() }
      Object.assign(r, { status: 'installing', polls: 0, makeDefault: !!body.make_default })
      if (!ex) db.runtimes.push(r)
      return json(route, 202, r)
    }
    let rm = path.match(/^\/runtimes\/(\d+)(\/default)?$/)
    if (rm) {
      const r = db.runtimes.find((x) => x.id === Number(rm[1]))
      if (!r) return json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
      if (rm[2]) {
        for (const x of db.runtimes) if (x.lang === r.lang) x.is_default = x === r
        return json(route, 200, r)
      }
      if (r.is_default || r.is_system) return json(route, 400, { error: 'bad_request', message: '기본 버전은 지울 수 없습니다 — 다른 버전을 기본으로 정한 뒤 지우세요' })
      if (db.apps.some((a) => a.runtime_version === r.version))
        return json(route, 409, { error: 'conflict', message: '앱 1개가 이 버전을 쓰고 있습니다 — 앱 설정에서 버전을 바꾼 뒤 지우세요' })
      db.runtimes = db.runtimes.filter((x) => x !== r)
      return json(route, 204)
    }

    // ── admins ──
    const admins = () => [db.user, ...db.admins]
    if (path === '/users' && method === 'GET')
      return json(route, 200, { users: admins().map((u) => ({ last_login_at: null, totp_enabled: false, ...u, ...(u.id === db.user.id ? { totp_enabled: db.totp.enabled } : {}) })), me: db.user.id })
    if (path === '/users' && method === 'POST') {
      if (!/^[^@\s]+@[^@\s]+$/.test(body.email ?? '')) return json(route, 400, { error: 'bad_request', message: '이메일 형식이 올바르지 않습니다' })
      if ((body.password ?? '').length < 10) return json(route, 400, { error: 'bad_request', message: '비밀번호는 10자 이상이어야 합니다' })
      if (admins().some((u) => u.email === body.email.toLowerCase())) return json(route, 409, { error: 'conflict', message: '이미 존재하는 값입니다' })
      const u = { id: 1000 + id(), email: body.email.toLowerCase(), role: body.role || 'admin', created_at: now(), last_login_at: null }
      db.admins.push(u)
      return json(route, 201, u)
    }
    const tm = path.match(/^\/users\/(\d+)\/2fa$/)
    if (tm && method === 'DELETE') {
      const u = admins().find((x) => x.id === Number(tm[1]))
      if (!u || u.id === db.user.id) return json(route, 400, { error: 'bad_request', message: '내 2단계 인증은 보안 → 2단계 인증에서 끄세요' })
      u.totp_enabled = false
      return json(route, 204)
    }
    let um = path.match(/^\/users\/(\d+)$/)
    if (um) {
      const u = admins().find((x) => x.id === Number(um[1]))
      if (!u) return json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
      if (method === 'PUT') {
        if (body.role && body.role !== u.role) {
          if (u.id === db.user.id) return json(route, 400, { error: 'bad_request', message: '내 역할은 바꿀 수 없습니다' })
          u.role = body.role
        }
        if (body.email) u.email = body.email.toLowerCase()
        return json(route, 200, u)
      }
      if (method === 'DELETE') {
        if (u.id === db.user.id) return json(route, 400, { error: 'bad_request', message: '자기 자신은 삭제할 수 없습니다' })
        db.admins = db.admins.filter((x) => x !== u)
        return json(route, 204)
      }
    }

    // ── projects ──
    if (path === '/projects' && method === 'GET')
      return json(
        route,
        200,
        db.projects.map((p) => ({ ...p, app_count: db.apps.filter((a) => a.project_id === p.id).length, running_count: 0 })),
      )
    if (path === '/projects' && method === 'POST') {
      if (db.projects.some((p) => p.name === body.name)) return json(route, 409, { error: 'conflict', message: '이미 존재하는 값입니다' })
      const p = { id: id(), name: body.name, description: body.description ?? '', created_at: now(), updated_at: now() }
      db.projects.push(p)
      return json(route, 201, p)
    }
    let m = path.match(/^\/projects\/(\d+)$/)
    if (m) {
      const p = db.projects.find((x) => x.id === Number(m[1]))
      return p ? json(route, 200, p) : json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
    }
    m = path.match(/^\/projects\/(\d+)\/apps$/)
    if (m && method === 'POST') {
      const docker = body.kind === 'docker'
      if (!docker && !/^(https?|ssh):\/\/|^[\w.-]+@/.test(body.git_url)) return json(route, 400, { error: 'bad_request', message: 'Git URL 형식이 올바르지 않습니다' })
      const a = {
        id: id(),
        project_id: Number(m[1]),
        ...body,
        slug: body.slug || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        port: body.kind === 'static' ? null : 8100 + db.apps.length,
        status: 'idle',
        source: docker ? 'image' : 'git',
        registry_login: null,
        ssl_mode: 'none',
        current_commit: null,
        current_release: null,
        created_at: now(),
        updated_at: now(),
      }
      db.apps.push(a)
      db.env[a.id] = []
      return json(route, 201, a)
    }

    if (path === '/system/edge') return json(route, 200, { edge_mode: 'direct', trusted_proxy: '', ssl_available: true })
    if (path === '/sites' && method === 'POST') {
      const domains = body.domains
        .trim()
        .toLowerCase()
        .split(/[\s,]+/)
      if (db.apps.some((a) => (a.domains || '').split(' ').some((d) => domains.includes(d))))
        return json(route, 409, { error: 'conflict', message: `도메인 ${domains[0]} 은(는) 이미 사용 중입니다` })
      const kind = body.type === 'html' ? 'static' : body.type
      const user = body.type === 'proxy' ? null : body.site_user || domains[0].split('.')[0]
      const a = {
        id: id(),
        project_id: null,
        name: domains[0],
        slug: domains[0].replace(/\./g, '-'),
        kind,
        source: body.type === 'proxy' ? 'none' : 'files',
        git_url: null,
        git_branch: 'main',
        domains: domains.join(' '),
        site_user: user,
        site_root: user ? `/home/${user}/htdocs/${domains[0]}` : null,
        web_root: '',
        proxy_target: body.proxy_target || null,
        start_cmd: body.start_cmd || null,
        build_cmd: null,
        health_path: '/',
        port: ['rust', 'python', 'node', 'java'].includes(kind) ? 8150 + db.apps.length : null,
        status: kind === 'rust' ? 'idle' : 'running',
        ssl_mode: 'none',
        force_https: false,
        client_max_body_mb: 64,
        current_release: 1,
        redis_db: null,
        backup_schedule: 'off',
        backup_keep: 7,
      }
      db.apps.push(a)
      db.env[a.id] = []
      db.files[a.id] = { [`htdocs/${domains[0]}`]: kind === 'rust' ? { 'README.txt': 'cargo build --release' } : kind === 'node' ? { 'server.js': '// node' } : kind === 'java' ? { 'App.java': '// java' } : { 'index.html': '<h1>hi</h1>' } }
      return json(route, 201, { app: a, deployment_id: null, site_user: user, generated_password: body.password ? null : 'Gen3ratedPassw0rd' })
    }

    // ── apps ──
    if (path === '/apps') {
      const pid = Number(url.searchParams.get('project_id'))
      return json(
        route,
        200,
        db.apps.filter((a) => !pid || a.project_id === pid),
      )
    }
    m = path.match(/^\/apps\/(\d+)\/runtime$/)
    if (m && method === 'PUT') {
      const a = db.apps.find((x) => x.id === Number(m[1]))
      a.runtime_version = body.version ?? null
      return json(route, 200, a)
    }

    // ── site accounts ──
    m = path.match(/^\/apps\/(\d+)\/accounts(?:\/(\d+)(\/password)?)?$/)
    if (m) {
      const a = db.apps.find((x) => x.id === Number(m[1]))
      if (!a?.site_user) return json(route, 400, { error: 'bad_request', message: '파일 기반 사이트에서만 쓸 수 있습니다' })
      if (!db.accounts.some((x) => x.app_id === a.id && x.is_primary))
        db.accounts.unshift({ id: id(), app_id: a.id, username: a.site_user, is_primary: true, access: 'ssh', enabled: true, key_count: 0, note: null, created_at: now() })
      const mine = () => db.accounts.filter((x) => x.app_id === a.id)
      if (!m[2] && method === 'GET') return json(route, 200, { accounts: mine(), site_user: a.site_user, site_root: a.site_root })
      if (!m[2] && method === 'POST') {
        if (!/^[a-z][a-z0-9-]{2,31}$/.test(body.username ?? '')) return json(route, 400, { error: 'bad_request', message: '계정 이름 형식이 올바르지 않습니다' })
        if (db.accounts.some((x) => x.username === body.username)) return json(route, 409, { error: 'conflict', message: '이미 존재하는 값입니다' })
        const acc = {
          id: id(),
          app_id: a.id,
          username: body.username,
          is_primary: false,
          access: body.access || 'sftp',
          enabled: true,
          key_count: (body.ssh_keys || '').split('\n').filter(Boolean).length,
          note: body.note ?? null,
          created_at: now(),
        }
        db.accounts.push(acc)
        return json(route, 201, { account: acc, password: body.password || (body.ssh_keys ? null : 'AutoGen3rated-pw-01') })
      }
      const acc = mine().find((x) => x.id === Number(m[2]))
      if (!acc) return json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
      if (m[3]) {
        if (body.password && body.password.length < 10) return json(route, 400, { error: 'bad_request', message: '비밀번호는 10자 이상이어야 합니다' })
        return json(route, 200, { ok: true, password: body.password || 'AutoGen3rated-pw-02' })
      }
      if (method === 'PUT') {
        for (const k of ['access', 'enabled', 'note']) if (body[k] !== undefined) acc[k] = body[k]
        return json(route, 200, acc)
      }
      if (method === 'DELETE') {
        if (acc.is_primary) return json(route, 400, { error: 'bad_request', message: '기본 계정은 삭제할 수 없습니다' })
        db.accounts = db.accounts.filter((x) => x !== acc)
        return json(route, 204)
      }
    }
    m = path.match(/^\/apps\/(\d+)\/(files\/content|files\/op|files\/upload|ssl\/custom|ssl\/letsencrypt|ssl\/force|site-user\/password)$/)
    if (m) {
      const a = db.apps.find((x) => x.id === Number(m[1]))
      const tree = (db.files[a.id] ||= {})
      const split = (p) => [p.slice(0, p.lastIndexOf('/')), p.slice(p.lastIndexOf('/') + 1)]
      if (m[2] === 'files/content' && method === 'GET') {
        const [d, n] = split(url.searchParams.get('path'))
        const c = tree[d]?.[n]
        return c == null ? json(route, 400, { message: '없는 경로입니다' }) : json(route, 200, { path: url.searchParams.get('path'), content: c, mode: '0644' })
      }
      if (m[2] === 'files/content' && method === 'PUT') {
        const [d, n] = split(body.path)
        ;(tree[d] ||= {})[n] = body.content
        return json(route, 200, { ok: true, bytes: String(body.content.length) })
      }
      if (m[2] === 'files/upload') {
        const [d, n] = split(url.searchParams.get('path'))
        ;(tree[d] ||= {})[n] = req.postData() || ''
        return json(route, 200, { ok: true, bytes: (req.postData() || '').length })
      }
      if (m[2] === 'files/op') {
        if (body.op === 'mkdir') tree[body.path] = {}
        if (body.op === 'rm') {
          const [d, n] = split(body.path)
          delete tree[d]?.[n]
          delete tree[body.path]
        }
        return json(route, 200, { ok: true })
      }
      if (m[2] === 'ssl/custom') {
        if (!body.certificate.includes('BEGIN CERTIFICATE')) return json(route, 400, { message: 'PEM 형식의 인증서와 개인키를 붙여넣으세요' })
        Object.assign(a, { ssl_mode: 'custom', force_https: body.force_https })
        return json(route, 200, { ok: true })
      }
      if (m[2] === 'ssl/letsencrypt') return json(route, 400, { message: "Let's Encrypt 발급 실패 — 도메인 DNS 가 이 서버를 가리키는지 확인하세요" })
      if (m[2] === 'site-user/password') return body.password.length < 10 ? json(route, 400, { message: '비밀번호는 10자 이상이어야 합니다' }) : json(route, 200, { ok: true })
      return json(route, 200, { ok: true })
    }
    m = path.match(/^\/apps\/(\d+)(\/[\w-]+)?$/)
    if (m) {
      const a = db.apps.find((x) => x.id === Number(m[1]))
      if (!a) return json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
      const sub = m[2]
      if (!sub && method === 'GET') return json(route, 200, a)
      if (!sub && method === 'PUT') {
        Object.assign(a, body, { slug: a.slug, kind: a.kind })
        return json(route, 200, a)
      }
      const managed = () => [
        ...db.dbs
          .filter((d) => d.app_id === a.id)
          .map((d) => ({ key: d.env_key, value: `mysql://${d.username}:secretpw@127.0.0.1:3306/${d.name}`, source: `MariaDB · ${d.name}` })),
        ...(a.redis_db != null ? [{ key: 'REDIS_URL', value: `redis://:pw@127.0.0.1:6379/${a.redis_db}`, source: `Redis · DB ${a.redis_db}` }] : []),
      ]
      if (sub === '/registry') {
        if (method === 'PUT' && body.password === 'wrong') return json(route, 400, { error: 'bad_request', message: 'ghcr.io 로그인 실패' })
        a.registry_login = method === 'PUT' ? `ghcr.io ${body.username}` : null
        return json(route, 200, a)
      }
      if (sub === '/files') {
        const dir = url.searchParams.get('path') || ''
        const tree = db.files[a.id] || {}
        const entries = Object.entries(tree[dir] || {}).map(([name, content]) => ({ name, kind: 'file', size: content.length, mode: '0644', mtime: 1792100000 }))
        for (const k of Object.keys(tree))
          if (k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/'))
            entries.unshift({ name: k.slice(dir.length + 1), kind: 'dir', size: 0, mode: '0750', mtime: 1792100000 })
        return json(route, 200, { path: dir, entries, root: `htdocs/${a.domains.split(' ')[0]}`, user: a.site_user })
      }
      if (sub === '/content' || sub === '/files-content') return json(route, 404, {})
      if (sub === '/ssl' && method === 'GET')
        return json(route, 200, {
          mode: a.ssl_mode,
          force_https: a.force_https,
          certificates: a.ssl_mode === 'none' ? [] : [{ path: 'x', not_after: 'Jan 14 00:00:00 2027 GMT', issuer: 'CN = Test CA', domains: a.domains.split(' ') }],
          edge_mode: 'direct',
          domains: a.domains.split(' '),
        })
      if (sub === '/env' && method === 'GET') return json(route, 200, { vars: db.env[a.id], managed: managed() })
      if (sub === '/databases' && method === 'GET')
        return json(route, 200, {
          databases: db.dbs.filter((d) => d.app_id === a.id).map((d) => ({ ...d, url: `mysql://${d.username}:secretpw@127.0.0.1:3306/${d.name}` })),
          redis: a.redis_db != null ? { db: a.redis_db, url: `redis://:pw@127.0.0.1:6379/${a.redis_db}`, keys: 0 } : null,
          suggested_name: a.slug.replace(/-/g, '_'),
        })
      if (sub === '/databases' && method === 'POST') {
        const name = body.name || a.slug.replace(/-/g, '_')
        if (db.dbs.some((d) => d.name === name)) return json(route, 409, { error: 'conflict', message: '이미 사용 중인 DB 이름입니다' })
        const d = { id: id(), app_id: a.id, name, username: body.username || name, env_key: body.env_key || 'DATABASE_URL', created_at: now() }
        db.dbs.push(d)
        return json(route, 201, d)
      }
      if (sub === '/redis' && method === 'POST') {
        a.redis_db = 4
        return json(route, 200, { db: 4 })
      }
      if (sub === '/backups' && method === 'POST') {
        const stamp = '20261013-030000'
        for (const d of db.dbs.filter((x) => x.app_id === a.id))
          db.backups.unshift({
            id: id(),
            app_id: a.id,
            app_name: a.name,
            app_slug: a.slug,
            kind: 'db',
            target: d.name,
            file: `${stamp}-db-${d.name}.sql.gz`,
            size_bytes: 20480,
            status: 'success',
            error: null,
            trigger_by: 'manual',
            created_at: now(),
            finished_at: now(),
          })
        db.backups.unshift({
          id: id(),
          app_id: a.id,
          app_name: a.name,
          app_slug: a.slug,
          kind: 'data',
          target: 'data',
          file: `${stamp}-data.tar.gz`,
          size_bytes: 1024,
          status: 'success',
          error: null,
          trigger_by: 'manual',
          created_at: now(),
          finished_at: now(),
        })
        return json(route, 202, { backup_ids: [] })
      }
      if (sub === '/cron' && method === 'GET')
        return json(
          route,
          200,
          db.crons.filter((c) => c.app_id === a.id),
        )
      if (sub === '/cron' && method === 'POST') {
        if (/[;$`]/.test(body.schedule)) return json(route, 400, { error: 'bad_request', message: '일정 형식이 올바르지 않습니다' })
        const c = { id: id(), app_id: a.id, ...body, unit: `rpanel-cron-${a.slug}-x`, status: null }
        db.crons.push(c)
        return json(route, 201, { id: c.id })
      }
      if (sub === '/nginx-logs')
        return json(route, 200, {
          kind: 'access',
          lines: ['203.0.113.5 - - [13/Oct/2026:11:00:00 +0900] "GET / HTTP/1.1" 200 512 "-" "Mozilla"'],
          stats: {
            total: 4,
            by_class: { '2xx': 3, '5xx': 1 },
            top_paths: [
              ['/', 3],
              ['/api', 1],
            ],
            top_ips: [['203.0.113.5', 4]],
            bytes: 2048,
          },
        })
      if (sub === '/env' && method === 'PUT') {
        const bad = body.vars.find((v) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.key))
        if (bad) return json(route, 400, { error: 'bad_request', message: `환경변수 이름이 올바르지 않습니다: ${bad.key}` })
        db.env[a.id] = [...body.vars].sort((x, y) => x.key.localeCompare(y.key))
        return json(route, 200, { vars: db.env[a.id] })
      }
      if (sub === '/service' && method === 'GET') return json(route, 200, { active: a.svc ?? (a.current_release ? 'active' : 'inactive'), unit: `rpanel-app-${a.slug}.service` })
      if (sub === '/service' && method === 'POST') {
        a.svc = body.action === 'stop' ? 'inactive' : 'active'
        a.status = body.action === 'stop' ? 'stopped' : 'running'
        return json(route, 200, { ok: true })
      }
      if (sub === '/deploy-key' && method === 'GET') return json(route, 200, { public_key: null })
      if (sub === '/deploy-key' && method === 'POST') return json(route, 200, { public_key: `ssh-ed25519 AAAAC3NzaTEST rpanel-${a.slug}` })
      if (sub === '/webhook') return json(route, 200, { path: `/api/hooks/${a.slug}`, token: 'hooktoken123', branch: a.git_branch })
      if (sub === '/deployments') return json(route, 200, db.deployments.filter((d) => d.app_id === a.id).reverse())
      if (sub === '/deploy' && method === 'POST') {
        const d = {
          id: id(),
          app_id: a.id,
          status: 'running',
          triggered_by: 1,
          commit_sha: null,
          error: null,
          started_at: now(),
          finished_at: null,
          created_at: now(),
        }
        db.deployments.push(d)
        return json(route, 202, { deployment_id: d.id })
      }
    }
    if (path === '/backups') {
      const appId = Number(url.searchParams.get('app_id'))
      return json(
        route,
        200,
        db.backups.filter((b) => !appId || b.app_id === appId),
      )
    }
    if (path === '/cron/preview') return json(route, 200, { valid: !/[;$`]/.test(body.schedule), next: 'Wed 2026-10-14 03:00:00 KST', error: '일정 형식이 올바르지 않습니다' })
    if (path === '/sites')
      return json(
        route,
        200,
        db.apps
          .filter((a) => a.domains)
          .flatMap((a) =>
            a.domains.split(' ').map((d, i) => ({
              domain: d,
              app_id: a.id,
              app_name: a.name,
              app_slug: a.slug,
              kind: a.kind,
              source: a.source ?? 'git',
              site_user: a.site_user ?? null,
              app_status: a.status,
              project_id: a.project_id,
              http_status: i === 0 ? 200 : 502,
              latency_ms: i === 0 ? 12 : null,
              error: i === 0 ? null : 'Bad Gateway',
              last_deploy_status: null,
              last_deploy_at: null,
            })),
          ),
      )
    // ── 데이터베이스 · 계정 ──
    const dbUrl = (name, user, pw = 'secretpw') => `mysql://${user}:${pw}@127.0.0.1:3306/${name}`
    const redisUrl = (u) => `redis://${u.username}:${u.password}@127.0.0.1:6379/${u.db_index}`
    const pw = () => 'Gen' + Math.random().toString(36).slice(2, 14) + 'x9'
    // 서버와 같은 비밀번호 규칙
    const badPw = (p) => p != null && !/^[A-Za-z0-9_.~-]{10,64}$/.test(p)
    const pwErr = (route) => json(route, 400, { error: 'bad_request', message: '비밀번호는 영문·숫자·_.~- 10~64자로 입력하세요 (비워 두면 자동 생성)' })
    if (path === '/databases' && method === 'GET')
      return json(route, 200, {
        databases: db.dbs.map((d) => ({
          ...d,
          app_id: d.app_id ?? null,
          app_name: db.apps.find((a) => a.id === d.app_id)?.name ?? null,
          users: [
            { id: null, username: d.username, privileges: 'all', primary: true, url: dbUrl(d.name, d.username, d.password) },
            ...db.dbUsers.filter((u) => u.database_id === d.id).map((u) => ({ ...u, primary: false, url: dbUrl(d.name, u.username, u.password) })),
          ],
        })),
        redis: db.apps.filter((a) => a.redis_db != null).map((a) => ({ app_id: a.id, app_name: a.name, app_slug: a.slug, db: a.redis_db, keys: 0 })),
        redis_users: db.redisUsers.map((u) => ({ ...u, password: undefined, url: redisUrl(u) })),
        redis_range: [4, 15],
        panel_redis_db: 10,
      })
    if (path === '/databases' && method === 'POST') {
      if (!/^[a-z][a-z0-9_]{1,63}$/.test(body.name || '')) return json(route, 400, { error: 'bad_request', message: 'DB 이름은 소문자로 시작하는 소문자·숫자·_ 2~64자여야 합니다' })
      if (db.dbs.some((d) => d.name === body.name)) return json(route, 409, { error: 'conflict', message: '이미 사용 중인 DB 이름입니다' })
      if (badPw(body.password)) return pwErr(route)
      const d = { id: id(), app_id: body.app_id ?? null, name: body.name, username: body.username || body.name, env_key: body.env_key || 'DATABASE_URL', created_at: now(), password: body.password || pw() }
      db.dbs.push(d)
      return json(route, 201, { ...d, url: dbUrl(d.name, d.username, d.password) })
    }
    m = path.match(/^\/databases\/(\d+)(\/.*)?$/)
    if (m) {
      const d = db.dbs.find((x) => x.id === Number(m[1]))
      if (!d) return json(route, 404, { error: 'not_found', message: '찾을 수 없습니다' })
      const sub = m[2] || ''
      if (!sub && method === 'PUT') {
        Object.assign(d, { app_id: body.app_id, env_key: body.env_key || d.env_key })
        return json(route, 200, { ok: true })
      }
      if (!sub && method === 'DELETE') {
        db.dbs = db.dbs.filter((x) => x !== d)
        db.dbUsers = db.dbUsers.filter((u) => u.database_id !== d.id)
        return json(route, 204)
      }
      if (sub === '/password') {
        if (badPw(body?.password)) return pwErr(route)
        d.password = body?.password || 'NewPrimary123'
        return json(route, 200, { ok: true, password: d.password, url: dbUrl(d.name, d.username, d.password) })
      }
      if (sub === '/backups') {
        db.backups.unshift({
          id: id(),
          app_id: d.app_id,
          app_name: null,
          app_slug: null,
          database_id: d.id,
          kind: 'db',
          target: d.name,
          file: `20261013-030000-db-${d.name}.sql.gz`,
          size_bytes: 4096,
          status: 'success',
          error: null,
          trigger_by: 'manual',
          created_at: now(),
          finished_at: now(),
        })
        return json(route, 202, { backup_ids: [] })
      }
      if (sub === '/users' && method === 'POST') {
        if (!/^[a-z][a-z0-9_]{1,31}$/.test(body.username || ''))
          return json(route, 400, { error: 'bad_request', message: '사용자 이름은 소문자로 시작하는 소문자·숫자·_ 2~32자여야 합니다' })
        if ([...db.dbs.map((x) => x.username), ...db.dbUsers.map((u) => u.username)].includes(body.username))
          return json(route, 409, { error: 'conflict', message: `사용자 이름 ${body.username} 은(는) 이미 있습니다` })
        const u = { id: id(), database_id: d.id, username: body.username, privileges: body.privileges || 'all', password: body.password || pw(), created_at: now() }
        db.dbUsers.push(u)
        return json(route, 201, { ...u, url: dbUrl(d.name, u.username, u.password) })
      }
      const um = sub.match(/^\/users\/(\d+)(\/password)?$/)
      if (um) {
        const u = db.dbUsers.find((x) => x.id === Number(um[1]))
        if (um[2]) {
          if (badPw(body?.password)) return pwErr(route)
          u.password = body?.password || pw()
          return json(route, 200, { ok: true, password: u.password, url: dbUrl(d.name, u.username, u.password) })
        }
        db.dbUsers = db.dbUsers.filter((x) => x !== u)
        return json(route, 204)
      }
    }
    if (path === '/redis-users' && method === 'POST') {
      if (!/^[a-z][a-z0-9_-]{2,31}$/.test(body.username || '') || body.username === 'default')
        return json(route, 400, { error: 'bad_request', message: 'Redis 계정 이름은 소문자로 시작하는 소문자·숫자·_- 3~32자여야 합니다' })
      const u = {
        id: id(),
        username: body.username,
        password: body.password || pw(),
        key_pattern: body.key_pattern || `${body.username}:*`,
        readonly: !!body.readonly,
        db_index: body.db_index ?? 0,
        note: body.note || null,
        created_at: now(),
      }
      db.redisUsers.push(u)
      return json(route, 201, { id: u.id, username: u.username, password: u.password, url: redisUrl(u) })
    }
    m = path.match(/^\/redis-users\/(\d+)(\/password)?$/)
    if (m) {
      const u = db.redisUsers.find((x) => x.id === Number(m[1]))
      if (m[2]) {
        if (badPw(body?.password)) return pwErr(route)
        u.password = body?.password || pw()
        return json(route, 200, { ok: true, password: u.password, url: redisUrl(u) })
      }
      if (method === 'PUT') {
        Object.assign(u, { key_pattern: body.key_pattern || u.key_pattern, readonly: !!body.readonly, db_index: body.db_index, note: body.note || null })
        return json(route, 200, { ok: true, url: redisUrl(u) })
      }
      db.redisUsers = db.redisUsers.filter((x) => x !== u)
      return json(route, 204)
    }

    // ── 백업 예약 ──
    const pad = (n) => String(n).padStart(2, '0')
    const jobView = (j) => ({
      ...j,
      target_name:
        j.target === 'app' ? db.apps.find((a) => a.id === j.app_id)?.name : j.target === 'database' ? db.dbs.find((d) => d.id === j.database_id)?.name : '모든 앱·데이터베이스',
      next_run_at: j.enabled ? `2026-10-17T${pad(j.hour)}:${pad(j.minute)}:00Z` : null,
      last_status: db.backups.find((b) => b.job_id === j.id)?.status ?? null,
      backup_count: db.backups.filter((b) => b.job_id === j.id).length,
    })
    if (path === '/backup-jobs' && method === 'GET') {
      const appId = Number(url.searchParams.get('app_id'))
      return json(route, 200, { jobs: db.jobs.filter((j) => !appId || j.app_id === appId || j.target === 'all').map(jobView), timezone: '+09:00' })
    }
    if ((path === '/backup-jobs' && method === 'POST') || (/^\/backup-jobs\/\d+$/.test(path) && method === 'PUT')) {
      if (!['hourly', 'daily', 'weekly'].includes(body.schedule)) return json(route, 400, { error: 'bad_request', message: '주기는 hourly / daily / weekly 중 하나입니다' })
      if (body.target === 'app' && !body.app_id) return json(route, 400, { error: 'bad_request', message: '백업할 앱을 고르세요' })
      const name = body.name || (body.target === 'all' ? '전체 백업' : `${jobView({ ...body, id: 0 }).target_name} 백업`)
      if (method === 'POST') {
        const j = { id: id(), ...body, name, last_run_at: null, created_at: now() }
        db.jobs.push(j)
        return json(route, 201, jobView(j))
      }
      const j = db.jobs.find((x) => x.id === Number(path.split('/')[2]))
      Object.assign(j, body, { name })
      return json(route, 200, jobView(j))
    }
    m = path.match(/^\/backup-jobs\/(\d+)(\/run)?$/)
    if (m) {
      const j = db.jobs.find((x) => x.id === Number(m[1]))
      if (m[2]) {
        const apps = j.target === 'app' ? db.apps.filter((a) => a.id === j.app_id) : db.apps
        for (const a of apps)
          db.backups.unshift({
            id: id(),
            app_id: a.id,
            app_name: a.name,
            app_slug: a.slug,
            job_id: j.id,
            job_name: j.name,
            kind: 'data',
            target: 'data',
            file: '20261013-040000-data.tar.gz',
            size_bytes: 2048,
            status: 'success',
            error: null,
            trigger_by: 'manual',
            created_at: now(),
            finished_at: now(),
          })
        j.last_run_at = now()
        return json(route, 202, { started: apps.length })
      }
      if (body?.delete_files) db.backups = db.backups.filter((b) => b.job_id !== j.id)
      db.jobs = db.jobs.filter((x) => x !== j)
      return json(route, 204)
    }
    // ── DB 웹 관리 (MongoDB · Redis) ──
    m = path.match(/^\/dbweb\/mongo\/(\d+)(?:\/(collections)|\/c\/([\w.]+)(?:\/(insert|update|delete))?)?$/)
    if (m) {
      db.mongoDocs ??= { orders: [{ _id: { $oid: '65a000000000000000000001' }, item: '사과', qty: 3 }] }
      if (m[2]) {
        db.mongoDocs[body.name] = []
        return json(route, 200, { name: body.name })
      }
      if (m[3] && m[4]) {
        const list = db.mongoDocs[m[3]]
        if (m[4] === 'insert') {
          const _id = { $oid: String(Date.now()).padStart(24, '0') }
          list.unshift({ _id, ...body.doc })
          return json(route, 200, { inserted_id: _id })
        }
        const i = list.findIndex((d) => d._id.$oid === body.id.$oid)
        if (m[4] === 'update') list[i] = { _id: list[i]._id, ...body.doc }
        else list.splice(i, 1)
        return json(route, 200, m[4] === 'update' ? { matched: 1, modified: 1 } : { deleted: 1 })
      }
      if (m[3]) {
        let docs = db.mongoDocs[m[3]] ?? []
        const f = url.searchParams.get('filter')
        if (f) {
          let q
          try {
            q = JSON.parse(f)
          } catch {
            return json(route, 400, { error: 'bad_request', message: '필터 JSON 오류' })
          }
          docs = docs.filter((d) => Object.entries(q).every(([k, v]) => d[k] === v))
        }
        return json(route, 200, { collection: m[3], total: docs.length, page: 1, size: 20, docs })
      }
      return json(route, 200, {
        database: db.mongos.find((x) => x.id === Number(m[1]))?.name,
        collections: Object.entries(db.mongoDocs).map(([name, l]) => ({ name, count: l.length })),
      })
    }
    if (path === '/dbweb/redis')
      return json(route, 200, { databases: db.apps.filter((a) => a.redis_db != null).map((a) => ({ db: a.redis_db, app: a.name, keys: Object.keys(db.redisKeys ?? {}).length })) })
    m = path.match(/^\/dbweb\/redis\/(\d+)\/(keys|key|set|delete)$/)
    if (m) {
      db.redisKeys ??= { 'session:1': 'abc', 'cache:home': '<html>' }
      if (m[2] === 'keys') {
        const re = new RegExp('^' + (url.searchParams.get('pattern') || '*').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
        return json(route, 200, {
          db: Number(m[1]),
          cursor: 0,
          keys: Object.keys(db.redisKeys)
            .filter((k) => re.test(k))
            .map((k) => ({ key: k, type: 'string', ttl: null })),
        })
      }
      if (m[2] === 'key') {
        const k = url.searchParams.get('k')
        return k in db.redisKeys ? json(route, 200, { key: k, type: 'string', ttl: null, value: db.redisKeys[k] }) : json(route, 404, { message: '찾을 수 없습니다' })
      }
      if (m[2] === 'set') db.redisKeys[body.key] = body.value ?? ''
      else delete db.redisKeys[body.key]
      return json(route, 200, { ok: true })
    }
    // ── DB 서버 버전 ──
    if (path === '/db-engines')
      return json(route, 200, {
        engines: db.engines.map((e) => {
          const cur = e.list.findIndex((x) => x[0] === e.series)
          const userDbs =
            e.engine === 'mariadb' ? db.dbs.length : e.engine === 'mongodb' ? db.mongos.length : db.apps.filter((a) => a.redis_db != null).length + db.redisUsers.length
          return {
            user_dbs: userDbs,
            engine: e.engine,
            label: e.label,
            installed: e.installed,
            version: e.version,
            series: e.series,
            job: e.job,
            last: null,
            versions: e.list.map(([v, note], i) => ({
              version: v,
              note,
              current: i === cur,
              available: i !== cur && userDbs === 0,
              direction: i === cur ? null : i > cur ? 'up' : 'down',
              reason: i === cur ? '이미 이 버전입니다' : userDbs ? `만든 데이터베이스가 ${userDbs}개 있어 버전을 바꿀 수 없습니다` : null,
            })),
          }
        }),
      })
    m = path.match(/^\/db-engines\/(\w+)$/)
    if (m) {
      const e = db.engines.find((x) => x.engine === m[1])
      if (!e) return json(route, 404, { message: '찾을 수 없습니다' })
      const ti = e.list.findIndex((x) => x[0] === body.version)
      if (ti < 0 || ti === e.list.findIndex((x) => x[0] === e.series)) return json(route, 400, { error: 'bad_request', message: '고를 수 없는 버전입니다' })
      if (e.engine === 'mariadb' && db.dbs.length) return json(route, 409, { error: 'conflict', message: '만든 데이터베이스가 있어 버전을 바꿀 수 없습니다' })
      e.job = {
        engine: e.engine,
        target: body.version,
        status: 'done',
        log: `▶ 전체 백업\n▶ ${e.label} ${body.version} 설치\nOK ${body.version}.1`,
        started_at: now(),
        finished_at: now(),
      }
      e.series = body.version
      e.version = body.version + '.1'
      return json(route, 202, { engine: e.engine, target: body.version, status: 'running' })
    }
    // ── 저장 위치 ──
    if (path === '/system/storage') {
      db.storage ??= { backups: null, projects: null }
      const item = (kind) => ({
        kind,
        label: kind === 'backups' ? '백업' : '프로젝트 파일',
        path: db.storage[kind] ?? (kind === 'backups' ? '/var/lib/rpanel/backups' : '/var/lib/rpanel'),
        custom: db.storage[kind] != null,
        default_path: kind === 'backups' ? '/var/lib/rpanel/backups' : '/var/lib/rpanel',
        total_bytes: 100e9,
        free_bytes: 40e9,
      })
      return json(route, 200, { items: [item('backups'), item('projects')], job: db.storageJob ?? null, last: null, busy: null })
    }
    m = path.match(/^\/system\/storage\/(backups|projects)$/)
    if (m && method === 'PUT') {
      const p = (body.path || '').trim()
      if (p && (!p.startsWith('/') || /^\/(etc|var|usr|home|tmp)(\/|$)/.test(p))) return json(route, 400, { error: 'bad_request', message: '시스템 폴더 안은 쓸 수 없습니다' })
      db.storage[m[1]] = p || null
      db.storageJob = { kind: m[1], target: p, status: 'done', log: `▶ 복사: … → ${p || 'default'}\n✔ ${p || '기본'}`, started_at: now(), finished_at: now() }
      return json(route, 202, { kind: m[1], target: p, status: 'running' })
    }
    // ── 패널 접속 IP ──
    if (path === '/system/panel-access') {
      if (method === 'PUT') {
        const allow = (body.allow || []).map((x) => x.trim()).filter(Boolean)
        if (allow.some((x) => !/^[0-9a-f.:/]+$/i.test(x))) return json(route, 400, { error: 'bad_request', message: 'IP 형식이 올바르지 않습니다' })
        if (allow.length && !allow.includes('203.0.113.9')) return json(route, 400, { error: 'bad_request', message: '지금 접속한 IP 203.0.113.9 가 목록에 없습니다' })
        db.panelAllow = allow
      }
      return json(route, 200, { allow: db.panelAllow, my_ip: '203.0.113.9', restricted: db.panelAllow.length > 0 })
    }
    // ── MongoDB ──
    const mongoUrl = (d) => `mongodb://${d.username}:${d.password || 'pw'}@127.0.0.1:27017/${d.name}?authSource=${d.name}`
    if (path === '/mongo' && method === 'GET')
      return json(route, 200, {
        configured: true,
        available: true,
        version: '8.0.4',
        error: null,
        databases: db.mongos.map((d) => ({ ...d, app_name: db.apps.find((a) => a.id === d.app_id)?.name ?? null, url: mongoUrl(d), size_bytes: 8192, users: [] })),
      })
    if (path === '/mongo' && method === 'POST') {
      if (!/^[a-z][a-z0-9_]{1,62}$/.test(body.name || '')) return json(route, 400, { error: 'bad_request', message: 'DB 이름 형식 오류' })
      if (db.mongos.some((d) => d.name === body.name)) return json(route, 409, { error: 'conflict', message: '이미 있는 이름입니다' })
      if (body.password != null && !/^[A-Za-z0-9_.~-]{10,64}$/.test(body.password)) return json(route, 400, { error: 'bad_request', message: '비밀번호 형식 오류' })
      const d = { id: id(), app_id: body.app_id ?? null, name: body.name, username: body.username || body.name, env_key: body.env_key || 'MONGODB_URL', created_at: now(), password: body.password || 'AutoMongo-pw-1' }
      db.mongos.push(d)
      return json(route, 201, { database: d, url: mongoUrl(d), password: d.password })
    }
    m = path.match(/^\/mongo\/(\d+)\/password$/)
    if (m && method === 'POST') {
      const d = db.mongos.find((x) => x.id === Number(m[1]))
      if (body?.password != null && !/^[A-Za-z0-9_.~-]{10,64}$/.test(body.password)) return json(route, 400, { error: 'bad_request', message: '비밀번호 형식 오류' })
      d.password = body?.password || 'AutoMongo-pw-2'
      return json(route, 200, { url: mongoUrl(d), password: d.password })
    }
    m = path.match(/^\/mongo\/(\d+)$/)
    if (m && method === 'DELETE') {
      db.mongos = db.mongos.filter((d) => d.id !== Number(m[1]))
      return json(route, 204)
    }
    // ── 패널 도메인 ──
    if (path === '/system/panel-domain') {
      if (method === 'PUT') {
        if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(body.domain)) return json(route, 400, { error: 'bad_request', message: '도메인 형식이 올바르지 않습니다 (예: panel.example.com)' })
        db.panelDomain = body.domain
      }
      if (method === 'DELETE') {
        db.panelDomain = null
        return json(route, 204)
      }
      return json(route, 200, { domain: db.panelDomain, email: null, url: db.panelDomain ? `https://${db.panelDomain}` : null })
    }
    // ── DB 웹 관리 ──
    const w = db.dbweb
    const dbwebTables = () => ({ database: 'example_api', user: 'example_api', tables: [{ name: 'orders', type: 'BASE TABLE', rows: w.rows.length, size: 16384 }] })
    const dbwebBrowse = () => ({
      table: 'orders',
      columns: [
        { name: 'id', type: 'int(10) unsigned', nullable: false, key: 'PRI', default: null, extra: 'auto_increment', comment: '' },
        { name: 'name', type: 'varchar(40)', nullable: false, key: '', default: null, extra: '', comment: '' },
        { name: 'price', type: 'decimal(10,2)', nullable: true, key: '', default: null, extra: '', comment: '' },
      ],
      primary_key: ['id'],
      rows: w.rows,
      total: w.rows.length,
      page: 1,
      size: 50,
      order: 'id',
      desc: false,
    })
    const dbwebRow = (op) => {
      if (op === 'insert') w.rows.push([w.next++, body.values.name ?? '', body.values.price ?? null])
      if (op === 'update') {
        const r = w.rows.find((x) => x[0] === body.key.id)
        if (r) Object.entries(body.values).forEach(([k, v]) => (r[w.columns.indexOf(k)] = v))
      }
      if (op === 'delete') w.rows = w.rows.filter((x) => x[0] !== body.key.id)
      return { affected: 1, last_insert_id: w.next - 1 }
    }
    const dbwebQuery = () =>
      /^select/i.test(body.sql.trim())
        ? { columns: w.columns, rows: w.rows, affected: 0, truncated: false, elapsed_ms: 2 }
        : /^(update|delete|insert)/i.test(body.sql.trim())
          ? { columns: [], rows: [], affected: 1, truncated: false, elapsed_ms: 3 }
          : { error: "You have an error in your SQL syntax; check the manual near 'oops'", elapsed_ms: 1 }
    m = path.match(/^\/dbweb\/(?:admin\/\d+|s\/[\w]+)(?:\/(query)|\/table\/(\w+)(?:\/(insert|update|delete))?)?$/)
    if (m && path.startsWith('/dbweb/s/') && !db.dbSessions[req.headers()['x-db-token']]) return json(route, 401, { error: 'unauthorized', message: '인증이 필요합니다' })
    if (m) {
      if (m[1]) return json(route, 200, dbwebQuery())
      if (m[3]) return json(route, 200, dbwebRow(m[3]))
      if (m[2]) return json(route, 200, dbwebBrowse())
      return json(route, 200, dbwebTables())
    }
    if (path === '/dbweb/login') {
      if (body.username !== 'example_api' || body.password !== 'secretpw')
        return json(route, 400, { error: 'bad_request', message: '계정 이름 또는 비밀번호가 올바르지 않습니다' })
      const tok = 'ab'.repeat(24)
      db.dbSessions[tok] = true
      return json(route, 200, { token: tok, username: body.username, databases: ['example_api'] })
    }
    if (path === '/dbweb/logout') {
      delete db.dbSessions[req.headers()['x-db-token']]
      return json(route, 204)
    }
    m = path.match(/^\/deployments\/(\d+)\/cancel$/)
    if (m && method === 'POST') {
      const d = db.deployments.find((x) => x.id === Number(m[1]))
      if (!d || !['queued', 'running'].includes(d.status)) return json(route, 409, { error: 'conflict', message: '이미 끝난 배포입니다' })
      d.status = 'cancelled'
      d.finished_at = now()
      const a = db.apps.find((x) => x.id === d.app_id)
      if (a?.status === 'deploying') a.status = a.current_release ? 'running' : 'failed'
      return json(route, 200, { ok: true })
    }
    m = path.match(/^\/deployments\/(\d+)$/)
    if (m) {
      const d = db.deployments.find((x) => x.id === Number(m[1]))
      const a = db.apps.find((x) => x.id === d?.app_id)
      return d ? json(route, 200, { ...d, log: null, app_name: a.name, app_slug: a.slug }) : json(route, 404, { message: '찾을 수 없습니다' })
    }
    return json(route, 404, { error: 'not_found', message: `mock: ${method} ${path}` })
  }

  /** 배포 로그 WebSocket: 줄을 보내고 성공 상태로 종료 */
  function handleWs(ws) {
    // 웹 터미널: 프롬프트를 보내고, 받은 입력을 되돌려 줌 (exit 이면 종료)
    if (ws.url().includes('/ws/terminal')) {
      const target = db.terminal.opened[db.terminal.opened.length - 1] ?? {}
      const enc = new TextEncoder()
      const prompt = target.kind === 'root' ? 'root@server:~# ' : 'site@server:~$ '
      ws.send(Buffer.from(enc.encode(`mock shell ready\r\n${prompt}`)))
      let line = ''
      ws.onMessage((m) => {
        if (typeof m === 'string') {
          try {
            const c = JSON.parse(m)
            if (c.type === 'resize') db.terminal.size = [c.cols, c.rows]
          } catch {
            /* 무시 */
          }
          return
        }
        const text = Buffer.from(m).toString('utf8')
        for (const ch of text) {
          if (ch === '\r') {
            if (line === 'exit') {
              ws.send(Buffer.from(enc.encode('\r\nlogout\r\n')))
              ws.send(JSON.stringify({ type: 'exit', code: 0 }))
              ws.close()
              return
            }
            ws.send(Buffer.from(enc.encode(`\r\nyou typed: ${line}\r\n${prompt}`)))
            line = ''
          } else {
            line += ch
            ws.send(Buffer.from(enc.encode(ch)))
          }
        }
      })
      return
    }
    const m = ws.url().match(/\/ws\/deployments\/(\d+)/)
    if (m) {
      const d = db.deployments.find((x) => x.id === Number(m[1]))
      // hold: 끝나지 않고 계속 진행 중인 배포 (중지 버튼 시험용)
      if (d?.hold) return
      const lines = [
        'Rpanel 배포 #' + m[1],
        '▶ 소스 가져오기',
        '$ git clone --depth 1 --branch main -- ssh://git@192.0.2.10:2222/team/backend.git /var/lib/rpanel/builds/x/repo',
        '▶ 빌드',
        '$ bash -c cargo build --release',
        '   Compiling hello-api v0.1.0',
        '▶ 헬스체크',
        'GET /api/health → 200 (1회차)',
        '✔ 배포 완료 (0000000d)',
      ]
      let i = 0
      const timer = setInterval(() => {
        if (i < lines.length) {
          // 중복 전송(재연결 백로그 시뮬레이션)도 섞어서 seq 중복 제거를 검증
          ws.send(JSON.stringify({ type: 'line', seq: i + 1, text: lines[i] }))
          if (i === 2) ws.send(JSON.stringify({ type: 'line', seq: 2, text: lines[1] }))
          i++
        } else {
          clearInterval(timer)
          if (d) {
            d.status = 'success'
            d.commit_sha = '0000000dryrun'
            d.finished_at = new Date().toISOString()
            const a = db.apps.find((x) => x.id === d.app_id)
            a.status = 'running'
            a.current_release = d.id
            a.current_commit = d.commit_sha
          }
          ws.send(JSON.stringify({ type: 'status', status: 'success' }))
          ws.close()
        }
      }, 40)
      return
    }
    if (ws.url().includes('/ws/metrics')) {
      const send = () =>
        ws.send(
          JSON.stringify({
            type: 'metrics',
            data: {
              ts: Date.now(),
              cpu_percent: 23.5,
              cpu_per_core: [20, 27],
              mem_total: 16 * 1024 ** 3,
              mem_used: 6 * 1024 ** 3,
              swap_total: 0,
              swap_used: 0,
              load: [0.42, 0.38, 0.3],
              uptime: 93784,
              disks: [{ mount: '/', total: 200 * 1024 ** 3, used: 41 * 1024 ** 3 }],
            },
          }),
        )
      send()
      const t = setInterval(send, 500)
      ws.onClose(() => clearInterval(t))
    }
  }

  return {
    db,
    async install(page) {
      await page.route('**/api/**', handle)
      await page.routeWebSocket(/\/api\/ws\//, handleWs)
    },
  }
}
