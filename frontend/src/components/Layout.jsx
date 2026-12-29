import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { t, useLang } from '../i18n'
import { LangPicker } from './LangPicker'
import { setTheme, useTheme } from '../lib/prefs'
import ActiveDeployments from './ActiveDeployments'
import NotificationBell from './NotificationBell'
import QuickSearch from './QuickSearch'
import { Icon, LogoMark } from './ui'
import { StaleBundleBanner, VersionBadge } from './VersionInfo'

const DB_ICON = 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'

// label 은 한국어 원문 (화면에는 t() 로 번역해서 표시)
// 1차 메뉴(묶음) → 2차 메뉴. match: 이 경로로 시작하는 화면도 그 메뉴로 표시
export const NAV = [
  { to: '/', label: '대시보드', icon: 'M4 3h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4 16h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z', end: true },
  {
    id: 'web',
    label: '웹사이트',
    icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18',
    children: [
      { to: '/sites', label: '사이트', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 2.7 3 15.3 0 18M12 3c-3 2.7-3 15.3 0 18' },
      { to: '/projects', label: '프로젝트', icon: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z', match: ['/projects', '/apps', '/deployments'] },
    ],
  },
  {
    id: 'db',
    label: '데이터베이스',
    icon: DB_ICON,
    children: [
      { to: '/mariadb', label: 'MariaDB', icon: DB_ICON },
      { to: '/mongodb', label: 'MongoDB', icon: 'M12 2c4 4 6 7 6 11a6 6 0 0 1-12 0c0-4 2-7 6-11zM12 9v13' },
      { to: '/redis', label: 'Redis', icon: 'M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5' },
    ],
  },
  {
    id: 'ops',
    label: '운영',
    icon: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
    children: [
      { to: '/backups', label: '백업', icon: 'M3 4h18v5H3zM5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4' },
      { to: '/logs', label: '로그', icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6' },
      { to: '/notifications', label: '알림', icon: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0' },
    ],
  },
  {
    id: 'system',
    label: '시스템',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2m12 0h2M12 4v2m0 12v2',
    children: [
      { to: '/runtimes', label: '런타임', icon: 'M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3zM12 12l8.5-4.7M12 12v9.5M12 12L3.5 7.3' },
      { to: '/terminal', label: '터미널', icon: 'M4 17l6-5-6-5M12 19h8' },
      { to: '/security', label: '보안', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4' },
      { to: '/settings', label: '설정', icon: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3M15 4v4M9 10v4M15 16v4' },
      { to: '/admins', label: '관리자', icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' },
    ],
  },
]

const childMatches = (c, path) => (c.match ?? [c.to]).some((p) => path === p || path.startsWith(p + '/'))

/** 지금 화면이 속한 1차·2차 메뉴 */
export function currentNav(path) {
  for (const g of NAV) {
    if (!g.children) continue
    const c = g.children.find((x) => childMatches(x, path))
    if (c) return { group: g, item: c }
  }
  return null
}

const OPEN_KEY = 'rpanel.nav.open'
const COLLAPSED_KEY = 'rpanel.nav.collapsed'
function loadJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}
function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 저장 못 해도 동작 */
  }
}

const CHEVRON = 'M9 6l6 6-6 6'

function SideLink({ item, active, mini, onNavigate }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      title={mini ? t(item.label) : undefined}
      aria-label={mini ? t(item.label) : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${mini ? 'justify-center' : ''} ${
        active ? 'bg-brand text-white shadow-sm shadow-brand/30' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100'
      }`}
    >
      <Icon d={item.icon} />
      {!mini && <span className="truncate">{t(item.label)}</span>}
    </NavLink>
  )
}

/** 왼쪽 메뉴. mini: 아이콘만 보이게 접은 상태 (묶음 제목 대신 구분선) */
function SideNav({ mini, onNavigate }) {
  const { pathname } = useLocation()
  const active = currentNav(pathname)
  const [open, setOpen] = useState(() => loadJson(OPEN_KEY) ?? { web: true, db: true, ops: true, system: true })
  const toggle = (id) => {
    const next = { ...open, [id]: !open[id] }
    setOpen(next)
    saveJson(OPEN_KEY, next)
  }
  return (
    <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-3" aria-label={t('주 메뉴')}>
      {NAV.map((n) => {
        if (!n.children) return <SideLink key={n.to} item={n} active={pathname === n.to} mini={mini} onNavigate={onNavigate} />
        const shown = mini || !!open[n.id] || active?.group.id === n.id
        return (
          <div key={n.id}>
            {mini ? (
              <hr className="mx-2 mb-3 border-ink-800" />
            ) : (
              <button
                type="button"
                onClick={() => toggle(n.id)}
                aria-expanded={shown}
                data-testid={`nav-group-${n.id}`}
                className="flex w-full items-center justify-between rounded-md px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-ink-400 uppercase transition hover:text-ink-100"
              >
                {t(n.label)}
                <Icon d={CHEVRON} className={`h-3 w-3 transition ${shown ? 'rotate-90' : ''}`} />
              </button>
            )}
            {shown && (
              <div className="flex flex-col gap-0.5">
                {n.children.map((c) => (
                  <SideLink key={c.to} item={c} active={active?.item === c} mini={mini} onNavigate={onNavigate} />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </nav>
  )
}

/** 화면 위: 1차 › 2차 메뉴 위치와 같은 묶음의 다른 화면 (화면 구분) */
function SectionBar() {
  const { pathname } = useLocation()
  const cur = currentNav(pathname)
  if (!cur) return null
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="section-bar">
      <span className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-400 uppercase">
        <Icon d={cur.group.icon} className="h-3.5 w-3.5" />
        {t(cur.group.label)}
      </span>
      <nav className="flex flex-wrap gap-1" aria-label={t('{group} 메뉴', { group: t(cur.group.label) })}>
        {cur.group.children.map((c) => (
          <NavLink
            key={c.to}
            to={c.to}
            className={() =>
              `rounded-full px-3 py-1 text-xs font-medium transition ${cur.item === c ? 'bg-signal/10 text-signal ring-1 ring-signal/30' : 'text-ink-400 hover:bg-ink-800 hover:text-ink-100'}`
            }
          >
            {t(c.label)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export const DONATE_URL = 'https://buymeacoffee.com/bandiuri'

function DonateLink({ className = '' }) {
  return (
    <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-warn ${className}`}>
      <span aria-hidden="true">☕</span> {t('후원하기')}
    </a>
  )
}

export const BERIPICK_URL = 'https://www.beripick.com/'

/** beripick.com 배너 링크 — compact: 좌측 메뉴용 작은 배너 */
export function BeripickBanner({ compact = false, className = '' }) {
  return (
    <a
      href={BERIPICK_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="beripick-banner"
      aria-label="Beripick (beripick.com)"
      className={`group flex items-center gap-3 rounded-lg border border-signal/30 bg-gradient-to-r from-signal/10 via-sky-400/5 to-transparent transition hover:border-signal/60 hover:from-signal/20 ${compact ? 'px-2.5 py-2' : 'px-4 py-3'} ${className}`}
    >
      <span className={`flex shrink-0 items-center justify-center rounded-md bg-signal/15 font-bold text-signal ${compact ? 'h-6 w-6 text-xs' : 'h-8 w-8 text-sm'}`} aria-hidden="true">
        B
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate font-semibold tracking-tight text-ink-100 ${compact ? 'text-xs' : 'text-sm'}`}>Beripick</span>
        <span className={`block truncate text-ink-400 ${compact ? 'text-[10px]' : 'text-xs'}`}>www.beripick.com</span>
      </span>
      <span aria-hidden="true" className="text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-signal">
        ↗
      </span>
    </a>
  )
}

/** compact: 그림만 */
export function Logo({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      {!compact && <span className="text-lg font-bold tracking-tight">Rpanel</span>}
    </div>
  )
}

const SUN = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'
const MOON = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'

const THEME_OPTIONS = [
  { id: 'light', label: '낮', icon: SUN },
  { id: 'dark', label: '밤', icon: MOON },
  { id: 'system', label: '자동', icon: 'M3 4h18v12H3zM8 20h8M12 16v4' },
]

/** 테마(낮·밤·자동) 와 언어를 바로 바꾸는 작은 스위치 */
export function ThemeLangSwitch({ compact = false, up = true, right = false, lang = true }) {
  useLang()
  const { theme } = useTheme()
  return (
    <div className={`flex items-center gap-2 ${compact ? '' : 'flex-wrap'}`}>
      <div className="inline-flex h-9 items-center rounded-lg border border-ink-700 bg-ink-900 p-0.5" role="radiogroup" aria-label={t('테마')}>
        {THEME_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={theme === o.id}
            title={t(o.label)}
            aria-label={t(o.label)}
            onClick={() => setTheme(o.id)}
            className={`h-full rounded-md px-2.5 text-xs transition ${theme === o.id ? 'bg-ink-800 text-ink-100' : 'text-ink-400 hover:text-ink-100'}`}
          >
            <Icon d={o.icon} className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>
      {lang && <LangPicker up={up} right={right} />}
    </div>
  )
}

/** 밖을 누르거나 Esc 를 누르면 닫히는 상태 */
function useDismiss() {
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
  return { open, setOpen, ref }
}

/** 낮 ↔ 밤 (자동은 사용자 메뉴와 설정에서) */
function ThemeButton() {
  const next = useTheme().resolved === 'dark' ? 'light' : 'dark'
  const label = `${t('테마')}: ${t(next === 'dark' ? '밤' : '낮')}`
  return (
    <button
      type="button"
      className="icon-btn hidden sm:inline-grid"
      aria-label={label}
      title={label}
      onClick={() => setTheme(next)}
    >
      <Icon d={next === 'dark' ? MOON : SUN} />
    </button>
  )
}

function UserMenu() {
  const { user, logout } = useAuth()
  const { open, setOpen, ref } = useDismiss()
  const close = () => setOpen(false)
  const links = NAV.find((n) => n.id === 'system').children.filter((c) => c.to === '/settings' || c.to === '/security')
  return (
    <div ref={ref} className="relative ml-1">
      <button
        type="button"
        data-testid="user-menu"
        aria-label={user?.email}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid h-9 w-9 place-items-center rounded-full bg-signal/15 text-sm font-bold text-signal uppercase transition hover:bg-signal/25"
      >
        {user?.email?.[0] ?? '?'}
      </button>
      {open && (
        <div className="card absolute top-full right-0 z-40 mt-2 w-64 p-2 shadow-xl shadow-black/15">
          <p className="truncate px-3 py-2 text-sm font-semibold" title={user?.email}>
            {user?.email}
          </p>
          <hr className="my-1 border-ink-800" />
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="menu-item" onClick={close}>
              <Icon d={l.icon} className="h-4 w-4" /> {t(l.label)}
            </Link>
          ))}
          <div className="px-3 py-2">
            <ThemeLangSwitch up={false} />
          </div>
          <hr className="my-1 border-ink-800" />
          <button type="button" className="menu-item text-fail hover:bg-fail/10 hover:text-fail" onClick={logout}>
            <Icon d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" className="h-4 w-4" /> {t('로그아웃')}
          </button>
        </div>
      )}
    </div>
  )
}

function Sidebar({ mini, onToggleMini, open, onClose }) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-[#12151c]/40 backdrop-blur-sm lg:hidden" onClick={onClose} aria-hidden="true" />}
      {/* 좁은 화면에서 닫혀 있으면 invisible — 키보드 초점도 들어가지 않게 */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-ink-800 bg-ink-900 transition-all duration-200 lg:visible lg:translate-x-0 ${mini ? 'lg:w-20' : ''} ${open ? 'translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className={`flex h-16 shrink-0 items-center px-5 ${mini ? 'justify-center' : 'justify-between'}`}>
          <a href={BERIPICK_URL} target="_blank" rel="noopener noreferrer" title="www.beripick.com" aria-label="Rpanel · beripick.com" data-testid="logo-link" className="rounded-md transition hover:opacity-80">
            <Logo compact={mini} />
          </a>
          {!mini && (
            <button type="button" className="icon-btn -mr-2 hidden h-8 w-8 lg:inline-grid" onClick={onToggleMini} aria-label={t('메뉴')} aria-expanded={true}>
              <Icon d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />
            </button>
          )}
          <button type="button" className="icon-btn -mr-2 h-8 w-8 lg:hidden" onClick={onClose} aria-label={t('닫기')}>
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
        <SideNav mini={mini} onNavigate={onClose} />
        {mini ? (
          <div className="flex shrink-0 justify-center border-t border-ink-800 py-3">
            <button type="button" className="icon-btn" onClick={onToggleMini} aria-label={t('메뉴')} aria-expanded={false}>
              <Icon d="M6 17l5-5-5-5M13 17l5-5-5-5" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 space-y-3 border-t border-ink-800 p-4">
            <BeripickBanner compact />
            <div className="flex items-center justify-between gap-2">
              <VersionBadge />
              <DonateLink />
            </div>
          </div>
        )}
      </aside>
    </>
  )
}

/** 창 너비가 lg(1024px) 이상인지 — 접은 메뉴는 넓은 화면에서만 */
function useWide() {
  const query = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => window.matchMedia?.(query).matches ?? true)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

export default function Layout() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => loadJson(COLLAPSED_KEY) === true)
  const mini = useWide() && collapsed
  const toggleMini = () => {
    setCollapsed(!collapsed)
    saveJson(COLLAPSED_KEY, !collapsed)
  }

  return (
    <div className="min-h-screen">
      <Sidebar mini={mini} onToggleMini={toggleMini} open={open} onClose={() => setOpen(false)} />
      <div className={`transition-[padding] duration-200 ${mini ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 border-b border-ink-800 bg-ink-950/80 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-2 px-4 sm:px-6">
            <button type="button" className="icon-btn -ml-2 lg:hidden" onClick={() => setOpen(true)} aria-expanded={open} aria-label={t('메뉴')}>
              <Icon d="M4 6h16M4 12h16M4 18h16" className="h-5 w-5" />
            </button>
            <QuickSearch nav={NAV} />
            <div className="ml-auto flex items-center gap-0.5">
              <LangPicker up={false} right className="mr-1 hidden sm:block" />
              <ThemeButton />
              <ActiveDeployments />
              <NotificationBell />
              <UserMenu />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] min-w-0 px-4 py-6 sm:px-6">
          <StaleBundleBanner />
          {user?.role === 'viewer' && (
            <p role="status" data-testid="viewer-banner" className="mb-4 rounded-lg border border-sky-400/30 bg-sky-400/5 px-4 py-2.5 text-sm text-sky-300">
              {t('보기 전용 계정입니다. 둘러볼 수만 있고 바꾸는 기능은 쓸 수 없습니다.')}
            </p>
          )}
          <SectionBar />
          <Outlet />
        </main>
      </div>
    </div>
  )
}
