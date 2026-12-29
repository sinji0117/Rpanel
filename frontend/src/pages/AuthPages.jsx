import { useState } from 'react'
import { login, loginOtp, setup } from '../lib/api'
import { Logo, NAV, ThemeLangSwitch } from '../components/Layout'
import { ErrorBox, Field, Icon } from '../components/ui'
import { t } from '../i18n'

const pageIcon = (to) => NAV.flatMap((n) => n.children ?? [n]).find((x) => x.to === to).icon
const FEATURES = [
  { label: '웹사이트', icon: pageIcon('/sites') },
  { label: '데이터베이스', icon: pageIcon('/mariadb') },
  { label: '백업', icon: pageIcon('/backups') },
  { label: '보안', icon: pageIcon('/security') },
]

/** 로그인 화면 틀: 왼쪽 소개(넓은 화면만, 테마와 상관없이 어두운 바탕) + 오른쪽 입력 */
export function Shell({ title, subtitle, children }) {
  return (
    <div className="grid min-h-screen bg-ink-900 lg:grid-cols-[1.15fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#1a1f29] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -left-24 h-96 w-96 rounded-full bg-[#12b892]/25 blur-3xl" aria-hidden="true" />
        <div className="absolute right-0 -bottom-32 h-[28rem] w-[28rem] rounded-full bg-sky-500/20 blur-3xl" aria-hidden="true" />
        <div className="relative">
          <Logo />
        </div>
        <div className="relative max-w-lg">
          <p className="text-sm font-semibold tracking-[0.2em] text-[#6ee7c5] uppercase">Self-hosted web panel</p>
          <p className="mt-4 text-4xl leading-tight font-bold tracking-tight text-balance break-keep">{t('사이트, 데이터베이스, 백업을 한 화면에서 관리하세요.')}</p>
          <ul className="mt-10 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {FEATURES.map((f) => (
              <li key={f.label} className="rounded-xl border border-white/10 bg-white/5 p-4 backdrop-blur">
                <Icon d={f.icon} className="h-5 w-5 text-[#6ee7c5]" />
                <span className="mt-3 block text-sm font-medium">{t(f.label)}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-[#8591aa]">Rpanel</p>
      </aside>

      <main className="relative flex items-center justify-center px-6 py-20">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <ThemeLangSwitch compact up={false} right />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-2 text-sm text-ink-400">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  )
}

/** 비밀번호 입력칸 + 보기/숨기기 */
function PasswordInput(props) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className="input pr-11" />
      <button
        type="button"
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-ink-400 hover:text-ink-100"
        aria-label={show ? t('숨기기') : t('보기')}
        aria-controls={props.id}
        onClick={() => setShow((v) => !v)}
      >
        <Icon d={`M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z${show ? 'M4 4l16 16' : ''}`} />
      </button>
    </div>
  )
}

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  // 2단계 인증: 비밀번호가 맞으면 받는 토큰
  const [mfa, setMfa] = useState(null)
  const [code, setCode] = useState('')

  if (mfa)
    return (
      <Shell title={t('2단계 인증')} subtitle={t('휴대폰 인증 앱의 6자리 코드를 넣으세요. 휴대폰이 없으면 복구 코드를 넣으세요.')}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            try {
              await loginOtp(mfa, code)
            } catch (err) {
              setError(err)
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field label={t('인증 코드')} htmlFor="otp">
            <input
              id="otp"
              autoFocus
              required
              autoComplete="one-time-code"
              inputMode="numeric"
              className="input text-center font-mono text-lg tracking-[0.3em]"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <ErrorBox error={error} />
          <button className="btn-primary w-full" disabled={busy}>
            {busy ? t('로그인 중…') : t('확인')}
          </button>
          <button
            type="button"
            className="w-full text-center text-xs text-ink-400 hover:text-ink-100"
            onClick={() => {
              setMfa(null)
              setCode('')
              setError(null)
            }}
          >
            {t('← 처음으로')}
          </button>
        </form>
      </Shell>
    )

  return (
    <Shell title={t('로그인')} subtitle={t('Rpanel 관리자 계정으로 로그인하세요')}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            const r = await login(email, password)
            if (r?.mfa) {
              setMfa(r.mfa)
              setCode('')
            }
          } catch (err) {
            setError(err)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Field label={t('이메일')} htmlFor="email">
          <input id="email" type="email" autoComplete="username" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('비밀번호')} htmlFor="password">
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? t('로그인 중…') : t('로그인')}
        </button>
      </form>
    </Shell>
  )
}

export function SetupPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  return (
    <Shell title={t('초기 설정')} subtitle={t('첫 관리자 계정을 만듭니다. 이 화면은 계정이 하나도 없을 때만 나타납니다.')}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (password !== confirm) {
            setError(new Error(t('비밀번호 확인이 일치하지 않습니다')))
            return
          }
          setBusy(true)
          setError(null)
          try {
            await setup(email, password)
          } catch (err) {
            setError(err)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Field label={t('이메일')} htmlFor="email">
          <input id="email" type="email" autoComplete="username" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('비밀번호')} htmlFor="password" hint={t('10자 이상')}>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            minLength={10}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label={t('비밀번호 확인')} htmlFor="confirm">
          <PasswordInput id="confirm" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? t('만드는 중…') : t('관리자 계정 만들기')}
        </button>
      </form>
    </Shell>
  )
}
