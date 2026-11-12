// 서버 재시작 — 비밀번호를 다시 넣으면 10초 뒤 재시작(그 사이 취소 가능), 다시 켜지면 화면을 새로 고침
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { t } from '../i18n'
import { post } from '../lib/api'
import { ErrorBox, Field, Modal } from './ui'

const DELAY = 10

/** /api/health 가 응답하는지 (로그인 필요 없음) */
async function alive() {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' })
    return r.ok
  } catch {
    return false
  }
}

export default function RebootButton({ className = 'btn-ghost px-3 py-1.5 text-xs', label }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // null: 입력 · 'countdown': 취소 가능 · 'waiting': 다시 켜지기 기다림 · 'slow': 오래 걸림
  const [phase, setPhase] = useState(null)
  const [left, setLeft] = useState(DELAY)
  const wentDown = useRef(false)

  useEffect(() => {
    if (phase !== 'countdown') return
    if (left <= 0) {
      setPhase('waiting')
      return
    }
    const id = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [phase, left])

  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'slow') return
    const started = Date.now()
    const id = setInterval(async () => {
      const up = await alive()
      if (!up) wentDown.current = true
      else if (wentDown.current) window.location.reload()
      if (Date.now() - started > 10 * 60 * 1000) setPhase('slow')
    }, 3000)
    return () => clearInterval(id)
  }, [phase])

  if (user?.role !== 'admin') return null

  const close = () => {
    if (phase) return
    setOpen(false)
    setPassword('')
    setError(null)
  }

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} data-testid="reboot-open">
        <span aria-hidden="true">⏻</span> {label ?? t('서버 재시작')}
      </button>
      <Modal open={open} title={t('서버 재시작')} onClose={close}>
        {!phase && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setError(null)
              try {
                await post('/system/reboot', { password })
                wentDown.current = false
                setLeft(DELAY)
                setPhase('countdown')
              } catch (err) {
                setError(err)
              } finally {
                setBusy(false)
              }
            }}
          >
            <p className="text-sm text-warn">{t('서버를 다시 켭니다. 모든 사이트 · 데이터베이스 · 패널이 1~3분 동안 멈춥니다.')}</p>
            <Field label={t('내 비밀번호')} htmlFor="reboot-pw">
              <input id="reboot-pw" type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ErrorBox error={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>
                {t('취소')}
              </button>
              <button className="btn-danger" disabled={busy || !password}>
                {t('재시작')}
              </button>
            </div>
          </form>
        )}
        {phase === 'countdown' && (
          <div className="space-y-4" role="status">
            <p className="text-sm" data-testid="reboot-countdown">
              {t('{n}초 뒤에 재시작합니다.', { n: left })}
            </p>
            <ErrorBox error={error} />
            <div className="flex justify-end">
              <button
                className="btn-ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await post('/system/reboot/cancel')
                    setPhase(null)
                    setOpen(false)
                    setPassword('')
                  } catch (err) {
                    setError(err)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {t('재시작 취소')}
              </button>
            </div>
          </div>
        )}
        {(phase === 'waiting' || phase === 'slow') && (
          <div className="space-y-3 text-sm" role="status" data-testid="reboot-waiting">
            <p>{t('서버가 다시 켜지는 중입니다… 보통 1~3분 걸립니다. 켜지면 이 화면을 자동으로 새로 고칩니다.')}</p>
            {phase === 'slow' && <p className="text-warn">{t('10분이 넘도록 응답이 없습니다. 서버 업체의 콘솔에서 서버 상태를 확인하세요.')}</p>}
          </div>
        )}
      </Modal>
    </>
  )
}
