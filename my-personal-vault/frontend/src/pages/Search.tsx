import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Folder } from 'lucide-react'
import { api, fmtDate, money } from '../api'
import { Header, FileIcon, StatusBadge, Spinner, Empty } from '../ui'

export default function Search() {
  const [sp, setSp] = useSearchParams(); const [q, setQ] = useState(sp.get('q') || ''); const [r, setR] = useState<any>(null), [busy, setBusy] = useState(false)
  useEffect(() => { const t = setTimeout(() => { setSp(q ? { q } : {}, { replace: true }); if (q.trim().length < 2) { setR(null); return }
    setBusy(true); api('/search?q=' + encodeURIComponent(q.trim())).then(setR).catch(() => {}).finally(() => setBusy(false)) }, 300); return () => clearTimeout(t) }, [q]) // eslint-disable-line
  const none = r && !r.documents.length && !r.payments.length && !r.folders.length
  return <div><Header title="Search" back /><div className="space-y-5 p-4">
    <input autoFocus className="input" placeholder="Documents, categories, folders, payments, transaction IDs..." value={q} onChange={e => setQ(e.target.value)} />
    {busy && <Spinner />}{none && <Empty text="No results found." />}
    {r?.folders.length > 0 && <section><h2 className="mb-2 text-sm font-semibold text-slate-500">Folders</h2><div className="card divide-y divide-slate-100 dark:divide-slate-800">
      {r.folders.map((f: any) => <Link key={f.id} to={`/documents?folder=${f.id}`} className="flex items-center gap-3 p-3"><Folder className="text-amber-500" />{f.name}</Link>)}</div></section>}
    {r?.documents.length > 0 && <section><h2 className="mb-2 text-sm font-semibold text-slate-500">Documents</h2><div className="card divide-y divide-slate-100 dark:divide-slate-800">
      {r.documents.map((d: any) => <Link key={d.id} to={`/doc/${d.id}`} className="flex items-center gap-3 p-3"><FileIcon mime={d.mime} /><div className="min-w-0"><p className="truncate font-medium">{d.title}</p><p className="truncate text-xs text-slate-500">{d.category || 'Uncategorized'}{d.folder ? ` - ${d.folder}` : ''}</p></div></Link>)}</div></section>}
    {r?.payments.length > 0 && <section><h2 className="mb-2 text-sm font-semibold text-slate-500">Payments</h2><div className="card divide-y divide-slate-100 dark:divide-slate-800">
      {r.payments.map((p: any) => <Link key={p.id} to={`/payments?q=${encodeURIComponent(p.transaction_id)}`} className="flex items-center gap-3 p-3"><div className="min-w-0 flex-1"><p className="truncate font-medium">{p.description}</p>
        <p className="truncate text-xs text-slate-500">{p.transaction_id} - {fmtDate(p.payment_date)}</p></div><div className="text-right"><p className="font-semibold">{money(p.amount)}</p><StatusBadge s={p.status} /></div></Link>)}</div></section>}</div></div>
}
