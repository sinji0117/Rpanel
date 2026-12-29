import { createContext, useCallback, useContext, useState } from 'react'

const ToastContext = createContext({ push: () => {} })

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2)
    setItems((xs) => [...xs, { id, message, kind }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500)
  }, [])
  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-ink-900 px-4 py-3 text-sm text-ink-100 shadow-xl shadow-black/15 ${
              t.kind === 'error'
                ? 'border-fail/40'
                : t.kind === 'success'
                  ? 'border-signal/40'
                  : 'border-ink-700'
            }`}
          >
            <span
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.kind === 'error' ? 'bg-fail' : t.kind === 'success' ? 'bg-signal' : 'bg-ink-500'}`}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 break-words">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
