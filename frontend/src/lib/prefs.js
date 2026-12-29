// 화면 설정 (테마) — 이 브라우저에만 저장됩니다
import { useEffect, useState } from 'react'

const KEY_THEME = 'rpanel.theme'

function read(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 저장할 수 없는 환경 (사생활 보호 모드 등) — 이번 방문 동안만 적용
  }
}

export const THEMES = ['system', 'light', 'dark']

const listeners = new Set()
let theme = read(KEY_THEME, 'system')
const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null

export function resolvedTheme(mode = theme) {
  if (mode === 'light' || mode === 'dark') return mode
  return media?.matches ? 'light' : 'dark'
}

export function applyTheme() {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = resolvedTheme()
}

export function getTheme() {
  return theme
}

export function setTheme(mode) {
  theme = THEMES.includes(mode) ? mode : 'system'
  write(KEY_THEME, theme)
  applyTheme()
  listeners.forEach((fn) => fn())
}

media?.addEventListener?.('change', () => {
  if (theme !== 'system') return
  applyTheme()
  listeners.forEach((fn) => fn())
})

/** 지금 테마. 다른 곳(위쪽 막대 · 사용자 메뉴 · 설정)에서 바꿔도 함께 바뀜 */
export function useTheme() {
  const [, redraw] = useState(0)
  useEffect(() => {
    const fn = () => redraw((n) => n + 1)
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])
  return { theme, resolved: resolvedTheme() }
}
