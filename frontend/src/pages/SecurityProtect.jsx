// 보안 › fail2ban · 자동 업데이트 · 바이러스 검사, 로그인 보안 › 접속자 IP
// 켜기 스위치를 누르면 서버에 없을 때 자동으로 설치하고 바로 씁니다 (설치에 1~3분 걸릴 수 있음).
import { useEffect, useState } from 'react'
import { confirmDialog } from '../components/Dialog'
import RebootButton from '../components/RebootButton'
import { ErrorBox, Field, Loading, Modal, RefreshButton, Section } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { t } from '../i18n'
import { get, post, put } from '../lib/api'
import { ago, dateTime } from '../lib/format'
import { useFetch, useInterval } from '../lib/useFetch'

const fromUnix = (s) => (s ? new Date(Number(s) * 1000).toISOString() : null)

/** 입력 → 저장 버튼까지 공통: 바쁨 · 오류 · 알림 */
function useAction(setData) {
  const toast = useToast()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const act = async (key, fn, done) => {
    setBusy(key)
    setError(null)
    try {
      const r = await fn()
      if (r) setData(r)
      if (done) toast.push(typeof done === 'function' ? done(r) : done, 'success')
      return r ?? true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, error, act }
}

function Switch({ label, checked, disabled, onChange, testid }) {
  return (
    <label className="flex items-center gap-2.5 text-sm">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testid} />
      <span>{label}</span>
    </label>
  )
}

function State({ on, children, testid }) {
  return (
    <span className={on ? 'text-signal' : 'text-ink-400'} data-testid={testid}>
      ● {children}
    </span>
  )
}

function Installing({ show, what }) {
  if (!show) return null
  return (
    <p className="text-sm text-sky-300" role="status">
      {t('{what} 설치·설정 중입니다. 1~3분쯤 걸릴 수 있습니다…', { what })}
    </p>
  )
}

// ───────────────────────── fail2ban ─────────────────────────

const BANTIMES = [
  [600, '10분'],
  [3600, '1시간'],
  [21600, '6시간'],
  [86400, '1일'],
  [604800, '1주일'],
]

export function Fail2banTab() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const d = useFetch(() => get('/security/fail2ban'), [])
  const { busy, error, act } = useAction(d.setData)
  const [form, setForm] = useState(null)
  const [banIp, setBanIp] = useState('')
  useEffect(() => {
    if (d.data && !form) setForm({ ...d.data.settings, ignoreText: d.data.settings.ignore.join('\n') })
  }, [d.data, form])

  if (d.loading || !form) return d.error ? <ErrorBox error={d.error} /> : <Loading />
  const f = d.data
  const on = f.installed && f.active
  const payload = (enabled) => ({
    enabled,
    bantime: Number(form.bantime),
    findtime: Number(form.findtime),
    maxretry: Number(form.maxretry),
    recidive: form.recidive,
    ignore: form.ignoreText.split(/[\s,]+/).filter(Boolean),
  })
  const toggle = async (next) => {
    if (!next && !(await confirmDialog(t('fail2ban 을 끌까요? SSH 무차별 대입 공격을 더 이상 막지 않습니다.'), { danger: true }))) return
    await act('toggle', () => put('/security/fail2ban', payload(next)), next ? t('fail2ban 을 켰습니다') : t('fail2ban 을 껐습니다'))
  }
  const bans = f.bans ?? []

  return (
    <div className="space-y-4">
      <Section
        title={t('fail2ban (SSH 무차별 대입 차단)')}
        desc={t('SSH 로그인을 여러 번 틀린 IP 를 방화벽에서 잠시 막습니다. 켜면 서버에 없을 때 자동으로 설치합니다.')}
        actions={<RefreshButton onClick={() => d.reload()} busy={d.refreshing} />}
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Switch label={t('fail2ban 사용')} checked={on} disabled={!admin || !!busy} onChange={toggle} testid="f2b-switch" />
          <State on={on} testid="f2b-state">
            {!f.installed ? t('설치되어 있지 않음') : f.active ? t('동작 중') : t('꺼짐')}
          </State>
          {f.version && <span className="text-xs text-ink-400">v{f.version}</span>}
          <span className="text-xs text-ink-400">{t('SSH 포트 {port}', { port: f.ssh_port || '22' })}</span>
        </div>
        <div className="mt-3 space-y-2">
          <Installing show={busy === 'toggle' && !f.installed} what="fail2ban" />
          <ErrorBox error={error} />
        </div>
      </Section>

      {on && (
        <div className="grid gap-4 md:grid-cols-2">
          {(f.jails ?? []).map((j) => (
            <div key={j.name} className="card p-4" data-testid={`jail-${j.name}`}>
              <p className="text-sm font-medium">{j.name === 'sshd' ? t('SSH 로그인 (sshd)') : t('반복 공격 IP (recidive · 모든 포트 1주일)')}</p>
              <p className="mt-2 flex gap-5 text-sm text-ink-300">
                <span>
                  {t('지금 차단')} <b className={j.banned ? 'text-fail' : ''}>{j.banned}</b>
                </span>
                <span>
                  {t('누적 차단')} <b>{j.banned_total}</b>
                </span>
                <span>
                  {t('누적 실패')} <b>{j.failed_total}</b>
                </span>
              </p>
            </div>
          ))}
        </div>
      )}

      {on && (
        <Section title={t('차단된 IP')}>
          {bans.length ? (
            <ul className="divide-y divide-ink-800" aria-label={t('차단된 IP')}>
              {bans.map((b) => (
                <li key={`${b.jail}-${b.ip}`} className="flex items-center gap-3 py-2 text-sm">
                  <span className="font-mono text-xs">{b.ip}</span>
                  <span className="text-xs text-ink-400">{b.jail}</span>
                  {admin && (
                    <button
                      className="btn-ghost ml-auto px-2.5 py-1 text-xs"
                      disabled={!!busy}
                      onClick={() => act(`unban-${b.ip}`, () => post('/security/fail2ban/unban', { ip: b.ip }), t('차단을 풀었습니다'))}
                    >
                      {t('해제')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-400">{t('지금 차단된 IP 가 없습니다')}</p>
          )}
          {admin && (
            <form
              className="mt-4 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                if (await act('ban', () => post('/security/fail2ban/ban', { jail: 'sshd', ip: banIp }), t('차단했습니다'))) setBanIp('')
              }}
            >
              <input
                className="input font-mono"
                required
                placeholder="198.51.100.7"
                aria-label={t('IP 직접 차단 (SSH)')}
                value={banIp}
                onChange={(e) => setBanIp(e.target.value)}
              />
              <button className="btn-danger shrink-0" disabled={!!busy}>
                {t('차단')}
              </button>
            </form>
          )}
        </Section>
      )}

      <Section title={t('차단 규칙')} desc={t('감시 시간 안에 허용 횟수만큼 틀리면 차단 시간 동안 막습니다.')}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            act('save', () => put('/security/fail2ban', payload(true)), t('fail2ban 설정을 저장했습니다'))
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('허용 실패 횟수')} htmlFor="f2b-retry">
              <input id="f2b-retry" type="number" min="1" max="100" className="input" value={form.maxretry} onChange={(e) => setForm({ ...form, maxretry: e.target.value })} />
            </Field>
            <Field label={t('감시 시간')} htmlFor="f2b-find">
              <select id="f2b-find" className="input" value={form.findtime} onChange={(e) => setForm({ ...form, findtime: Number(e.target.value) })}>
                {[
                  [300, '5분'],
                  [600, '10분'],
                  [1800, '30분'],
                  [3600, '1시간'],
                ].map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
                {![300, 600, 1800, 3600].includes(Number(form.findtime)) && <option value={form.findtime}>{t('{s}초', { s: form.findtime })}</option>}
              </select>
            </Field>
            <Field label={t('차단 시간')} htmlFor="f2b-ban">
              <select id="f2b-ban" className="input" value={form.bantime} onChange={(e) => setForm({ ...form, bantime: Number(e.target.value) })}>
                {BANTIMES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
                {!BANTIMES.some(([v]) => v === Number(form.bantime)) && <option value={form.bantime}>{t('{s}초', { s: form.bantime })}</option>}
              </select>
            </Field>
          </div>
          <Switch label={t('반복 공격 IP 는 1주일 동안 모든 포트 차단 (recidive)')} checked={form.recidive} onChange={(v) => setForm({ ...form, recidive: v })} />
          <Field label={t('차단하지 않을 IP · 대역 (한 줄에 하나)')} htmlFor="f2b-ignore">
            <textarea
              id="f2b-ignore"
              className="input min-h-20 font-mono text-xs"
              placeholder={'203.0.113.5\n10.0.0.0/24'}
              value={form.ignoreText}
              onChange={(e) => setForm({ ...form, ignoreText: e.target.value })}
            />
          </Field>
          {f.auto_ignore?.length > 0 && (
            <p className="text-xs text-ink-400">
              {t('자동으로 함께 넣는 IP (내 IP · 패널 접속 허용 IP · 앞단 프록시)')}: <span className="font-mono">{f.auto_ignore.join(', ')}</span>
            </p>
          )}
          {admin && (
            <button className="btn-primary" disabled={!!busy}>
              {on ? t('저장') : t('저장하고 켜기')}
            </button>
          )}
        </form>
      </Section>
    </div>
  )
}

// ───────────────────────── 자동 보안 업데이트 ─────────────────────────

export function UpdatesTab() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const d = useFetch(() => get('/security/updates'), [])
  const { busy, error, act } = useAction(d.setData)
  const [form, setForm] = useState(null)
  const [log, setLog] = useState(null)
  useEffect(() => {
    if (d.data && !form) setForm({ scope: d.data.scope, reboot: d.data.reboot, reboot_time: d.data.reboot_time, remove_unused: d.data.remove_unused || !d.data.managed })
  }, [d.data, form])
  const running = !!d.data?.running
  useInterval(
    async () => {
      await d.reload(true)
      if (log !== null) setLog((await get('/security/updates/log')).log)
    },
    4000,
    running,
  )

  if (d.loading || !form) return d.error ? <ErrorBox error={d.error} /> : <Loading />
  const u = d.data
  const on = u.installed && u.enabled
  const save = (enabled, msg) => act('save', () => put('/security/updates', { enabled, ...form }), msg)
  const showLog = async () => setLog((await get('/security/updates/log')).log || t('기록이 없습니다'))

  return (
    <div className="space-y-4">
      <Section
        title={t('자동 보안 업데이트')}
        desc={t('Ubuntu 의 보안 업데이트를 매일 자동으로 설치합니다 (unattended-upgrades). 켜면 서버에 없을 때 자동으로 설치합니다.')}
        actions={<RefreshButton onClick={() => d.reload()} busy={d.refreshing} />}
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Switch
            label={t('자동 보안 업데이트 사용')}
            checked={on}
            disabled={!admin || !!busy}
            testid="au-switch"
            onChange={async (next) => {
              if (!next && !(await confirmDialog(t('자동 보안 업데이트를 끌까요? 보안 패치를 직접 설치해야 합니다.'), { danger: true }))) return
              save(next, next ? t('자동 보안 업데이트를 켰습니다') : t('자동 보안 업데이트를 껐습니다'))
            }}
          />
          <State on={on} testid="au-state">
            {!u.installed ? t('설치되어 있지 않음') : u.enabled ? t('켜짐 · 매일 자동') : t('꺼짐')}
          </State>
        </div>
        <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-400">{t('받을 수 있는 업데이트')}</dt>
            <dd data-testid="au-pending">{u.pending == null ? '–' : t('{n}개 (보안 {s}개)', { n: u.pending, s: u.pending_security ?? 0 })}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('마지막 실행')}</dt>
            <dd title={u.last_run}>{u.last_run ? ago(new Date(u.last_run.replace(' ', 'T')).toISOString()) : '–'}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('서버 재시작')}</dt>
            <dd className={u.reboot_required ? 'text-warn' : ''}>{u.reboot_required ? t('필요함') : t('필요 없음')}</dd>
          </div>
        </dl>
        {u.reboot_required && u.reboot_pkgs.length > 0 && <p className="mt-2 text-xs text-warn">{t('재시작해야 적용되는 패키지: {pkgs}', { pkgs: u.reboot_pkgs.join(', ') })}</p>}
        {u.reboot_required && (
          <div className="mt-2">
            <RebootButton className="btn-danger px-3 py-1.5 text-xs" label={t('지금 서버 재시작')} />
          </div>
        )}
        {u.last_result && <p className="mt-2 font-mono text-xs break-words text-ink-400">{u.last_result}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {admin && u.installed && (
            <button
              className="btn-ghost"
              disabled={!!busy || running}
              onClick={() => act('run', () => post('/security/updates/run'), t('업데이트를 시작했습니다'))}
              data-testid="au-run"
            >
              {running ? t('업데이트 중…') : t('지금 업데이트')}
            </button>
          )}
          {u.installed && (
            <button className="btn-ghost" onClick={showLog}>
              {t('기록 보기')}
            </button>
          )}
        </div>
        <div className="mt-3 space-y-2">
          <Installing show={busy === 'save' && !u.installed} what="unattended-upgrades" />
          <ErrorBox error={error} />
        </div>
        {log !== null && <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-ink-950 p-3 font-mono text-xs whitespace-pre-wrap text-ink-300">{log}</pre>}
      </Section>

      <Section title={t('업데이트 설정')}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save(true, t('자동 업데이트 설정을 저장했습니다'))
          }}
        >
          <fieldset className="space-y-2 text-sm">
            <legend className="label">{t('설치할 업데이트')}</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="au-scope" checked={form.scope === 'security'} onChange={() => setForm({ ...form, scope: 'security' })} />
              <span>
                {t('보안 업데이트만 (권장)')}
                <span className="block text-xs text-ink-400">{t('보안 패치만 설치해 앱이 갑자기 바뀔 일이 거의 없습니다.')}</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="au-scope" checked={form.scope === 'all'} onChange={() => setForm({ ...form, scope: 'all' })} />
              <span>
                {t('보안 + 일반 업데이트')}
                <span className="block text-xs text-ink-400">{t('Ubuntu 패키지만 올립니다. MariaDB · MongoDB · Redis 버전은 DB 버전 메뉴에서 따로 바꿉니다.')}</span>
              </span>
            </label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Switch label={t('필요하면 서버 자동 재시작')} checked={form.reboot} onChange={(v) => setForm({ ...form, reboot: v })} />
            {form.reboot && (
              <input
                type="time"
                className="input w-32"
                aria-label={t('재시작 시각')}
                value={form.reboot_time}
                onChange={(e) => setForm({ ...form, reboot_time: e.target.value })}
              />
            )}
          </div>
          {form.reboot && <p className="text-xs text-ink-400">{t('커널처럼 재시작해야 적용되는 업데이트가 있을 때만 이 시각에 재시작합니다. 사이트가 1~2분 멈춥니다.')}</p>}
          <Switch label={t('쓰지 않게 된 패키지 자동 정리')} checked={form.remove_unused} onChange={(v) => setForm({ ...form, remove_unused: v })} />
          {admin && (
            <button className="btn-primary" disabled={!!busy}>
              {on ? t('저장') : t('저장하고 켜기')}
            </button>
          )}
        </form>
      </Section>
    </div>
  )
}

// ───────────────────────── 바이러스 검사 (ClamAV) ─────────────────────────

const SCAN_STATUS = {
  clean: ['text-signal', '깨끗함'],
  infected: ['text-fail', '감염 파일 발견'],
  error: ['text-warn', '오류'],
  cancelled: ['text-ink-400', '취소됨'],
  interrupted: ['text-warn', '중간에 끊김'],
  running: ['text-sky-300', '검사 중…'],
}

/** 검사 중 진행 상황: 파일 세기 → 서명 불러오기 → n / 전체 */
function ScanProgress({ p, started }) {
  const done = p?.done ?? 0
  const total = p?.total ?? null
  const pct = total ? Math.min(100, Math.floor((done / Math.max(total, 1)) * 100)) : null
  const secs = started ? Math.max(0, Math.floor(Date.now() / 1000 - started)) : 0
  const elapsed = secs >= 60 ? t('{m}분 {s}초', { m: Math.floor(secs / 60), s: secs % 60 }) : t('{s}초', { s: secs })
  const phase =
    total == null
      ? t('검사할 파일을 세는 중…')
      : done === 0
        ? t('바이러스 서명을 불러오는 중… (20~40초)')
        : t('파일 {done} / {total}개 검사함', { done: done.toLocaleString(), total: total.toLocaleString() })
  return (
    <div className="space-y-2" data-testid="av-progress">
      <div className="flex flex-wrap justify-between gap-2 text-xs text-ink-300">
        <span>{phase}</span>
        <span className="text-ink-400">
          {pct != null && done > 0 && `${pct}% · `}
          {t('지난 시간 {t}', { t: elapsed })}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-ink-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
        aria-label={t('검사 진행')}
      >
        <div
          className={`h-full rounded-full bg-sky-400 transition-all ${pct == null || done === 0 ? 'w-1/4 animate-pulse' : ''}`}
          style={pct != null && done > 0 ? { width: `${Math.max(2, pct)}%` } : undefined}
        />
      </div>
    </div>
  )
}

function ScanStatus({ status }) {
  const [cls, label] = SCAN_STATUS[status] ?? ['text-ink-400', status]
  return <span className={cls}>{t(label)}</span>
}

export function AntivirusTab() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const d = useFetch(() => get('/security/antivirus'), [])
  const { busy, error, act } = useAction(d.setData)
  const [target, setTarget] = useState('all')
  const [quick, setQuick] = useState(true)
  const [sched, setSched] = useState(null)
  useEffect(() => {
    if (d.data && !sched) setSched(d.data.schedule)
  }, [d.data, sched])
  const waiting = !!d.data && (d.data.running || (d.data.installed && !d.data.db_ready))
  useInterval(() => d.reload(true), d.data?.running ? 3000 : 15000, waiting)

  if (d.loading || !sched) return d.error ? <ErrorBox error={d.error} /> : <Loading />
  const v = d.data
  const lowMem = v.mem_mb > 0 && v.mem_mb + v.swap_mb < 2000
  const targetName = (s) => (s === 'all' ? t('전체 (모든 사이트 · 앱 · 임시 폴더)') : (v.sites.find((x) => x.slug === s)?.name ?? s))

  if (!v.installed)
    return (
      <Section title={t('바이러스 검사 (ClamAV)')} desc={t('사이트 파일에 숨은 웹셸 · 악성 코드를 찾습니다. 평소에는 메모리를 쓰지 않고, 검사할 때만 1GB 쯤 씁니다.')}>
        {lowMem && <p className="mb-3 text-sm text-warn">{t('메모리가 {mb}MB 라 검사할 때 부족할 수 있습니다 (2GB 이상 권장, 스왑 포함).', { mb: v.mem_mb + v.swap_mb })}</p>}
        <Installing show={busy === 'install'} what="ClamAV" />
        <ErrorBox error={error} />
        {admin && (
          <button
            className="btn-primary mt-3"
            disabled={!!busy}
            onClick={() => act('install', () => post('/security/antivirus/install'), t('ClamAV 를 설치했습니다. 바이러스 서명을 받는 중입니다.'))}
            data-testid="av-install"
          >
            {t('설치하고 사용하기')}
          </button>
        )}
      </Section>
    )

  const last = v.last
  const found = v.found ?? []
  const live = found.filter((x) => x.exists)

  return (
    <div className="space-y-4">
      <Section title={t('바이러스 검사 (ClamAV)')} actions={<RefreshButton onClick={() => d.reload()} busy={d.refreshing} />}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-400">{t('바이러스 서명')}</dt>
            <dd data-testid="av-db">
              {v.db_ready ? (
                <span title={dateTime(fromUnix(v.db_time))}>
                  {t('최신화')} {ago(fromUnix(v.db_time))}
                </span>
              ) : v.freshclam_error?.length ? (
                <span className="text-fail">{t('받지 못함')}</span>
              ) : (
                <span className="text-sky-300">{t('받는 중… (처음 몇 분)')}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('자동 서명 업데이트')}</dt>
            <dd className={v.freshclam ? 'text-signal' : 'text-warn'}>{v.freshclam ? t('동작 중') : t('꺼짐')}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('ClamAV 버전')}</dt>
            <dd>{v.version || '–'}</dd>
          </div>
        </dl>
        {lowMem && <p className="mt-3 text-xs text-warn">{t('메모리가 {mb}MB 라 검사할 때 부족할 수 있습니다 (2GB 이상 권장, 스왑 포함).', { mb: v.mem_mb + v.swap_mb })}</p>}
        {!v.db_ready && v.freshclam_error?.length > 0 && (
          <div className="mt-3 rounded-lg border border-fail/40 bg-fail/5 p-3 text-xs" data-testid="av-db-error">
            <p className="text-fail">{t('바이러스 서명을 받지 못하고 있어 검사를 시작할 수 없습니다. 서버의 인터넷 연결 · 방화벽을 확인한 뒤 서명 업데이트를 누르세요.')}</p>
            <pre className="mt-2 font-mono whitespace-pre-wrap break-all text-ink-400">{v.freshclam_error.join('\n')}</pre>
            {v.freshclam_error.some((l) => /403|429|cool-down|blocked/i.test(l)) && (
              <p className="mt-2 text-ink-300">
                {t('ClamAV 서명 서버가 이 서버의 요청을 막고 있습니다 (403 · 429). 몇 시간 뒤 다시 시도되며, 같은 IP 에서 너무 자주 받으면 생깁니다.')}
              </p>
            )}
          </div>
        )}

        {admin && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select className="input w-auto" aria-label={t('검사 대상')} value={target} onChange={(e) => setTarget(e.target.value)} disabled={v.running}>
              <option value="all">{targetName('all')}</option>
              {v.sites.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
            {v.running ? (
              <button className="btn-ghost" disabled={!!busy} onClick={() => act('cancel', () => post('/security/antivirus/cancel'), t('검사를 멈췄습니다'))}>
                {t('검사 멈추기')}
              </button>
            ) : (
              <button
                className="btn-primary"
                disabled={!!busy || !v.db_ready}
                onClick={() => act('scan', () => post('/security/antivirus/scan', { target, quick }), t('검사를 시작했습니다'))}
                data-testid="av-scan"
              >
                {t('지금 검사')}
              </button>
            )}
            <button className="btn-ghost" disabled={!!busy} onClick={() => act('db', () => post('/security/antivirus/update-db'), t('서명 업데이트를 시작했습니다'))}>
              {t('서명 업데이트')}
            </button>
            <label
              className="flex w-full items-center gap-2 text-xs text-ink-300"
              title={t('node_modules · .git · 빌드 결과(target) · 캐시 폴더를 건너뜁니다. 파일이 아주 많은 곳이라 검사가 몇 배 빨라집니다.')}
            >
              <input type="checkbox" checked={quick} disabled={v.running} onChange={(e) => setQuick(e.target.checked)} />
              {t('빠른 검사 (node_modules · .git · 빌드 · 캐시 폴더 건너뜀)')}
            </label>
          </div>
        )}
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>

        {(v.running || last) && (
          <div className="mt-4 rounded-lg border border-ink-800 p-3 text-sm" data-testid="av-last">
            {v.running ? (
              <div className="space-y-2" role="status">
                <p className="text-sky-300">{t('{target} 검사 중… 창을 닫아도 서버에서 계속됩니다.', { target: targetName(last?.target ?? target) })}</p>
                <ScanProgress p={v.progress} started={last?.started} />
              </div>
            ) : (
              <p className="flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  {t('마지막 검사')}: <ScanStatus status={last.status} />
                </span>
                <span className="text-ink-400">{targetName(last.target)}</span>
                <span className="text-ink-400">{t('파일 {n}개', { n: last.scanned })}</span>
                {last.finished && (
                  <span className="text-ink-400" title={dateTime(fromUnix(last.finished))}>
                    {ago(fromUnix(last.finished))}
                  </span>
                )}
                {last.by === 'schedule' && <span className="text-ink-400">{t('예약 검사')}</span>}
                {last.status === 'interrupted' && (
                  <span className="basis-full text-xs text-warn" data-testid="av-interrupted">
                    {last.reason === 'oom'
                      ? t('메모리가 모자라 검사가 멈췄습니다. 스왑을 늘리거나 사이트 하나씩 검사하세요.')
                      : t('검사가 중간에 끊겼습니다 (서버 재시작 등). 다시 검사하세요.')}
                  </span>
                )}
              </p>
            )}
          </div>
        )}
      </Section>

      {!v.running && found.length > 0 && (
        <Section
          title={t('찾은 감염 파일 {n}개', { n: found.length })}
          desc={t('격리하면 파일을 아무도 읽을 수 없는 격리함으로 옮깁니다. 잘못 찾은 파일이면 나중에 되돌릴 수 있습니다.')}
        >
          <ul className="divide-y divide-ink-800" aria-label={t('찾은 감염 파일')}>
            {found.map((x) => (
              <li key={x.n} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="av-found">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-xs break-all">{x.path}</span>
                  <span className="text-xs text-fail">{x.sig}</span>
                </span>
                {x.exists ? (
                  admin && (
                    <button
                      className="btn-danger px-2.5 py-1 text-xs"
                      disabled={!!busy}
                      onClick={async () =>
                        (await confirmDialog(t('이 파일을 격리할까요? 사이트에서 이 파일을 쓰고 있었다면 그 부분이 멈출 수 있습니다.\n{path}', { path: x.path }), {
                          danger: true,
                        })) && act(`q-${x.n}`, () => post('/security/antivirus/quarantine', { n: x.n, path: x.path }), t('격리했습니다'))
                      }
                    >
                      {t('격리')}
                    </button>
                  )
                ) : (
                  <span className="text-xs text-ink-400">{t('처리됨')}</span>
                )}
              </li>
            ))}
          </ul>
          {admin && live.length > 1 && (
            <button
              className="btn-danger mt-3"
              disabled={!!busy}
              onClick={async () => {
                if (!(await confirmDialog(t('찾은 파일 {n}개를 모두 격리할까요?', { n: live.length }), { danger: true }))) return
                for (const x of live) if (!(await act(`q-${x.n}`, () => post('/security/antivirus/quarantine', { n: x.n, path: x.path })))) break
              }}
            >
              {t('모두 격리')}
            </button>
          )}
        </Section>
      )}

      {v.quarantine?.length > 0 && (
        <Section title={t('격리함')}>
          <ul className="divide-y divide-ink-800" aria-label={t('격리함')}>
            {v.quarantine.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-xs break-all">{q.path}</span>
                  <span className="text-xs text-ink-400">
                    {q.sig} · {ago(fromUnix(q.at))}
                  </span>
                </span>
                {admin && (
                  <>
                    <button
                      className="btn-ghost px-2.5 py-1 text-xs"
                      disabled={!!busy}
                      onClick={async () =>
                        (await confirmDialog(t('이 파일을 원래 자리로 되돌릴까요? 악성 코드라면 다시 위험해집니다.'))) &&
                        act(`r-${q.id}`, () => post('/security/antivirus/restore', { id: q.id }), t('되돌렸습니다'))
                      }
                    >
                      {t('되돌리기')}
                    </button>
                    <button
                      className="btn-danger px-2.5 py-1 text-xs"
                      disabled={!!busy}
                      onClick={async () =>
                        (await confirmDialog(t('격리한 파일을 완전히 지울까요? 되돌릴 수 없습니다.'), { danger: true })) &&
                        act(`d-${q.id}`, () => post('/security/antivirus/delete', { id: q.id }), t('지웠습니다'))
                      }
                    >
                      {t('지우기')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t('예약 검사')} desc={t('정한 시각에 전체를 검사하고, 감염 파일을 찾으면 알림을 보냅니다.')}>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            act('sched', () => put('/security/antivirus/schedule', sched), t('예약을 저장했습니다'))
          }}
        >
          <select className="input w-auto" aria-label={t('예약 검사')} value={sched.when} onChange={(e) => setSched({ ...sched, when: e.target.value })}>
            <option value="off">{t('안 함')}</option>
            <option value="daily">{t('매일')}</option>
            <option value="weekly">{t('매주 일요일')}</option>
          </select>
          {sched.when !== 'off' && (
            <input type="time" className="input w-32" aria-label={t('검사 시각')} value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} />
          )}
          {admin && (
            <button className="btn-primary" disabled={!!busy}>
              {t('저장')}
            </button>
          )}
        </form>
      </Section>

      {v.history?.length > 0 && (
        <Section title={t('지난 검사')}>
          <table className="w-full text-sm" aria-label={t('지난 검사')}>
            <tbody className="divide-y divide-ink-800">
              {v.history.map((h, i) => (
                <tr key={i}>
                  <td className="py-2 pr-3 text-xs text-ink-400" title={dateTime(fromUnix(h.finished))}>
                    {ago(fromUnix(h.finished))}
                  </td>
                  <td className="px-3 py-2 text-xs">{targetName(h.target)}</td>
                  <td className="px-3 py-2 text-xs">
                    <ScanStatus status={h.status} />
                    {h.infected > 0 && ` · ${h.infected}`}
                  </td>
                  <td className="py-2 pl-3 text-right text-xs text-ink-400">{t('파일 {n}개', { n: h.scanned })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  )
}

// ───────────────────────── 접속자 IP (앞단 프록시) ─────────────────────────

/** 로그인 기록에 공유기·프록시 주소(예: 10.0.0.10)가 찍힐 때 실제 공인 IP 로 고치는 곳 */
export function RealIpSection() {
  const { user } = useAuth()
  const toast = useToast()
  const d = useFetch(() => (user?.role === 'admin' ? get('/security/realip') : Promise.resolve(null)), [user?.role])
  const [text, setText] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!d.data) return d.error ? <ErrorBox error={d.error} /> : null
  const r = d.data
  const value = text ?? r.proxy ?? ''
  const save = async (proxy) => {
    setBusy(true)
    setError(null)
    try {
      const x = await put('/security/realip', { proxy })
      d.setData(x)
      setText(null)
      toast.push(proxy ? t('앞단 프록시가 보낸 실제 IP 를 씁니다') : t('실제 IP 복원을 껐습니다'), 'success')
      if (x.added_allow) toast.push(t('패널 접속 IP 에 {ip} 를 추가했습니다', { ip: x.added_allow }), 'info')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const problem = r.seen_private && !r.proxy

  return (
    <Section title={t('접속자 IP')} desc={t('패널 앞에 Nginx Proxy Manager 같은 프록시가 있으면, 그 주소 대신 실제 접속자의 공인 IP 를 기록하도록 프록시 주소를 넣으세요.')}>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          {t('지금 보이는 내 IP')}{' '}
          <code className="font-mono" data-testid="realip-seen">
            {r.seen_ip}
          </code>
        </span>
        {r.proxy ? (
          <span className="text-signal" data-testid="realip-state">
            ● {t('프록시 {proxy} 뒤의 실제 IP 사용 중', { proxy: r.proxy })}
          </span>
        ) : (
          <span className="text-ink-400" data-testid="realip-state">
            ● {t('꺼짐')}
          </span>
        )}
      </p>
      {problem && r.forwarded && (
        <div className="mt-3 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
          <p className="text-warn">{t('{seen} 은(는) 내부 주소입니다. 앞단 프록시가 보낸 원래 IP 는 {real} 입니다.', { seen: r.seen_ip, real: r.forwarded })}</p>
          <button className="btn-primary mt-2 px-3 py-1.5 text-xs" disabled={busy} onClick={() => save(r.seen_ip)} data-testid="realip-fix">
            {t('{seen} 을(를) 앞단 프록시로 믿고 실제 IP 쓰기', { seen: r.seen_ip })}
          </button>
        </div>
      )}
      {problem && !r.forwarded && (
        <p className="mt-3 text-sm text-ink-400">
          {t(
            '{seen} 은(는) 내부 주소인데 앞단에서 원래 IP 를 보내 주지 않습니다. 공유기 포트 포워딩(NAT)이라면 공유기에서 주소를 바꾸지 않게 하거나, 프록시에서 X-Forwarded-For 를 보내게 하세요.',
            { seen: r.seen_ip },
          )}
        </p>
      )}
      <form
        className="mt-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          save(value.trim())
        }}
      >
        <input className="input max-w-xs font-mono" placeholder="10.0.0.10" aria-label={t('앞단 프록시 IP')} value={value} onChange={(e) => setText(e.target.value)} />
        <button className="btn-primary" disabled={busy}>
          {t('적용')}
        </button>
        {r.proxy && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => save('')}>
            {t('끄기')}
          </button>
        )}
      </form>
      <p className="mt-2 text-xs text-ink-400">{t('프록시가 아닌 주소를 넣으면 그 주소에서 IP 를 속일 수 있으니, 앞단 프록시의 고정 IP 만 넣으세요.')}</p>
      <div className="mt-3">
        <ErrorBox error={error} />
      </div>
    </Section>
  )
}

// ───────────────────────── 서버 SSH: 포트 · 키 로그인 ─────────────────────────

/** 바꾸기 전에 패널 비밀번호를 다시 묻는 작은 창 */
function PasswordConfirm({ open, title, children, busy, error, onClose, onConfirm, confirmLabel, danger }) {
  const [pw, setPw] = useState('')
  return (
    <Modal open={open} title={title} onClose={() => !busy && (setPw(''), onClose())}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await onConfirm(pw)) setPw('')
        }}
      >
        {children}
        <Field label={t('내 비밀번호')} htmlFor="ssh-confirm-pw">
          <input id="ssh-confirm-pw" type="password" autoComplete="current-password" required className="input" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => (setPw(''), onClose())}>
            {t('취소')}
          </button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy || !pw}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  )
}

const ROOT_LOGIN = [
  ['prohibit-password', '키로만 (권장)'],
  ['no', '막기 (sudo 계정으로만)'],
  ['yes', '비밀번호도 허용'],
]

export function SshTab() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const toast = useToast()
  const d = useFetch(() => get('/security/ssh'), [])
  const [form, setForm] = useState(null)
  const [keyUser, setKeyUser] = useState('root')
  const [keyText, setKeyText] = useState('')
  const [confirm, setConfirm] = useState(null) // { kind: 'config' | 'key' }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (d.data && !form) {
      setForm({ port: String(d.data.port), password_login: d.data.password_login, root_login: d.data.root_login, sites_password: d.data.sites_password })
      const withKey = d.data.admins.find((a) => a.keys.length) ?? d.data.admins.find((a) => a.user !== 'root') ?? d.data.admins[0]
      if (withKey) setKeyUser(withKey.user)
    }
  }, [d.data, form])

  if (d.loading || !form) return d.error ? <ErrorBox error={d.error} /> : <Loading />
  const s = d.data
  const portNum = Number(form.port)
  const portChanged = portNum !== s.port
  const changed = portChanged || form.password_login !== s.password_login || form.root_login !== s.root_login || form.sites_password !== s.sites_password
  const keylessLockout = !form.password_login && s.key_total === 0
  const sel = s.admins.find((a) => a.user === keyUser) ?? s.admins[0]

  const send = async (fn, msg) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      d.setData(r)
      toast.push(msg, 'success')
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title={t('SSH 접속')}
        desc={t('서버에 터미널로 들어오는 포트와 로그인 방식입니다. 바꿔도 지금 연결된 SSH 세션은 끊기지 않습니다.')}
        actions={<RefreshButton onClick={() => d.reload()} busy={d.refreshing} />}
      >
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3" data-testid="ssh-state">
          <div>
            <dt className="text-xs text-ink-400">{t('포트')}</dt>
            <dd className="font-mono">{s.port}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('비밀번호 로그인')}</dt>
            <dd className={s.password_login ? 'text-warn' : 'text-signal'}>{s.password_login ? t('켜짐') : t('꺼짐 · 키로만')}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">{t('등록된 SSH 키')}</dt>
            <dd>{t('{n}개', { n: s.key_total })}</dd>
          </div>
        </dl>

        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            setConfirm({ kind: 'config' })
          }}
        >
          <Field label={t('SSH 포트')} htmlFor="ssh-port">
            <input
              id="ssh-port"
              type="number"
              min="1"
              max="65535"
              className="input w-32 font-mono"
              value={form.port}
              onChange={(e) => setForm({ ...form, port: e.target.value })}
            />
          </Field>
          {portChanged && (
            <p className="text-xs text-warn" data-testid="ssh-port-warn">
              {t(
                '서버 방화벽(ufw)은 새 포트를 자동으로 엽니다. 클라우드 업체의 방화벽(보안 그룹)과 공유기 포트 포워딩은 직접 여세요. 새 포트로 접속되는 것을 확인한 뒤 옛 포트({old})는 방화벽 탭에서 닫으세요.',
                {
                  old: s.port,
                },
              )}
            </p>
          )}
          <fieldset className="space-y-2 text-sm">
            <legend className="label">{t('로그인 방식')}</legend>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="ssh-pw"
                checked={!form.password_login}
                onChange={() => setForm({ ...form, password_login: false, root_login: form.root_login === 'yes' ? 'prohibit-password' : form.root_login })}
              />
              <span>
                {t('SSH 키로만 (권장)')}
                <span className="block text-xs text-ink-400">{t('비밀번호를 알아내도 들어올 수 없습니다. 아래에서 키를 먼저 등록하세요.')}</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="ssh-pw" checked={form.password_login} onChange={() => setForm({ ...form, password_login: true })} />
              <span>{t('비밀번호 또는 SSH 키')}</span>
            </label>
          </fieldset>
          {!form.password_login && (
            <Switch label={t('사이트 계정(SFTP)은 비밀번호 로그인 허용')} checked={form.sites_password} onChange={(v) => setForm({ ...form, sites_password: v })} />
          )}
          <Field label={t('root 로그인')} htmlFor="ssh-root">
            <select id="ssh-root" className="input w-auto" value={form.root_login} onChange={(e) => setForm({ ...form, root_login: e.target.value })}>
              {ROOT_LOGIN.filter(([v]) => form.password_login || v !== 'yes').map(([v, l]) => (
                <option key={v} value={v}>
                  {t(l)}
                </option>
              ))}
            </select>
          </Field>
          {keylessLockout && (
            <p className="text-sm text-fail" data-testid="ssh-lockout">
              {t('등록된 SSH 키가 없습니다. 비밀번호 로그인을 끄면 서버에 들어갈 수 없으니 아래에서 키를 먼저 등록하세요.')}
            </p>
          )}
          {admin && (
            <button className="btn-primary" disabled={!changed || keylessLockout || !(portNum >= 1 && portNum <= 65535)} data-testid="ssh-save">
              {t('적용')}
            </button>
          )}
        </form>
      </Section>

      <Section title={t('SSH 키')} desc={t('관리 계정(root · sudo 그룹)에 공개 키를 등록하면 비밀번호 없이 키로 로그인합니다. 사이트 계정의 키는 사이트 › 계정에서 관리합니다.')}>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('계정')}>
          {s.admins.map((a) => (
            <button
              key={a.user}
              type="button"
              role="tab"
              aria-selected={a.user === sel?.user}
              className={a.user === sel?.user ? 'btn-primary px-3 py-1 text-xs' : 'btn-ghost px-3 py-1 text-xs'}
              onClick={() => setKeyUser(a.user)}
            >
              {a.user} <span className="opacity-70">({a.keys.length})</span>
            </button>
          ))}
        </div>
        {sel && (
          <>
            {sel.keys.length ? (
              <ul className="mt-3 divide-y divide-ink-800" aria-label={t('{user} 의 SSH 키', { user: sel.user })}>
                {sel.keys.map((k) => (
                  <li key={k.fingerprint} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="ssh-key">
                    <span className="min-w-0 flex-1">
                      <span className="block">{k.comment || <span className="text-ink-400">{t('(설명 없음)')}</span>}</span>
                      <span className="font-mono text-[11px] break-all text-ink-400">
                        {k.type} · {k.fingerprint}
                      </span>
                    </span>
                    {admin && (
                      <button
                        className="btn-ghost px-2.5 py-1 text-xs"
                        disabled={busy}
                        onClick={async () =>
                          (await confirmDialog(t('이 키를 지울까요? 이 키로는 더 이상 로그인할 수 없습니다.\n{fp}', { fp: k.fingerprint }), { danger: true })) &&
                          send(() => post('/security/ssh/keys/remove', { user: sel.user, fingerprint: k.fingerprint }), t('키를 지웠습니다'))
                        }
                      >
                        {t('지우기')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-400">{t('{user} 에 등록된 키가 없습니다.', { user: sel.user })}</p>
            )}
            {admin && (
              <form
                className="mt-4 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  setError(null)
                  setConfirm({ kind: 'key' })
                }}
              >
                <Field label={t('공개 키 붙여 넣기 ({user})', { user: sel.user })} htmlFor="ssh-key-text">
                  <textarea
                    id="ssh-key-text"
                    className="input min-h-20 font-mono text-xs"
                    placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA… me@laptop"
                    value={keyText}
                    onChange={(e) => setKeyText(e.target.value)}
                  />
                </Field>
                <p className="text-xs text-ink-400">
                  {t('내 컴퓨터에서 ssh-keygen -t ed25519 로 만들고, ~/.ssh/id_ed25519.pub 파일 내용을 넣으세요. 개인 키(.pub 없는 파일)는 절대 넣지 마세요.')}
                </p>
                <button className="btn-primary" disabled={!keyText.trim()} data-testid="ssh-key-add">
                  {t('키 등록')}
                </button>
              </form>
            )}
          </>
        )}
        {!confirm && (
          <div className="mt-3">
            <ErrorBox error={error} />
          </div>
        )}
      </Section>

      <PasswordConfirm
        open={confirm?.kind === 'config'}
        title={t('SSH 설정 적용')}
        busy={busy}
        error={error}
        confirmLabel={t('적용')}
        danger={!form.password_login}
        onClose={() => setConfirm(null)}
        onConfirm={async (pw) => {
          const ok = await send(
            () => put('/security/ssh', { password: pw, port: portNum, password_login: form.password_login, root_login: form.root_login, sites_password: form.sites_password }),
            t('SSH 설정을 적용했습니다'),
          )
          if (ok) setConfirm(null)
          return ok
        }}
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-300">
          {portChanged && <li>{t('포트 {old} → {new}', { old: s.port, new: portNum })}</li>}
          <li>{form.password_login ? t('비밀번호 또는 SSH 키로 로그인') : t('SSH 키로만 로그인')}</li>
          <li>{t('root 로그인: {v}', { v: t(ROOT_LOGIN.find(([v]) => v === form.root_login)?.[1] ?? form.root_login) })}</li>
        </ul>
        {!form.password_login && <p className="text-sm text-warn">{t('적용하기 전에 새 터미널에서 SSH 키로 로그인되는지 꼭 확인하세요.')}</p>}
      </PasswordConfirm>
      <PasswordConfirm
        open={confirm?.kind === 'key'}
        title={t('SSH 키 등록')}
        busy={busy}
        error={error}
        confirmLabel={t('키 등록')}
        onClose={() => setConfirm(null)}
        onConfirm={async (pw) => {
          const ok = await send(() => post('/security/ssh/keys', { user: sel.user, key: keyText.trim(), password: pw }), t('키를 등록했습니다'))
          if (ok) {
            setKeyText('')
            setConfirm(null)
          }
          return ok
        }}
      >
        <p className="text-sm text-ink-300">{t('이 키를 가진 사람은 {user} 계정으로 서버에 들어올 수 있습니다.', { user: sel?.user })}</p>
      </PasswordConfirm>
    </div>
  )
}
