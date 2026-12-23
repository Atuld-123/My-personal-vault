import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Phone, Pencil, Trash2, Clock, Send, MessageSquare, MessageCircle, Check, Sparkles } from 'lucide-react'
import { api, fmtDate, fmtDT, fmtSize, money, saveBlob } from '../api'
import { useLoad, useToast, Header, Fab, Sheet, Confirm, Field, Spinner, Empty, ErrorBox } from '../ui'

const smsLink = (phone: string, msg: string) => `sms:${phone}?body=${encodeURIComponent(msg)}`
const whatsappLink = (phone: string, msg: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`
const today = () => new Date().toISOString().slice(0, 10)
const LABEL: Record<string, string> = { scheduled: 'Scheduled', due: 'Due - send now', sent: 'Sent', failed: 'Failed', done: 'Skipped (nothing pending)' }
const COLOR: Record<string, string> = { scheduled: 'bg-sky-100 text-sky-700', due: 'bg-amber-100 text-amber-700', sent: 'bg-emerald-100 text-emerald-700', failed: 'bg-red-100 text-red-700', done: 'bg-slate-100 text-slate-600' }

function ClientForm({ open, onClose, init, onSaved }: { open: boolean; onClose: () => void; init: any; onSaved: () => void }) {
  const toast = useToast(); const [f, setF] = useState<any>(init || { name: '', phone: '', notes: '' }); const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); try { init?.id ? await api(`/clients/${init.id}`, { method: 'PUT', json: f }) : await api('/clients', { json: f }); onClose(); onSaved() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) } }
  return <Sheet open={open} onClose={onClose} title={init?.id ? 'Edit client' : 'New client'}>
    <Field label="Name"><input className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="Mobile number (SMS goes here)"><input className="input" inputMode="tel" placeholder="98765 43210 or +91..." value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></Field>
    <Field label="Notes"><textarea className="input py-2" rows={2} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
    <button className="btn-primary w-full" disabled={busy || !f.name.trim() || f.phone.length < 6} onClick={save}>{busy ? 'Saving...' : 'Save client'}</button></Sheet>
}

export function Clients() {
  const toast = useToast(); const list = useLoad(() => api('/clients'), []), due = useLoad(() => api('/reminders/due'), []), requests = useLoad(() => api('/service-requests'), []); const [add, setAdd] = useState(false)
  const [review,setReview]=useState<any>(null),[reviewData,setReviewData]=useState<any>({}),[reviewClient,setReviewClient]=useState(''),[aiBusy,setAiBusy]=useState(false)
  const d = list.data, items: any[] = d?.items || []
  const mark = async (id: number) => { try { await api(`/reminders/${id}/mark-sent`, { method: 'POST' }); due.reload(); list.reload() } catch (e: any) { toast(e.message, 'err') } }
  const readRequestDoc = async (requestId:number,documentId:number) => { setAiBusy(true);try{const r=await api(`/service-requests/${requestId}/documents/${documentId}/extract`,{method:'POST'});setReview(r);setReviewData(r.data||{});setReviewClient(r.client_id?String(r.client_id):'')}catch(e:any){toast(e.message,'err')}finally{setAiBusy(false)} }
  const approveRequestDoc = async () => {if(!review)return;setAiBusy(true);try{const r=await api(`/document-reviews/${review.id}/approve`,{method:'POST',json:{client_id:reviewClient?Number(reviewClient):null,corrections:reviewData}});toast(`Verified for ${r.client.client_code} · ${r.client.name}`);setReview(null);requests.reload();list.reload()}catch(e:any){toast(e.message,'err')}finally{setAiBusy(false)}}
  return <div><Header title="Clients" back /><div className="space-y-4 p-4">
    <section className="card space-y-3 p-3"><div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">Website service requests</h2><p className="text-xs text-slate-500">Client details and uploaded documents</p></div><button className="btn-ghost min-h-[40px]" onClick={() => saveBlob('/service-requests/export.csv', 'service-requests.csv').catch(e => toast(e.message, 'err'))}>Download CSV</button></div>
      {requests.loading ? <Spinner /> : requests.error ? <ErrorBox text={requests.error} retry={requests.reload} /> : (requests.data?.items || []).length === 0 ? <Empty text="No website requests received yet." /> : <div className="space-y-3">{requests.data.items.map((r: any) => <details key={r.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><summary className="cursor-pointer"><span className="font-medium">{r.name}</span><span className="ml-2 text-xs text-slate-500">{r.service} · {fmtDT(r.created_at)}</span></summary><div className="mt-3 space-y-1 text-sm"><p>{r.phone} · {r.email}</p><p><b>Permanent address:</b> {r.permanent_address}</p><p><b>Business address:</b> {r.business_address}</p><p className="font-medium">Uploaded documents</p>{r.documents.map((d: any) => <button key={d.id} className="block max-w-full truncate text-left text-navy-700 underline dark:text-blue-400" onClick={() => saveBlob(`/service-requests/${r.id}/documents/${d.id}`, d.filename).catch(e => toast(e.message, 'err'))}>{d.filename} ({fmtSize(d.size)})</button>)}</div></details>)}</div>}
    </section>
    <section className="card space-y-2 p-3"><h2 className="font-semibold">Analyze website documents with AI</h2><p className="text-xs text-slate-500">AI runs only when you click. Review results before they are added to a client.</p>{(requests.data?.items||[]).flatMap((r:any)=>r.documents.map((doc:any)=><div key={`${r.id}-${doc.id}`} className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm">{r.name} · {doc.filename}</span><button className="btn-ghost min-h-[36px] px-2 py-1 text-xs" disabled={aiBusy} onClick={()=>readRequestDoc(r.id,doc.id)}><Sparkles size={14}/>Analyze</button></div>))}</section>
    {(due.data || []).length > 0 && <div className="card space-y-2 border-amber-300 bg-amber-50 p-3 dark:bg-amber-950"><p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Reminders due - send by SMS or WhatsApp</p>
      {due.data.map((r: any) => <div key={r.id} className="flex items-center gap-2"><div className="min-w-0 flex-1"><p className="truncate font-medium">{r.client}</p><p className="text-xs text-slate-500">Pending {money(r.pending)}</p></div>
        <a href={smsLink(r.phone, r.message)} className="btn-primary min-h-[40px]"><Send size={16} />SMS</a><a href={whatsappLink(r.phone, r.message)} target="_blank" rel="noreferrer" className="btn-ghost min-h-[40px]"><MessageCircle size={16} />WhatsApp</a><button aria-label="Mark sent" className="btn-ghost min-h-[40px]" onClick={() => mark(r.id)}><Check size={16} />Sent</button></div>)}</div>}
    {d && <div className="grid grid-cols-3 gap-3 text-center">{[['Received', d.total_received, 'text-emerald-600'], ['Pending', d.total_pending, 'text-red-600'], ['Billed', d.total_billed, '']].map(([l, v, c]) => <div key={l as string} className="card p-3"><p className={`truncate text-base font-bold ${c}`}>{money(v as number)}</p><p className="text-xs text-slate-500">{l}</p></div>)}</div>}
    {list.loading ? <Spinner /> : list.error ? <ErrorBox text={list.error} retry={list.reload} /> : items.length === 0 ? <Empty text="No clients yet. Tap + to add one." /> :
      <div className="card divide-y divide-slate-100 dark:divide-slate-800">{items.map(c => <Link key={c.id} to={`/clients/${c.id}`} className="flex items-center gap-3 p-3 active:bg-slate-50 dark:active:bg-slate-800">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-navy-50 font-semibold text-navy dark:bg-slate-800 dark:text-blue-400">{c.name[0]?.toUpperCase()}</div>
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{c.name}</p><p className="truncate text-xs text-slate-500">Received {money(c.received)}{c.next_reminder ? ` - SMS ${fmtDT(c.next_reminder)}` : ''}</p></div>
        <div className="text-right"><p className={`font-semibold ${c.pending > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{money(c.pending)}</p><p className="text-[11px] text-slate-400">pending</p></div></Link>)}</div>}</div>
    <Fab label="Add client" onClick={() => setAdd(true)} />{add && <ClientForm open onClose={() => setAdd(false)} init={null} onSaved={() => { list.reload(); toast('Client added') }} />}
    <Sheet open={!!review} onClose={() => setReview(null)} title="Review AI extraction"><p className="mb-3 text-sm text-slate-500">Detected {review?.document_type} · confidence {review?.confidence}. Check each value before approval.</p><Field label="Client match"><select className="input" value={reviewClient} onChange={e=>setReviewClient(e.target.value)}><option value="">Create or match from request details</option>{(list.data?.items||[]).map((c:any)=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></Field>{['client_name','business_name','pan','gstin','address','mobile','email','financial_year','document_type'].map(k=><Field key={k} label={k.replaceAll('_',' ')}><input className="input" value={reviewData[k]||''} onChange={e=>setReviewData({...reviewData,[k]:e.target.value})}/></Field>)}<button className="btn-primary w-full" disabled={aiBusy} onClick={approveRequestDoc}><Check size={18}/>Verify and attach to client</button></Sheet>
    </div>
}

export function ClientDetail() {
  const { id } = useParams(), nav = useNavigate(), toast = useToast(); const cl = useLoad(() => api(`/clients/${id}`), [id])
  const [entry, setEntry] = useState<any>(null), [rem, setRem] = useState<any>(null), [edit, setEdit] = useState(false), [del, setDel] = useState(false), [delE, setDelE] = useState<any>(null), [busy, setBusy] = useState(false)
  const c = cl.data
  if (cl.loading) return <Spinner />
  if (cl.error || !c) return <ErrorBox text={cl.error || 'Not found'} retry={cl.reload} />
  const run = async (fn: () => Promise<any>, ok?: string) => { setBusy(true); try { await fn(); if (ok) toast(ok); cl.reload() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) } }
  const sendNow = () => run(async () => { const r = await api(`/clients/${id}/send-now`, { method: 'POST' }); if (r.sent) toast('SMS sent'); else window.location.href = smsLink(r.phone, r.message) })
  const openRem = () => { const t = new Date(Date.now() + 86400000); t.setHours(10, 0, 0, 0); setRem({ when: new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16), repeat: 'none', message: '' }) }
  return <div><Header title={c.name} back right={<button aria-label="Edit client" className="grid h-10 w-10 place-items-center" onClick={() => setEdit(true)}><Pencil size={19} /></button>} />
    <div className="space-y-4 p-4">
      <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-sm text-slate-500"><Phone size={16} />{c.phone}</a>
      <div className="grid grid-cols-3 gap-3 text-center">{[['Billed', c.billed, ''], ['Received', c.received, 'text-emerald-600'], ['Pending', c.pending, c.pending > 0 ? 'text-red-600' : 'text-emerald-600']].map(([l, v, k]) => <div key={l as string} className="card p-3"><p className={`truncate text-base font-bold ${k}`}>{money(v as number)}</p><p className="text-xs text-slate-500">{l}</p></div>)}</div>
      <div className="grid grid-cols-2 gap-3"><button className="btn-ghost" onClick={() => setEntry({ kind: 'billed', amount: '', entry_date: today(), note: '' })}>+ Amount due</button><button className="btn-primary" onClick={() => setEntry({ kind: 'received', amount: '', entry_date: today(), note: '' })}>+ Amount received</button></div>
      <section><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Payment reminders</h2><button className="text-sm text-navy-700 dark:text-blue-400" onClick={openRem}>+ Schedule</button></div>
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">{c.reminders.length === 0 && <Empty text="No reminders scheduled." />}
          {c.reminders.map((r: any) => <div key={r.id} className="flex items-center gap-3 p-3"><Clock size={18} className="text-slate-400" /><div className="min-w-0 flex-1"><p className="text-sm font-medium">{fmtDT(r.send_at)}{r.repeat !== 'none' ? ` - ${r.repeat}` : ''}</p>
            {r.last_error && <p className="truncate text-xs text-red-500">{r.last_error}</p>}</div><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[r.status]}`}>{LABEL[r.status]}</span>
            <button aria-label="Delete reminder" className="grid h-9 w-9 place-items-center text-red-500" onClick={() => run(() => api(`/reminders/${r.id}`, { method: 'DELETE' }))}><Trash2 size={16} /></button></div>)}</div>
        <div className="mt-3 grid grid-cols-2 gap-2"><button className="btn-ghost w-full" disabled={busy || c.pending <= 0} onClick={sendNow}><MessageSquare size={18} />Send SMS</button><a aria-disabled={c.pending <= 0} className={`btn-ghost w-full ${c.pending <= 0 ? 'pointer-events-none opacity-50' : ''}`} href={c.pending > 0 ? whatsappLink(c.phone, c.default_message) : undefined} target="_blank" rel="noreferrer"><MessageCircle size={18} />WhatsApp</a></div>
        <p className="mt-2 text-xs text-slate-400">Message: {c.default_message}</p></section>
      <section><h2 className="mb-2 font-semibold">History</h2><div className="card divide-y divide-slate-100 dark:divide-slate-800">{c.entries.length === 0 && <Empty text="No entries yet." />}
        {c.entries.map((e: any) => <div key={e.id} className="flex items-center gap-3 p-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{e.kind === 'billed' ? 'Amount due' : 'Received'}</p><p className="truncate text-xs text-slate-500">{fmtDate(e.entry_date)}{e.note ? ` - ${e.note}` : ''}</p></div>
          <p className={`font-semibold ${e.kind === 'received' ? 'text-emerald-600' : ''}`}>{e.kind === 'received' ? '+' : ''}{money(e.amount)}</p><button aria-label="Delete entry" className="grid h-9 w-9 place-items-center text-red-500" onClick={() => setDelE(e)}><Trash2 size={16} /></button></div>)}</div></section>
      <button className="btn-ghost w-full text-red-600" onClick={() => setDel(true)}><Trash2 size={18} />Delete client</button></div>
    <Sheet open={!!entry} onClose={() => setEntry(null)} title={entry?.kind === 'received' ? 'Amount received' : 'Amount due'}>{entry && <>
      <Field label="Amount"><input autoFocus className="input" type="number" inputMode="decimal" min="0" step="0.01" value={entry.amount} onChange={e => setEntry({ ...entry, amount: e.target.value })} /></Field>
      <Field label="Date"><input className="input" type="date" value={entry.entry_date} onChange={e => setEntry({ ...entry, entry_date: e.target.value })} /></Field>
      <Field label="Note"><input className="input" value={entry.note} onChange={e => setEntry({ ...entry, note: e.target.value })} /></Field>
      <button className="btn-primary w-full" disabled={busy || !(Number(entry.amount) > 0)} onClick={() => run(async () => { await api(`/clients/${id}/entries`, { json: { ...entry, amount: Number(entry.amount) } }); setEntry(null) }, 'Saved')}>Save</button></>}</Sheet>
    <Sheet open={!!rem} onClose={() => setRem(null)} title="Schedule SMS reminder">{rem && <>
      <Field label="Send on"><input className="input" type="datetime-local" value={rem.when} onChange={e => setRem({ ...rem, when: e.target.value })} /></Field>
      <Field label="Repeat"><select className="input" value={rem.repeat} onChange={e => setRem({ ...rem, repeat: e.target.value })}><option value="none">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option></select></Field>
      <Field label="Custom message (optional)"><textarea className="input py-2" rows={3} placeholder="Use {name} and {pending}. Leave empty for the default message." value={rem.message} onChange={e => setRem({ ...rem, message: e.target.value })} /></Field>
      <p className="mb-3 text-xs text-slate-500">The pending amount is calculated at send time. If nothing is pending, no SMS is sent.</p>
      <button className="btn-primary w-full" disabled={busy || !rem.when} onClick={() => run(async () => { await api(`/clients/${id}/reminders`, { json: { send_at: new Date(rem.when).toISOString(), repeat: rem.repeat, message: rem.message } }); setRem(null) }, 'Reminder scheduled')}>Schedule</button></>}</Sheet>
    {edit && <ClientForm open onClose={() => setEdit(false)} init={{ id: c.id, name: c.name, phone: c.phone, notes: c.notes }} onSaved={() => { cl.reload(); toast('Saved') }} />}
    <Confirm open={!!delE} onClose={() => setDelE(null)} title="Delete entry?" text="This changes the pending amount." onYes={() => run(() => api(`/entries/${delE.id}`, { method: 'DELETE' }))} />
    <Confirm open={del} onClose={() => setDel(false)} title="Delete client?" text="All amounts and reminders of this client will be deleted." onYes={() => run(async () => { await api(`/clients/${id}`, { method: 'DELETE' }); nav('/clients', { replace: true }) })} /></div>
}
