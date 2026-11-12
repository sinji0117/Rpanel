// 보안 › fail2ban · 자동 업데이트 · 바이러스 검사, 로그인 보안 › 접속자 IP
// 켜기 스위치를 누르면 서버에 없을 때 자동으로 설치하고 바로 씁니다 (설치에 1~3분 걸릴 수 있음).
import { useEffect, useState } from 'react'
import { confirmDialog } from '../components/Dialog'
import RebootButton from '../components/RebootButton'
import { ErrorBox, Field, Loading, RefreshButton, Section } from '../components/ui'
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
  running: ['text-sky-300', '검사 중…'],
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
                onClick={() => act('scan', () => post('/security/antivirus/scan', { target }), t('검사를 시작했습니다'))}
                data-testid="av-scan"
              >
                {t('지금 검사')}
              </button>
            )}
            <button className="btn-ghost" disabled={!!busy} onClick={() => act('db', () => post('/security/antivirus/update-db'), t('서명 업데이트를 시작했습니다'))}>
              {t('서명 업데이트')}
            </button>
          </div>
        )}
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>

        {(v.running || last) && (
          <div className="mt-4 rounded-lg border border-ink-800 p-3 text-sm" data-testid="av-last">
            {v.running ? (
              <p className="text-sky-300" role="status">
                {t('{target} 검사 중… 파일이 많으면 몇십 분 걸릴 수 있습니다. 창을 닫아도 계속됩니다.', { target: targetName(last?.target ?? target) })}
              </p>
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
