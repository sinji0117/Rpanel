// 패널 업데이트 — 비밀번호를 다시 넣으면 서버에서 sudo rpanel-update 를 뒤에서 실행하고 진행 기록을 보여 줌.
// 업데이트 중 패널이 다시 시작되면 잠깐 연결이 끊기므로, 다시 연결될 때까지 기다렸다가 결과를 보여 줌.
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { t } from '../i18n'
import { get, post } from '../lib/api'
import { ErrorBox, Field, Modal } from './ui'

const POLL_MS = 3000

export default function UpdateButton({ latest }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [st, setSt] = useState(null)
  const [offline, setOffline] = useState(false)
  const logRef = useRef(null)
  const startedByMe = useRef(false)
  const admin = user?.role === 'admin'

  // 다른 관리자가 이미 시작한 업데이트도 보이게
  useEffect(() => {
    if (!admin) return
    get('/system/update')
      .then(setSt)
      .catch(() => {})
  }, [admin])

  const watching = open && st?.status === 'running'
  useEffect(() => {
    if (!watching && !(open && offline)) return
    const id = setInterval(async () => {
      try {
        setSt(await get('/system/update'))
        setOffline(false)
      } catch {
        // 업데이트 중 패널이 다시 시작되는 동안
        setOffline(true)
      }
    }, POLL_MS)
    return () => clearInterval(id)
  }, [watching, open, offline])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [st?.log])

  if (!admin) return null
  const running = st?.status === 'running'
  const showProgress = st && st.status !== 'none' && (running || st.started)
  const close = () => {
    if (running) return setOpen(false) // 업데이트는 뒤에서 계속됨
    setOpen(false)
    setPassword('')
    setError(null)
  }

  return (
    <>
      <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={() => setOpen(true)} data-testid="update-open">
        {running ? t('업데이트 중… 보기') : latest ? t('v{v} 로 업데이트', { v: latest }) : t('지금 업데이트')}
      </button>
      <Modal open={open} title={t('패널 업데이트')} onClose={close}>
        {!running && !startedByMe.current ? (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setError(null)
              try {
                setSt(await post('/system/update', { password }))
                startedByMe.current = true
                setPassword('')
              } catch (err) {
                setError(err)
              } finally {
                setBusy(false)
              }
            }}
          >
            <p className="text-sm text-ink-300">
              {t('서버에서 sudo rpanel-update 를 실행합니다. 업데이트 전에 패널 DB 와 프로그램을 백업하고, 새 버전이 시작되지 않으면 자동으로 되돌립니다.')}
            </p>
            <p className="text-sm text-warn">{t('업데이트 중에는 패널 화면이 1~2분 끊길 수 있습니다. 사이트와 데이터베이스는 그대로 동작합니다.')}</p>
            <Field label={t('내 비밀번호')} htmlFor="update-pw">
              <input id="update-pw" type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ErrorBox error={error} />
            {showProgress && st.status !== 'running' && <LastResult st={st} />}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>
                {t('취소')}
              </button>
              <button className="btn-primary" disabled={busy || !password} data-testid="update-start">
                {t('업데이트 시작')}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3" role="status">
            {running && !offline && <p className="text-sm text-sky-300">{t('업데이트 중입니다… 창을 닫아도 서버에서 계속됩니다.')}</p>}
            {offline && <p className="text-sm text-sky-300">{t('패널이 다시 시작되는 중입니다… 다시 연결되면 결과를 보여 드립니다.')}</p>}
            {!running && !offline && <LastResult st={st} />}
            {st?.log && (
              <pre ref={logRef} className="max-h-72 overflow-auto rounded-lg bg-ink-950 p-3 font-mono text-[11px] whitespace-pre-wrap text-ink-300" data-testid="update-log">
                {st.log}
              </pre>
            )}
            <div className="flex justify-end gap-2">
              {st?.status === 'done' && (
                <button className="btn-primary" onClick={() => window.location.reload()} data-testid="update-reload">
                  {t('새로 고침')}
                </button>
              )}
              <button className="btn-ghost" onClick={close}>
                {t('닫기')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}

function LastResult({ st }) {
  if (!st) return null
  const ver = (s) => (s || '').split(' ')[0]
  if (st.status === 'done')
    return (
      <p className="text-sm text-signal" data-testid="update-result">
        {t('{to} 로 업데이트했습니다.', { to: ver(st.to) || `v${st.current}` })}
      </p>
    )
  if (st.status === 'failed')
    return (
      <p className="text-sm text-fail" data-testid="update-result">
        {t('업데이트에 실패해 이전 버전으로 되돌렸습니다 (종료 코드 {rc}). 아래 기록을 확인하세요.', { rc: st.rc })}
      </p>
    )
  if (st.status === 'interrupted')
    return (
      <p className="text-sm text-warn" data-testid="update-result">
        {t('업데이트가 중간에 끊겼습니다. 서버에서 sudo rpanel-update 로 다시 실행하세요.')}
      </p>
    )
  return null
}
