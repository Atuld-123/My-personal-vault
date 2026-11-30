import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, X, FileText, Image as ImageIcon, FileSpreadsheet, File as FileIco, Plus, Loader2 } from 'lucide-react'

const ToastCtx = createContext<(m: string, kind?: 'ok' | 'err') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; m: string; kind: string }[]>([])
  const push = useCallback((m: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Math.random(); setItems(s => [...s, { id, m, kind }]); setTimeout(() => setItems(s => s.filter(x => x.id !== id)), 3800)
  }, [])
  return <ToastCtx.Provider value={push}>{children}
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),0.75rem)] z-[300] flex flex-col items-center gap-2 px-4">
      {items.map(t => <div key={t.id} className={`animate-fade rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${t.kind === 'err' ? 'bg-red-600' : 'bg-emerald-600'}`}>{t.m}</div>)}
    </div></ToastCtx.Provider>
}

export function useLoad<T = any>(fn: () => Promise<T>, deps: any[]) {
  const [data, setData] = useState<T | null>(null), [loading, setL] = useState(true), [error, setE] = useState('')
  const run = useCallback(() => { setL(true); fn().then(d => { setData(d); setE('') }).catch(e => setE(e.message)).finally(() => setL(false)) }, deps) // eslint-disable-line
  useEffect(run, [run])
  return { data, loading, error, reload: run, setData }
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return <div className="fixed inset-0 z-[150] flex items-end justify-center md:items-center">
    <div className="absolute inset-0 bg-black/50" onClick={onClose} />
    <div className="relative max-h-[90dvh] w-full animate-slide-up overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] dark:bg-slate-900 md:max-w-lg md:rounded-3xl">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2>
        <button aria-label="Close" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 dark:bg-slate-800"><X size={18} /></button></div>
      {children}</div></div>
}
export function Confirm({ open, onClose, onYes, title, text, yes = 'Delete' }: { open: boolean; onClose: () => void; onYes: () => void; title: string; text: string; yes?: string }) {
  return <Sheet open={open} onClose={onClose} title={title}><p className="mb-5 text-sm text-slate-600 dark:text-slate-300">{text}</p>
    <div className="flex gap-3"><button className="btn-ghost flex-1" onClick={onClose}>Cancel</button><button className="btn-danger flex-1" onClick={() => { onClose(); onYes() }}>{yes}</button></div></Sheet>
}
export function Header({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const nav = useNavigate()
  return <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-slate-100 bg-white/90 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
    {back && <button aria-label="Back" onClick={() => nav(-1)} className="-ml-2 grid h-10 w-10 place-items-center rounded-full"><ArrowLeft size={22} /></button>}
    <h1 className="flex-1 truncate text-xl font-semibold">{title}</h1>{right}</header>
}
export const Fab = ({ onClick, label }: { onClick: () => void; label: string }) =>
  <button aria-label={label} onClick={onClick} className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-navy-700 to-navy text-white shadow-xl active:scale-95 md:bottom-8 md:right-8 dark:from-blue-600 dark:to-blue-700"><Plus size={26} /></button>
export const Spinner = () => <div className="grid place-items-center py-12 text-slate-400"><Loader2 className="animate-spin" /></div>
export const Empty = ({ text }: { text: string }) => <div className="py-12 text-center text-sm text-slate-400">{text}</div>
export const ErrorBox = ({ text, retry }: { text: string; retry?: () => void }) => <div className="m-4 rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{text}{retry && <button className="ml-2 underline" onClick={retry}>Retry</button>}</div>
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="mb-3"><label className="label">{label}</label>{children}</div>
export const StatusBadge = ({ s }: { s: string }) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s === 'Paid' ? 'bg-emerald-100 text-emerald-700' : s === 'Pending' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>{s}</span>
export function FileIcon({ mime, size = 22 }: { mime?: string; size?: number }) {
  const m = mime || ''
  const [Ic, c] = m.includes('pdf') ? [FileText, 'bg-red-100 text-red-600'] : m.startsWith('image') ? [ImageIcon, 'bg-sky-100 text-sky-600']
    : m.includes('sheet') || m.includes('excel') ? [FileSpreadsheet, 'bg-emerald-100 text-emerald-600'] : [FileIco, 'bg-indigo-100 text-indigo-600']
  return <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${c}`}><Ic size={size} /></div>
}
export const pickDownload = (n: string) => n
