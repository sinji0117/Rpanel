// 설정 › 앞단 프록시 HTTPS — Nginx Proxy Manager 같은 앞단이 HTTPS 를 맡을 때
// 켜면 각 사이트 도메인 이름으로 앞단에 바로 접속해 인증서(맞는지 · 만료일)를 확인합니다.
import { useEffect, useState } from 'react'
import { ErrorBox, Field, Loading, Section } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { t } from '../i18n'
import { get, post, put } from '../lib/api'
import { ago } from '../lib/format'
import { useFetch } from '../lib/useFetch'

const fromUnix = (s) => (s ? new Date(Number(s) * 1000).toISOString() : null)

function Result({ r }) {
  if (!r) return <span className="text-xs text-ink-400">{t('아직 확인 안 함')}</span>
  if (!r.ok) return <span className="text-xs text-fail">{r.error || t('확인 실패')}</span>
  const cls = r.days == null ? 'text-signal' : r.days < 0 ? 'text-fail' : r.days < 14 ? 'text-warn' : 'text-signal'
  return (
    <span className={`text-xs ${cls}`}>
      {r.days == null ? t('정상') : r.days < 0 ? t('만료됨') : t('정상 · {n}일 남음', { n: r.days })}
      {r.issuer && <span className="text-ink-400"> · {r.issuer}</span>}
    </span>
  )
}

export function EdgeHttps() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const toast = useToast()
  const d = useFetch(() => (admin ? get('/system/edge-https') : Promise.resolve(null)), [admin])
  const [via, setVia] = useState(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (d.data && via == null) setVia(d.data.via)
  }, [d.data, via])

  // 패널 링크로 바로 왔으면 이 칸으로
  useEffect(() => {
    if (d.data && window.location.hash === '#edge-https') document.getElementById('edge-https')?.scrollIntoView({ block: 'start' })
  }, [d.data])

  if (!admin) return null
  if (d.loading || via == null) return d.error ? <ErrorBox error={d.error} /> : <Loading />
  const e = d.data
  const custom = !['auto', 'dns'].includes(via)

  const act = async (key, fn, msg) => {
    setBusy(key)
    setError(null)
    try {
      d.setData(await fn())
      if (msg) toast.push(msg, 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div id="edge-https" className="scroll-mt-20">
      <Section
        title={t('앞단 프록시 HTTPS')}
        desc={t(
          'Nginx Proxy Manager 같은 앞단 프록시가 HTTPS 인증서를 맡고 있다면 켜세요. 패널이 각 사이트 주소로 앞단에 접속해 인증서가 맞는지와 만료일을 확인하고, 보안 점검과 인증서 만료 알림에 씁니다.',
        )}
      >
        {e.edge_mode !== 'proxy' && <p className="mb-3 text-xs text-ink-400">{t('이 서버는 직접 HTTPS 를 받는 모드로 설치되었습니다. 앞단 프록시를 쓰지 않으면 꺼 두세요.')}</p>}
        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            role="switch"
            aria-label={t('HTTPS 는 앞단 프록시가 처리')}
            checked={e.enabled}
            disabled={!!busy}
            onChange={(ev) =>
              act(
                'toggle',
                () => put('/system/edge-https', { enabled: ev.target.checked, via }),
                ev.target.checked ? t('앞단 프록시 HTTPS 확인을 켰습니다') : t('앞단 프록시 HTTPS 확인을 껐습니다'),
              )
            }
            data-testid="edge-https-switch"
          />
          <span>{t('HTTPS 는 앞단 프록시가 처리')}</span>
        </label>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label={t('확인할 곳')} htmlFor="edge-via">
            <select id="edge-via" className="input w-auto" value={custom ? 'ip' : via} onChange={(ev) => setVia(ev.target.value === 'ip' ? '' : ev.target.value)}>
              <option value="auto">{t('자동 (앞단 프록시 IP 로 바로)')}</option>
              <option value="dns">{t('사이트 도메인 주소로 (공개 DNS)')}</option>
              <option value="ip">{t('직접 넣은 IP')}</option>
            </select>
          </Field>
          {custom && (
            <Field label={t('앞단 프록시 IP')} htmlFor="edge-ip">
              <input id="edge-ip" className="input w-40 font-mono" placeholder="10.0.0.10" value={via} onChange={(ev) => setVia(ev.target.value)} />
            </Field>
          )}
          {via !== e.via && (
            <button
              className="btn-ghost"
              disabled={!!busy || (custom && !via.trim())}
              onClick={() => act('via', () => put('/system/edge-https', { enabled: e.enabled, via: via.trim() }), t('저장했습니다'))}
            >
              {t('저장')}
            </button>
          )}
          {e.enabled && (
            <button
              className="btn-primary"
              disabled={!!busy}
              onClick={() => act('check', () => post('/system/edge-https/check'), t('HTTPS 를 확인했습니다'))}
              data-testid="edge-https-check"
            >
              {busy === 'check' || busy === 'toggle' ? t('확인 중…') : t('지금 확인')}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-ink-400">
          {e.connect === 'none'
            ? t('사이트 도메인 주소로 접속해 확인합니다.')
            : t('{ip}:443 에 사이트 도메인 이름으로 접속해 확인합니다 (공유기 안에서도 확인됨).', { ip: e.connect })}
          {e.checked_at && ` ${t('{when} 확인', { when: ago(fromUnix(e.checked_at)) })}`}
        </p>
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>

        {e.enabled &&
          (e.sites.length ? (
            <ul className="mt-3 divide-y divide-ink-800" aria-label={t('앞단 프록시 HTTPS 확인 결과')}>
              {e.sites.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="edge-site">
                  <span className="min-w-0 flex-1">
                    <span className="block">{s.name}</span>
                    <span className="font-mono text-[11px] text-ink-400">https://{s.domain}</span>
                  </span>
                  <Result r={s.result} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-ink-400">{t('도메인이 있고 이 서버에 인증서가 없는 사이트가 없습니다.')}</p>
          ))}
      </Section>
    </div>
  )
}
