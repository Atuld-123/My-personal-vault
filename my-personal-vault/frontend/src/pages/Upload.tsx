import { useRef, useState, DragEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Camera, FolderOpen, UploadCloud, X, CheckCircle2, AlertCircle } from 'lucide-react'
import { api, fmtSize, xhrUpload } from '../api'
import { useLoad, useToast, Header, Field, FileIcon } from '../ui'

const EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png'], MAX = 25 * 1024 * 1024
type Item = { id: number; file: File; title: string; progress: number; status: 'ready' | 'uploading' | 'done' | 'error' | 'dup'; error?: string }
let seq = 0

export default function UploadPage() {
  const nav = useNavigate(), toast = useToast(); const [sp] = useSearchParams()
  const [items, setItems] = useState<Item[]>([]), [cat, setCat] = useState(''), [folder, setFolder] = useState(''), [desc, setDesc] = useState(''), [tags, setTags] = useState(''), [busy, setBusy] = useState(false), [drag, setDrag] = useState(false)
  const pick = useRef<HTMLInputElement>(null), cam = useRef<HTMLInputElement>(null)
  const cats = useLoad(() => api('/categories'), []), folders = useLoad(() => api('/folders'), [])
  const add = (fl: FileList | File[] | null) => { if (!fl) return; const ok: Item[] = []
    for (const file of Array.from(fl)) { const ext = file.name.split('.').pop()?.toLowerCase() || ''
      if (!EXT.includes(ext)) { toast(`${file.name}: type not allowed`, 'err'); continue }
      if (file.size > MAX) { toast(`${file.name}: larger than 25 MB`, 'err'); continue }
      ok.push({ id: ++seq, file, title: file.name.replace(/\.[^.]+$/, ''), progress: 0, status: 'ready' }) }
    setItems(s => [...s, ...ok]) }
  const upd = (id: number, p: Partial<Item>) => setItems(s => s.map(i => i.id === id ? { ...i, ...p } : i))
  const send = async (it: Item, allowDup: boolean) => {
    const fd = new FormData(); fd.append('files', it.file); fd.append('title', it.title); fd.append('description', desc); fd.append('tags', tags)
    if (cat) fd.append('category_id', cat); if (folder) fd.append('folder_id', folder); if (allowDup) fd.append('allow_duplicate', 'true')
    upd(it.id, { status: 'uploading', progress: 0, error: undefined })
    try { const r = await xhrUpload('/documents', fd, p => upd(it.id, { progress: p })); const x = r[0]
      if (x.ok) upd(it.id, { status: 'done', progress: 100 }); else upd(it.id, x.duplicate_of ? { status: 'dup', error: 'This file is already in your vault' } : { status: 'error', error: x.error }) }
    catch (e: any) { upd(it.id, { status: 'error', error: e.message }) } }
  const start = async () => { setBusy(true); const todo = items.filter(i => i.status === 'ready' || i.status === 'error')
    for (const it of todo) await send(it, false); setBusy(false)
    setItems(cur => { const done = cur.filter(i => i.status === 'done').length; if (done) toast(`${done} file${done > 1 ? 's' : ''} uploaded`); if (done && done === cur.length) setTimeout(() => nav('/documents'), 600); return cur }) }
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files) }
  return <div><Header title="Upload document" back /><div className="space-y-4 p-4">
    <div onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={drop} className={`card flex flex-col items-center gap-3 border-2 border-dashed p-8 text-center ${drag ? 'border-navy bg-navy-50 dark:bg-slate-800' : ''}`}>
      <UploadCloud size={40} className="text-navy-700 dark:text-blue-400" /><p className="text-sm text-slate-500"><span className="hidden md:inline">Drag and drop files here, or </span>choose how to add files</p>
      <div className="flex w-full max-w-sm gap-3"><button className="btn-primary flex-1" onClick={() => pick.current?.click()}><FolderOpen size={18} />Browse</button>
        <button className={`btn-ghost flex-1 ${sp.get('scan') ? 'ring-2 ring-navy' : ''}`} onClick={() => cam.current?.click()}><Camera size={18} />Scan</button></div>
      <p className="text-xs text-slate-400">PDF, DOC, DOCX, XLS, XLSX, JPG, PNG - up to 25 MB each</p>
      <input ref={pick} type="file" multiple hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png" onChange={e => { add(e.target.files); e.target.value = '' }} />
      <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={e => { add(e.target.files); e.target.value = '' }} /></div>
    {items.length > 0 && <>
      <div className="space-y-2">{items.map(it => <div key={it.id} className="card p-3"><div className="flex items-center gap-3"><FileIcon mime={it.file.type || it.file.name} />
        <div className="min-w-0 flex-1"><input className="w-full bg-transparent font-medium outline-none" value={it.title} disabled={it.status === 'uploading' || it.status === 'done'} onChange={e => upd(it.id, { title: e.target.value })} />
          <p className="truncate text-xs text-slate-500">{it.file.name} - {fmtSize(it.file.size)}</p></div>
        {it.status === 'done' ? <CheckCircle2 className="text-emerald-500" /> : it.status === 'uploading' ? <span className="text-xs">{it.progress}%</span> : <button aria-label="Remove" onClick={() => setItems(s => s.filter(i => i.id !== it.id))} className="grid h-10 w-10 place-items-center"><X size={18} /></button>}</div>
        {it.status === 'uploading' && <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100 dark:bg-slate-800"><div className="h-full bg-navy transition-all dark:bg-blue-500" style={{ width: `${it.progress}%` }} /></div>}
        {(it.status === 'error' || it.status === 'dup') && <div className="mt-2 flex items-center gap-2 text-xs text-red-600"><AlertCircle size={14} />{it.error}{it.status === 'dup' && <button className="ml-auto font-semibold underline" onClick={() => send(it, true)}>Upload anyway</button>}</div>}</div>)}</div>
      <div className="card p-4"><Field label="Category"><select className="input" value={cat} onChange={e => setCat(e.target.value)}><option value="">Uncategorized</option>{(cats.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Folder"><select className="input" value={folder} onChange={e => setFolder(e.target.value)}><option value="">No folder</option>{(folders.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Description"><textarea className="input py-2" rows={2} value={desc} onChange={e => setDesc(e.target.value)} /></Field>
        <Field label="Tags (comma separated)"><input className="input" value={tags} onChange={e => setTags(e.target.value)} /></Field></div>
      <button className="btn-primary w-full" disabled={busy || !items.some(i => i.status === 'ready' || i.status === 'error')} onClick={start}>{busy ? 'Uploading...' : `Upload ${items.filter(i => i.status === 'ready' || i.status === 'error').length} file(s)`}</button></>}
  </div></div>
}
