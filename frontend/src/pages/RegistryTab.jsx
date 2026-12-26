import { useState } from 'react'
import { CardHeader, CopyButton, ErrorBox, Field } from '../components/ui'
import { confirmDialog } from '../components/Dialog'
import { useToast } from '../context/ToastContext'
import { del, get, post, put } from '../lib/api'
import { useFetch } from '../lib/useFetch'
import { t } from '../i18n'

/** 이미지 이름의 레지스트리 (백엔드 registry_of 와 같은 규칙) */
export function registryOf(image) {
  const i = (image ?? '').indexOf('/')
  const host = i > 0 ? image.slice(0, i) : ''
  return /[.:]/.test(host) || host === 'localhost' ? host : 'docker.io'
}

/** Docker 앱: 비공개 이미지 로그인 + 이미지가 올라오면 배포하는 웹훅 */
export function RegistryTab({ app, onSaved }) {
  const toast = useToast()
  const hook = useFetch(() => get(`/apps/${app.id}/webhook`), [app.id])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const curl = hook.data ? `curl -X POST -H "X-Rpanel-Token: ${hook.data.token}" ${window.location.origin}${hook.data.path}` : ''

  const run = async (fn) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card p-5">
        <CardHeader
          title={t('비공개 이미지 로그인')}
          help={t('이 앱의 이미지가 있는 {registry} 에 로그인합니다. 비밀번호 대신 읽기 전용 토큰을 권장합니다. 토큰은 서버의 root 전용 파일에만 저장됩니다.', {
            registry: registryOf(app.image),
          })}
        />
        {app.registry_login ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="font-mono" data-testid="registry-login">
              {app.registry_login.replace(' ', ' · ')}
            </span>
            <button className="btn-ghost text-xs" disabled={busy} onClick={() => run(async () => onSaved(await del(`/apps/${app.id}/registry`)))}>
              {t('로그아웃')}
            </button>
          </div>
        ) : (
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                onSaved(await put(`/apps/${app.id}/registry`, { username, password }))
                setPassword('')
                toast.push(t('로그인했습니다. 배포하면 이미지를 받습니다'), 'success')
              })
            }}
          >
            <p className="text-sm text-ink-400">{t('공개 이미지는 로그인할 필요가 없습니다.')}</p>
            <Field label={t('사용자 이름')} htmlFor="reg-user">
              <input id="reg-user" className="input font-mono" required autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
            </Field>
            <Field label={t('비밀번호 또는 토큰')} htmlFor="reg-pw">
              <input id="reg-pw" type="password" className="input font-mono" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <button className="btn-primary" disabled={busy}>
              {t('로그인')}
            </button>
          </form>
        )}
        {error && (
          <div className="mt-3">
            <ErrorBox error={error} />
          </div>
        )}
      </section>

      <section className="card p-5">
        <CardHeader title={t('Webhook — 이미지가 올라오면 자동 배포')} />
        <p className="mt-3 text-sm text-ink-400">
          {t('CI 에서 이미지를 올린 뒤 아래 명령을 실행하면 새 이미지를 받아 다시 배포합니다. GitHub 웹훅은 Packages 이벤트를 고르세요.')}
        </p>
        {hook.data && (
          <div className="mt-4 space-y-3">
            <div className="flex gap-2">
              <input readOnly aria-label="Webhook curl" type="password" className="input font-mono text-xs" value={curl} />
              <CopyButton text={curl} />
            </div>
            <button
              className="btn-ghost text-xs"
              onClick={async () => {
                if (!(await confirmDialog(t('토큰을 바꾸면 GitHub·GitLab 웹훅 설정도 바꿔야 합니다. 계속할까요?')))) return
                try {
                  hook.setData(await post(`/apps/${app.id}/webhook`))
                  toast.push(t('토큰을 교체했습니다'), 'success')
                } catch (e) {
                  toast.push(e.message, 'error')
                }
              }}
            >
              {t('토큰 교체')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
