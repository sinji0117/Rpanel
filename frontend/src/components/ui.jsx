import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { promptDialog } from './Dialog'

const STATUS = {
  running: { label: '실행 중', cls: 'text-signal bg-signal/10 border-signal/30', dot: 'bg-signal' },
  success: { label: '성공', cls: 'text-signal bg-signal/10 border-signal/30', dot: 'bg-signal' },
  deploying: { label: '진행 중', cls: 'text-sky-300 bg-sky-400/10 border-sky-400/30', dot: 'bg-sky-400 animate-pulse' },
  running_deploy: { label: '진행 중', cls: 'text-sky-300 bg-sky-400/10 border-sky-400/30', dot: 'bg-sky-400 animate-pulse' },
  queued: { label: '대기', cls: 'text-ink-300 bg-ink-700/40 border-ink-600', dot: 'bg-ink-400 animate-pulse' },
  failed: { label: '실패', cls: 'text-fail bg-fail/10 border-fail/30', dot: 'bg-fail' },
  cancelled: { label: '취소됨', cls: 'text-warn bg-warn/10 border-warn/30', dot: 'bg-warn' },
  stopped: { label: '중지됨', cls: 'text-warn bg-warn/10 border-warn/30', dot: 'bg-warn' },
  idle: { label: '미배포', cls: 'text-ink-300 bg-ink-700/40 border-ink-600', dot: 'bg-ink-400' },
  deleting: { label: '삭제 중', cls: 'text-fail bg-fail/10 border-fail/30', dot: 'bg-fail animate-pulse' },
}

/** status: 앱 상태 또는 배포 상태. deployment=true면 running을 '진행 중'으로 표시 */
export function StatusBadge({ status, deployment = false }) {
  const key = deployment && status === 'running' ? 'running_deploy' : status
  const s = STATUS[key] || { label: status, cls: 'text-ink-300 border-ink-600', dot: 'bg-ink-400' }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {t(s.label)}
    </span>
  )
}

export function KindBadge({ kind, source }) {
  const map = { rust: 'Rust', python: 'Python', node: 'Node.js', java: 'Java', static: source === 'files' ? 'HTML' : 'Static', proxy: 'Proxy', docker: 'Docker' }
  return <span className="kbd uppercase">{map[kind] || kind}</span>
}

export function Spinner({ className = '' }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-label={t('로딩 중')} />
}

/** Rpanel 로고 그림 */
export function LogoMark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="32" height="32" rx="9" className="fill-brand" />
      <path d="M9 23V9h7.5a4.5 4.5 0 0 1 0 9H13l7 5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** 24x24 선 아이콘 (d: path) */
export function Icon({ d, className = 'h-[18px] w-[18px]' }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** 로고 둘레를 도는 링 — 첫 화면(전체) 로딩용 */
function LoadingMark() {
  return (
    <span className="relative flex h-16 w-16 items-center justify-center" aria-hidden="true">
      <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-ink-700 border-t-signal" />
      <LogoMark />
    </span>
  )
}

/**
 * 데이터를 불러오는 동안 보여 주는 화면
 * - 기본: 화면(콘텐츠) 가운데에 큰 스피너 + 문구
 * - compact: 카드·목록 안에서 한 줄로
 * - full: 화면 전체 (로그인 확인 등 첫 로딩)
 */
export function Loading({ full = false, compact = false, label, className = '' }) {
  const text = label ?? t('불러오는 중…')
  if (full) {
    return (
      <div role="status" aria-live="polite" className={`flex min-h-screen animate-fade-in flex-col items-center justify-center gap-5 bg-ink-950 text-sm text-ink-400 ${className}`}>
        <LoadingMark />
        <span>{text}</span>
      </div>
    )
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex animate-fade-in items-center justify-center text-sm text-ink-400 ${compact ? 'gap-2.5 px-5 py-6' : 'min-h-[40vh] flex-col gap-4 py-16'} ${className}`}
    >
      <span
        className={`inline-block animate-spin rounded-full border-ink-700 border-t-signal ${compact ? 'h-4 w-4 border-2' : 'h-9 w-9 border-[3px]'}`}
        aria-hidden="true"
      />
      <span>{text}</span>
    </div>
  )
}

/** 새로고침 버튼 — 불러오는 동안 아이콘이 돌고 눌리지 않음. iconOnly 면 ↻ 만 */
export function RefreshButton({ onClick, busy = false, iconOnly = false, className = 'px-2.5 py-1 text-xs' }) {
  return (
    <button
      type="button"
      className={`btn-ghost ${className}`}
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-label={iconOnly ? t('새로고침') : undefined}
      title={t('새로고침')}
    >
      <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </svg>
      {!iconOnly && t('새로고침')}
    </button>
  )
}

/** ? 아이콘 — 누르면 설명이 말풍선으로 열림 (바깥 클릭·Esc 로 닫힘) */
export function HelpTip({ children, label, align = 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  if (!children) return null
  const pos = align === 'center' ? 'left-1/2 -translate-x-1/2' : align === 'left' ? 'left-0' : 'right-0'
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-xs font-semibold transition ${open ? 'border-signal/60 text-signal' : 'border-ink-600 text-ink-400 hover:border-ink-400 hover:text-ink-100'}`}
        aria-label={label ?? t('도움말')}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className={`absolute top-full z-30 mt-2 w-72 max-w-[80vw] rounded-lg border border-ink-700 bg-ink-900 p-3 text-left text-sm leading-relaxed font-normal text-ink-300 shadow-xl shadow-black/10 ${pos}`}
        >
          {children}
        </span>
      )}
    </span>
  )
}

export function PageHeader({ title, subtitle, help, actions, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-400">{subtitle}</p>}
        {children}
      </div>
      {(actions || help) && (
        <div className="flex flex-wrap items-center gap-2">
          <HelpTip label={t('{title} 도움말', { title })}>{help}</HelpTip>
          {actions}
        </div>
      )}
    </div>
  )
}

/** 빈 목록. 설명은 페이지 위쪽 ? (PageHeader help) 에 둡니다 */
export function Empty({ title, children, action }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1.5 max-w-md text-sm text-ink-400">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorBox({ error }) {
  if (!error) return null
  return (
    <div role="alert" className="rounded-lg border border-fail/40 bg-fail/10 px-4 py-3 text-sm text-red-200">
      {error.message || String(error)}
    </div>
  )
}

export function Modal({ open, title, onClose, children, wide = false }) {
  const ref = useRef(null)
  const bodyRef = useRef(null)
  // onClose 는 보통 `() => setX(null)` 처럼 그릴 때마다 새로 만들어집니다. 이걸 의존값으로 두면
  // 글자를 칠 때마다 효과가 다시 돌아 포커스가 맨 앞의 ✕ 버튼으로 튀었습니다 (v0.22.1 고침).
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && closeRef.current?.()
    window.addEventListener('keydown', onKey)
    // 열릴 때 한 번만: 내용의 첫 입력칸 → 첫 버튼 → ✕ 순서. React autoFocus 로 이미 안에 포커스가 있으면 그대로.
    if (!ref.current?.contains(document.activeElement)) {
      const body = bodyRef.current
      const first =
        body?.querySelector('input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled])') ||
        body?.querySelector('button:not([disabled])') ||
        ref.current?.querySelector('button')
      first?.focus()
    }
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-[#12151c]/50 p-4 pt-[8vh] backdrop-blur-sm">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-md'} shadow-2xl shadow-black/20`}>
        <div className="flex items-center justify-between border-b border-ink-800 px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="icon-btn -mr-2 h-8 w-8" onClick={onClose} aria-label={t('닫기')}>
            ✕
          </button>
        </div>
        <div ref={bodyRef} className="p-5">
          {children}
        </div>
      </div>
    </div>
  )
}

/** 카드 제목 줄: 제목 + (? 도움말) + 버튼 */
export function CardHeader({ title, help, className = '', children }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <h3 className="text-base font-semibold">{title}</h3>
      {(help || children) && (
        <div className="flex items-center gap-2">
          <HelpTip label={typeof title === 'string' ? t('{title} 도움말', { title }) : undefined}>{help}</HelpTip>
          {children}
        </div>
      )}
    </div>
  )
}

export function Section({ title, desc, actions, children }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{title}</h3>
        {(actions || desc) && (
          <div className="flex items-center gap-2">
            <HelpTip label={typeof title === 'string' ? t('{title} 도움말', { title }) : undefined}>{desc}</HelpTip>
            {actions}
          </div>
        )}
      </div>
      {children}
    </section>
  )
}

export function Field({ label, hint, children, htmlFor }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
    </div>
  )
}

export function CopyButton({ text, label = t('복사') }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="btn-ghost px-2.5 py-1 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        } catch {
          // http(비보안 컨텍스트)에서는 clipboard API가 막힐 수 있음
          promptDialog(t('자동 복사가 안 됩니다. 아래 내용을 선택해서 복사하세요 (Ctrl+C).'), {
            title: t('복사하세요'),
            defaultValue: text,
            readOnly: true,
            confirmText: t('닫기'),
          })
        }
      }}
    >
      {done ? t('복사됨') : label}
    </button>
  )
}

export function Tabs({ tabs, active, onChange }) {
  return (
    // 좁은 화면에선 옆으로 밀어서 보지만 스크롤바는 그리지 않음.
    // 아래 줄은 테두리 대신 안쪽 그림자로 그려서 탭 밑줄이 밖으로 넘치지 않게 (넘치면 세로 스크롤바가 생김)
    <div
      role="tablist"
      className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-ink-700)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={`shrink-0 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition ${
            active === t.id ? 'border-signal text-signal' : 'border-transparent text-ink-400 hover:text-ink-100'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Meter({ value, label, detail }) {
  const v = Math.round(value)
  const color = v >= 90 ? 'bg-fail' : v >= 70 ? 'bg-warn' : 'bg-signal'
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="text-ink-300">{label}</span>
        <span className="font-mono text-ink-100">{detail ?? `${v}%`}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-800" role="meter" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${color} transition-[width] duration-500`} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}
