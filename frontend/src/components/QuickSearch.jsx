import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { t } from '../i18n'
import { get } from '../lib/api'
import { Icon } from './ui'

const SEARCH = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4'

/** 위쪽 막대의 빠른 이동: 메뉴와 프로젝트를 이름으로 찾아 바로 엽니다 (Ctrl+K) */
export default function QuickSearch({ nav }) {
  const go = useNavigate()
  const input = useRef(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const [projects, setProjects] = useState([])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pages = nav.flatMap((n) => (n.children ? n.children.map((c) => ({ ...c, group: t(n.label) })) : [n])).map((p) => ({ to: p.to, icon: p.icon, name: t(p.label), group: p.group }))
  const folder = pages.find((p) => p.to === '/projects')
  const all = [...pages, ...projects.map((p) => ({ to: `/projects/${p.id}`, icon: folder.icon, name: p.name, group: folder.name }))]
  const word = q.trim().toLowerCase()
  const hits = word ? all.filter((x) => x.name.toLowerCase().includes(word)).slice(0, 8) : []
  const shown = open && word !== ''
  const cur = Math.min(at, hits.length - 1)

  const pick = (x) => {
    if (!x) return
    setQ('')
    setOpen(false)
    input.current?.blur()
    go(x.to)
  }

  return (
    <div className="relative min-w-0 max-w-sm flex-1" role="search">
      <Icon d={SEARCH} className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={t('검색…')}
        aria-expanded={shown}
        aria-controls="quick-search-list"
        aria-activedescendant={shown && hits.length ? `quick-search-${cur}` : undefined}
        autoComplete="off"
        placeholder={t('검색…')}
        className="input border-transparent bg-transparent pr-3 pl-9 hover:bg-ink-900 focus:bg-ink-900 sm:pr-16"
        value={q}
        onFocus={() => {
          setOpen(true)
          get('/projects').then(
            (list) => setProjects(Array.isArray(list) ? list : []),
            () => {}, // 못 받아도 메뉴는 찾을 수 있음
          )
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQ(e.target.value)
          setAt(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // 한글 조합 중 Enter 는 글자 확정
          if (e.key === 'ArrowDown' && hits.length) {
            e.preventDefault()
            setAt((cur + 1) % hits.length)
          } else if (e.key === 'ArrowUp' && hits.length) {
            e.preventDefault()
            setAt((cur - 1 + hits.length) % hits.length)
          } else if (e.key === 'Enter') pick(hits[cur])
          else if (e.key === 'Escape') {
            setQ('')
            input.current?.blur()
          }
        }}
      />
      <span className="kbd pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 sm:block" aria-hidden="true">
        Ctrl K
      </span>
      {shown && (
        <ul
          id="quick-search-list"
          role="listbox"
          aria-label={t('검색…')}
          className="card absolute inset-x-0 top-full z-40 mt-2 min-w-64 p-2 shadow-xl shadow-black/15"
        >
          {hits.map((x, i) => (
            <li
              key={x.to}
              id={`quick-search-${i}`}
              role="option"
              aria-selected={i === cur}
              onMouseDown={(e) => e.preventDefault()} // 누르는 동안 입력칸 초점 유지
              onClick={() => pick(x)}
              className={`menu-item cursor-pointer ${i === cur ? 'bg-ink-850 text-ink-100' : ''}`}
            >
              <Icon d={x.icon} className="h-4 w-4" />
              <span className="min-w-0 flex-1 truncate">{x.name}</span>
              {x.group && <span className="text-xs font-normal text-ink-400">{x.group}</span>}
            </li>
          ))}
          {!hits.length && <li className="px-3 py-2 text-sm text-ink-400">{t('찾을 수 없습니다')}</li>}
        </ul>
      )}
    </div>
  )
}
