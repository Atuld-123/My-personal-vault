import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, SlidersHorizontal, LayoutGrid, List, Star, FolderPlus, ArrowUpDown } from 'lucide-react'
import { api, fmtDate, fmtSize } from '../api'
import { useLoad, useToast, Header, Fab, FileIcon, Sheet, Field, Spinner, Empty, ErrorBox } from '../ui'

export default function Documents() {
  const nav = useNavigate(), toast = useToast(); const [sp] = useSearchParams()
  const [q, setQ] = useState(''), [dq, setDq] = useState(''), [sort, setSort] = useState('date'), [order, setOrder] = useState('desc')
  const [f, setF] = useState<any>({ category_id: sp.get('category') || '', folder_id: sp.get('folder') || '', favorite: false, recent: false, date_from: '', date_to: '' })
  const [view, setView] = useState(localStorage.getItem('vault_view') || 'list'), [showF, setShowF] = useState(false), [newF, setNewF] = useState<string | null>(null)
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t) }, [q])
  const cats = useLoad(() => api('/categories'), []), folders = useLoad(() => api('/folders'), [])
  const p = new URLSearchParams({ sort, order, limit: '200' }); if (dq) p.set('q', dq)
  for (const k of ['category_id', 'folder_id', 'date_from', 'date_to']) if (f[k]) p.set(k, f[k])
  if (f.favorite) p.set('favorite', 'true'); if (f.recent) p.set('recent', 'true')
  const docs = useLoad(() => api('/documents?' + p), [p.toString()])
  const fav = async (d: any, e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation()
    try { const r = await api(`/documents/${d.id}/favorite`, { method: 'POST' }); docs.setData({ ...docs.data, items: (docs.data?.items || []).map((i: any) => i.id === d.id ? { ...i, favorite: r.favorite } : i) }) } catch (x: any) { toast(x.message, 'err') } }
  const addFolder = async () => { try { await api('/folders', { json: { name: newF } }); setNewF(null); folders.reload(); toast('Folder created') } catch (x: any) { toast(x.message, 'err') } }
  const setV = (v: string) => { setView(v); localStorage.setItem('vault_view', v) }
  const items: any[] = docs.data?.items || []
  const active = [f.category_id, f.favorite, f.recent, f.date_from, f.date_to].filter(Boolean).length
  const Star_ = ({ d }: { d: any }) => <button aria-label="Favorite" onClick={e => fav(d, e)} className="grid h-10 w-10 place-items-center"><Star size={18} className={d.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} /></button>
  return <div><Header title="Documents" right={<><button aria-label="Toggle view" className="grid h-10 w-10 place-items-center" onClick={() => setV(view === 'grid' ? 'list' : 'grid')}>{view === 'grid' ? <List size={20} /> : <LayoutGrid size={20} />}</button>
    <button aria-label="Filters" className="relative grid h-10 w-10 place-items-center" onClick={() => setShowF(true)}><SlidersHorizontal size={20} />{active > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-500" />}</button></>} />
    <div className="space-y-3 p-4">
      <div className="relative"><Search size={18} className="absolute left-3 top-3.5 text-slate-400" /><input className="input pl-10" placeholder="Search documents" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        <button className={`chip ${!f.folder_id ? 'chip-on' : ''}`} onClick={() => setF({ ...f, folder_id: '' })}>All</button>
        {(folders.data || []).map((x: any) => <button key={x.id} className={`chip ${String(f.folder_id) === String(x.id) ? 'chip-on' : ''}`} onClick={() => setF({ ...f, folder_id: String(x.id) })}>{x.name} ({x.documents})</button>)}
        <button className="chip gap-1" onClick={() => setNewF('')}><FolderPlus size={16} />New</button></div>
      <div className="flex items-center justify-between text-sm text-slate-500"><span>{docs.data?.total ?? 0} documents</span>
        <div className="flex items-center gap-2"><ArrowUpDown size={16} /><select className="rounded-lg bg-transparent py-1" value={sort} onChange={e => setSort(e.target.value)}><option value="date">Date</option><option value="name">Name</option><option value="category">Category</option><option value="size">Size</option></select>
          <button className="chip min-h-[32px]" onClick={() => setOrder(order === 'asc' ? 'desc' : 'asc')}>{order === 'asc' ? 'Asc' : 'Desc'}</button></div></div>
      {docs.loading ? <Spinner /> : docs.error ? <ErrorBox text={docs.error} retry={docs.reload} /> : items.length === 0 ? <Empty text="No documents found." /> :
        view === 'grid' ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{items.map(d => <Link key={d.id} to={`/doc/${d.id}`} className="card relative flex flex-col gap-2 p-3 active:scale-[.98]">
          <div className="flex items-start justify-between"><FileIcon mime={d.mime} /><Star_ d={d} /></div><p className="line-clamp-2 text-sm font-medium">{d.title}</p>
          <p className="text-xs text-slate-500">{d.category || 'Uncategorized'}<br />{fmtDate(d.created_at)} - {fmtSize(d.size)}</p></Link>)}</div>
        : <div className="card divide-y divide-slate-100 dark:divide-slate-800">{items.map(d => <Link key={d.id} to={`/doc/${d.id}`} className="flex items-center gap-3 p-3 active:bg-slate-50 dark:active:bg-slate-800">
          <FileIcon mime={d.mime} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{d.title}</p>
            <p className="truncate text-xs text-slate-500">{d.category || 'Uncategorized'}{d.folder ? ` - ${d.folder}` : ''} - {fmtDate(d.created_at)} - {fmtSize(d.size)}</p></div><Star_ d={d} /></Link>)}</div>}
    </div>
    <Fab label="Upload document" onClick={() => nav('/upload')} />
    <Sheet open={showF} onClose={() => setShowF(false)} title="Filters">
      <Field label="Category"><select className="input" value={f.category_id} onChange={e => setF({ ...f, category_id: e.target.value })}><option value="">All categories</option>{(cats.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Uploaded from"><input type="date" className="input" value={f.date_from} onChange={e => setF({ ...f, date_from: e.target.value })} /></Field>
        <Field label="Uploaded to"><input type="date" className="input" value={f.date_to} onChange={e => setF({ ...f, date_to: e.target.value })} /></Field></div>
      <label className="mb-2 flex min-h-[44px] items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={f.favorite} onChange={e => setF({ ...f, favorite: e.target.checked })} />Favorites only</label>
      <label className="mb-4 flex min-h-[44px] items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={f.recent} onChange={e => setF({ ...f, recent: e.target.checked })} />Recently viewed</label>
      <div className="flex gap-3"><button className="btn-ghost flex-1" onClick={() => setF({ category_id: '', folder_id: '', favorite: false, recent: false, date_from: '', date_to: '' })}>Reset</button><button className="btn-primary flex-1" onClick={() => setShowF(false)}>Apply</button></div></Sheet>
    <Sheet open={newF !== null} onClose={() => setNewF(null)} title="New folder"><Field label="Folder name"><input autoFocus className="input" value={newF || ''} onChange={e => setNewF(e.target.value)} /></Field>
      <button className="btn-primary w-full" disabled={!newF?.trim()} onClick={addFolder}>Create folder</button></Sheet>
  </div>
}
