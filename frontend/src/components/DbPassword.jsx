// DB · Redis · MongoDB 계정 비밀번호: "자동 생성" 또는 "직접 입력" 을 고르는 칸과, 비밀번호 바꾸기 팝업
import { useId, useState } from 'react'
import { t } from '../i18n'
import { genPassword } from './CreateSiteModal'
import { ErrorBox, Modal } from './ui'

/** 서버와 같은 규칙: 접속 주소(URL)에 그대로 넣을 수 있는 문자만 */
export const DB_PW_RE = /^[A-Za-z0-9_.~-]{10,64}$/

/** value 가 null 이면 자동 생성, 문자열이면 직접 입력 */
export const passwordReady = (v) => v == null || DB_PW_RE.test(v)
export const passwordBody = (v) => (v == null ? undefined : v)

export function PasswordChoice({ value, onChange }) {
  const id = useId()
  const manual = value != null
  const bad = manual && value !== '' && !DB_PW_RE.test(value)
  return (
    <fieldset>
      <legend className="label">{t('비밀번호 정하기')}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name={id} checked={!manual} onChange={() => onChange(null)} />
          {t('자동 생성 (추천)')}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={id} checked={manual} onChange={() => onChange('')} />
          {t('직접 입력')}
        </label>
      </div>
      {manual ? (
        <>
          <div className="mt-2 flex gap-2">
            <input
              id={`${id}-pw`}
              className="input font-mono"
              autoComplete="new-password"
              aria-label={t('비밀번호')}
              aria-invalid={bad || undefined}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              autoFocus
            />
            <button type="button" className="btn-ghost shrink-0 px-2.5 text-xs whitespace-nowrap" onClick={() => onChange(genPassword(20))}>
              {t('생성')}
            </button>
          </div>
          <p className={`mt-1 text-xs ${bad ? 'text-fail' : 'text-ink-400'}`}>
            {t('영문 · 숫자 · _ . ~ - 로 10~64자 (접속 주소에 그대로 들어갑니다)')}
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-ink-400">{t('패널이 길고 무작위인 비밀번호를 만들어 다음 화면에 보여 줍니다.')}</p>
      )}
    </fieldset>
  )
}

/**
 * 비밀번호 바꾸기 팝업. target = { username, note? } 이면 열림.
 * onSubmit(password | undefined) 은 서버 응답을 돌려주고, 끝나면 onDone(응답) 을 부릅니다.
 */
export function PasswordChangeModal({ target, onClose, onSubmit, onDone }) {
  const [pw, setPw] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!target) return null
  const close = () => {
    setPw(null)
    setError(null)
    onClose()
  }
  return (
    <Modal open onClose={close} title={t('{username} 비밀번호 변경', { username: target.username })}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!passwordReady(pw)) return
          setBusy(true)
          setError(null)
          try {
            const r = await onSubmit(passwordBody(pw))
            setPw(null)
            onDone(r)
          } catch (err) {
            setError(err)
          } finally {
            setBusy(false)
          }
        }}
      >
        <PasswordChoice value={pw} onChange={setPw} />
        <p className="text-xs text-warn">{target.note || t('이 계정을 쓰는 프로그램 설정(접속 주소)도 바꿔야 합니다.')}</p>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={close}>
            {t('취소')}
          </button>
          <button className="btn-primary" disabled={busy || !passwordReady(pw)} data-testid="pw-change-submit">
            {busy ? t('바꾸는 중…') : t('비밀번호 변경')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
