import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Download, Pencil, Star, Trash2, Share2, Info, ArrowLeft, Sparkles, Check } from 'lucide-react'
import { api, blobOf, fmtDate, fmtSize, saveBlob } from '../api'
import { useLoad, useToast, Sheet, Confirm, Field, Spinner, ErrorBox, FileIcon } from '../ui'
import { PdfView, ImageView } from '../viewers'

export default function Viewer() {
  const { id } = useParams(), nav = useNavigate(), toast = useToast()
  const doc = useLoad(() => api(`/documents/${id}`), [id]), cats = useLoad(() => api('/categories'), []), folders = useLoad(() => api('/folders'), [])
  const [blob, setBlob] = useState<Blob | null>(null), [url, setUrl] = useState(''), [ferr, setFerr] = useState('')
  const [edit, setEdit] = useState(false), [info, setInfo] = useState(false), [del, setDel] = useState(false), [form, setForm] = useState<any>({})
  const [review,setReview]=useState<any>(null),[extract,setExtract]=useState<any>({}),[reviewClient,setReviewClient]=useState(''),[aiBusy,setAiBusy]=useState(false)
  const clients=useLoad(()=>api('/client-profiles'),[])
  useEffect(() => { let u = ''; blobOf(`/documents/${id}/file`).then(b => { setBlob(b); u = URL.createObjectURL(b); setUrl(u) }).catch(e => setFerr(e.message)); return () => { if (u) URL.revokeObjectURL(u) } }, [id])
  const d = doc.data
  const openEdit = () => { setForm({ title: d.title, description: d.description || '', category_id: d.category_id || '', folder_id: d.folder_id || '', tags: d.tags.join(', ') }); setEdit(true) }
  const save = async () => { try { const body: any = { title: form.title, description: form.description, tags: form.tags.split(',').map((t: string) => t.trim()).filter(Boolean) }
      if (form.category_id) body.category_id = Number(form.category_id); if (form.folder_id) body.folder_id = Number(form.folder_id); else body.clear_folder = true
      doc.setData(await api(`/documents/${id}`, { method: 'PATCH', json: body })); setEdit(false); toast('Saved') } catch (e: any) { toast(e.message, 'err') } }
  const fav = async () => { try { const r = await api(`/documents/${id}/favorite`, { method: 'POST' }); doc.setData({ ...d, favorite: r.favorite }) } catch (e: any) { toast(e.message, 'err') } }
  const remove = async () => { try { await api(`/documents/${id}`, { method: 'DELETE' }); toast('Document deleted'); nav('/documents', { replace: true }) } catch (e: any) { toast(e.message, 'err') } }
  const share = async () => { if (!blob || !d) return; const file = new File([blob], d.original_filename, { type: blob.type })
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: d.title }) } catch { /* cancelled */ } } else toast('Sharing is not supported here. Use Download.', 'err') }
  const readAI = async () => { setAiBusy(true); try { const r=await api(`/documents/${id}/extract`,{method:'POST'}); setReview(r); setExtract(r.data||{}); setReviewClient(r.client_id?String(r.client_id):'') } catch(e:any){toast(e.message,'err')} finally{setAiBusy(false)} }
  const approveReview = async () => { if(!review)return; setAiBusy(true);try{const r=await api(`/document-reviews/${review.id}/approve`,{method:'POST',json:{client_id:reviewClient?Number(reviewClient):null,corrections:extract}});setReview(null);toast(`Verified for ${r.client.client_code} · ${r.client.name}`)}catch(e:any){toast(e.message,'err')}finally{setAiBusy(false)} }
  if (doc.loading) return <Spinner />
  if (doc.error || !d) return <ErrorBox text={doc.error || 'Not found'} retry={doc.reload} />
  const isImg = d.mime?.startsWith('image/'), isPdf = d.mime === 'application/pdf'
  const Btn = ({ I, l, on, c = '' }: { I: any; l: string; on: () => void; c?: string }) => <button aria-label={l} onClick={on} className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${c}`}><I size={20} />{l}</button>
  return <div className="flex h-dvh flex-col bg-slate-100 dark:bg-slate-950">
    <header className="flex items-center gap-2 bg-white px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] dark:bg-slate-900"><button aria-label="Back" onClick={() => nav(-1)} className="grid h-10 w-10 place-items-center"><ArrowLeft size={22} /></button>
      <div className="min-w-0 flex-1"><p className="truncate font-semibold">{d.title}</p><p className="truncate text-xs text-slate-500">{d.category || 'Uncategorized'} - {fmtSize(d.size)}</p></div></header>
    <div className="border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"><button className="btn-ghost min-h-[40px]" disabled={aiBusy||(!isImg&&!isPdf)} onClick={readAI}><Sparkles size={17}/>{aiBusy?'Reading...':'Analyze with AI'}</button><span className="ml-2 text-xs text-slate-400">AI results need admin verification.</span></div>
    <div className="min-h-0 flex-1 overflow-auto">{ferr ? <ErrorBox text={ferr} /> : !blob ? <Spinner /> : isPdf ? <PdfView blob={blob} /> : isImg ? <ImageView url={url} /> :
      <div className="grid h-full place-items-center p-8 text-center"><div><div className="mx-auto mb-3 w-fit"><FileIcon mime={d.mime} size={28} /></div><p className="font-medium">{d.original_filename}</p><p className="mt-1 text-sm text-slate-500">No in-app preview for this file type. Download it to open.</p></div></div>}</div>
    <nav className="flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-slate-900">
      <Btn I={Download} l="Download" on={() => saveBlob(`/documents/${id}/file?download=true`, d.original_filename).catch(e => toast(e.message, 'err'))} /><Btn I={Pencil} l="Edit" on={openEdit} />
      <Btn I={Star} l="Favorite" on={fav} c={d.favorite ? 'text-amber-500' : ''} /><Btn I={Share2} l="Share" on={share} /><Btn I={Info} l="Details" on={() => setInfo(true)} /><Btn I={Trash2} l="Delete" on={() => setDel(true)} c="text-red-500" /></nav>
    <Sheet open={edit} onClose={() => setEdit(false)} title="Edit document">
      <Field label="Title"><input className="input" value={form.title || ''} onChange={e => setForm({ ...form, title: e.target.value })} /></Field>
      <Field label="Category"><select className="input" value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}><option value="">Uncategorized</option>{(cats.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Folder"><select className="input" value={form.folder_id} onChange={e => setForm({ ...form, folder_id: e.target.value })}><option value="">No folder</option>{(folders.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Description"><textarea className="input py-2" rows={3} value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
      <Field label="Tags (comma separated)"><input className="input" value={form.tags || ''} onChange={e => setForm({ ...form, tags: e.target.value })} /></Field>
      <button className="btn-primary w-full" disabled={!form.title?.trim()} onClick={save}>Save changes</button></Sheet>
    <Sheet open={info} onClose={() => setInfo(false)} title="Details"><dl className="space-y-3 text-sm">{[['Title', d.title], ['File name', d.original_filename], ['Category', d.category || '-'], ['Folder', d.folder || '-'], ['Size', fmtSize(d.size)], ['Uploaded', fmtDate(d.created_at)], ['Tags', d.tags.join(', ') || '-'], ['Description', d.description || '-']].map(([k, v]) =>
      <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl></Sheet>
    <Sheet open={!!review} onClose={() => setReview(null)} title="Review AI extraction"><p className="mb-3 text-sm text-slate-500">Detected: {review?.document_type} · confidence {review?.confidence}. Check every value before approval.</p><Field label="Client match (optional)"><select className="input" value={reviewClient} onChange={e=>setReviewClient(e.target.value)}><option value="">Create/match from extracted details</option>{(clients.data?.items||[]).map((c:any)=><option key={c.id} value={c.id}>{c.client_code} · {c.name}</option>)}</select></Field>{['client_name','business_name','pan','gstin','address','mobile','email','financial_year','document_type'].map(k=><Field key={k} label={k.replaceAll('_',' ')}><input className="input" value={extract[k]||''} onChange={e=>setExtract({...extract,[k]:e.target.value})}/></Field>)}<button className="btn-primary w-full" disabled={aiBusy} onClick={approveReview}><Check size={18}/>Verify and attach to client</button></Sheet>
    <Confirm open={del} onClose={() => setDel(false)} onYes={remove} title="Delete document?" text="This permanently deletes the document and its file. This cannot be undone." />
  </div>
}
