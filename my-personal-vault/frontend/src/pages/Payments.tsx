import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, SlidersHorizontal, Receipt, Pencil, Trash2, Download, Eye } from 'lucide-react'
import { api, blobOf, fmtDate, money, saveBlob } from '../api'
import { useLoad, useToast, Header, Fab, Sheet, Confirm, Field, StatusBadge, Spinner, Empty, ErrorBox } from '../ui'
import { PdfView, ImageView } from '../viewers'

export const PAY_CATS = ['Rent', 'Electricity', 'Water', 'Internet', 'Mobile Recharge', 'Shopping', 'Education', 'Travel', 'Insurance', 'EMI/Loan', 'Subscription', 'Medical', 'Other']
const METHODS = ['Cash', 'UPI', 'Credit Card', 'Debit Card', 'Net Banking', 'Bank Transfer', 'Wallet', 'Cheque', 'Other'], STATUSES = ['Paid', 'Pending', 'Failed']
const today = () => new Date().toISOString().slice(0, 10)
const blank = () => ({ transaction_id: '', payment_date: today(), description: '', category: 'Other', amount: '', method: 'UPI', reference: '', status: 'Paid', notes: '' })

export default function Payments() {
  const toast = useToast(); const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState(sp.get('q') || ''), [dq, setDq] = useState(q), [sort, setSort] = useState('date'), [order, setOrder] = useState('desc')
  const [f, setF] = useState<any>({ status: sp.get('status') || '', category: '', month: '', year: '', date_from: '', date_to: '' }), [showF, setShowF] = useState(false)
  const [form, setForm] = useState<any>(null), [file, setFile] = useState<File | null>(null), [sel, setSel] = useState<any>(null), [del, setDel] = useState(false), [busy, setBusy] = useState(false)
  const [rec, setRec] = useState<{ blob: Blob; url: string } | null>(null)
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t) }, [q])
  useEffect(() => { if (sp.get('add')) { setForm(blank()); setSp({}, { replace: true }) } }, []) // eslint-disable-line
  const p = new URLSearchParams({ sort, order, limit: '200' }); if (dq) p.set('q', dq); for (const k of Object.keys(f)) if (f[k]) p.set(k, f[k])
  const list = useLoad(() => api('/payments?' + p), [p.toString()])
  const items: any[] = list.data?.items || [], active = Object.values(f).filter(Boolean).length
  const save = async () => { setBusy(true); try {
      const body = { ...form, amount: Number(form.amount), transaction_id: form.transaction_id || null }
      const r = form.id ? await api(`/payments/${form.id}`, { method: 'PUT', json: body }) : await api('/payments', { json: body })
      if (file) { const fd = new FormData(); fd.append('file', file); await api(`/payments/${r.id}/receipt`, { method: 'PUT', form: fd }) }
      toast(form.id ? 'Payment updated' : 'Payment added'); setForm(null); setFile(null); setSel(null); list.reload() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) } }
  const status = async (s: string) => { try { setSel(await api(`/payments/${sel.id}/status?status=${s}`, { method: 'PATCH' })); list.reload() } catch (e: any) { toast(e.message, 'err') } }
  const remove = async () => { try { await api(`/payments/${sel.id}`, { method: 'DELETE' }); toast('Payment deleted'); setSel(null); list.reload() } catch (e: any) { toast(e.message, 'err') } }
  const viewReceipt = async () => { try { const b = await blobOf(`/payments/${sel.id}/receipt`); setRec({ blob: b, url: URL.createObjectURL(b) }) } catch (e: any) { toast(e.message, 'err') } }
  const closeRec = () => { if (rec) URL.revokeObjectURL(rec.url); setRec(null) }
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value })
  const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i)
  return <div><Header title="Payments" right={<button aria-label="Filters" className="relative grid h-10 w-10 place-items-center" onClick={() => setShowF(true)}><SlidersHorizontal size={20} />{active > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-500" />}</button>} />
    <div className="space-y-3 p-4">
      <div className="relative"><Search size={18} className="absolute left-3 top-3.5 text-slate-400" /><input className="input pl-10" placeholder="Search description, transaction ID, reference" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="flex items-center justify-between text-sm text-slate-500"><span>{list.data?.total ?? 0} payments</span><div className="flex gap-2">
        <select className="rounded-lg bg-transparent py-1" value={sort} onChange={e => setSort(e.target.value)}><option value="date">Date</option><option value="amount">Amount</option><option value="description">Description</option><option value="status">Status</option></select>
        <button className="chip min-h-[32px]" onClick={() => setOrder(order === 'asc' ? 'desc' : 'asc')}>{order === 'asc' ? 'Asc' : 'Desc'}</button></div></div>
      {list.loading ? <Spinner /> : list.error ? <ErrorBox text={list.error} retry={list.reload} /> : items.length === 0 ? <Empty text="No payments found. Tap + to add one." /> :
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">{items.map(x => <button key={x.id} onClick={() => setSel(x)} className="flex w-full items-center gap-3 p-3 text-left active:bg-slate-50 dark:active:bg-slate-800">
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{x.description}</p><p className="truncate text-xs text-slate-500">{x.category} - {fmtDate(x.payment_date)} - {x.transaction_id}</p></div>
          <div className="text-right"><p className="font-semibold">{money(x.amount)}</p><StatusBadge s={x.status} /></div>{x.receipt && <Receipt size={16} className="text-slate-400" />}</button>)}</div>}</div>
    <Fab label="Add payment" onClick={() => { setFile(null); setForm(blank()) }} />
    <Sheet open={showF} onClose={() => setShowF(false)} title="Filters">
      <Field label="Status"><select className="input" value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="">All</option>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></Field>
      <Field label="Category"><select className="input" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}><option value="">All</option>{PAY_CATS.map(s => <option key={s}>{s}</option>)}</select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Month"><select className="input" value={f.month} onChange={e => setF({ ...f, month: e.target.value })}><option value="">Any</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2000, i).toLocaleString(undefined, { month: 'long' })}</option>)}</select></Field>
        <Field label="Year"><select className="input" value={f.year} onChange={e => setF({ ...f, year: e.target.value })}><option value="">Any</option>{years.map(y => <option key={y}>{y}</option>)}</select></Field>
        <Field label="From"><input type="date" className="input" value={f.date_from} onChange={e => setF({ ...f, date_from: e.target.value })} /></Field>
        <Field label="To"><input type="date" className="input" value={f.date_to} onChange={e => setF({ ...f, date_to: e.target.value })} /></Field></div>
      <div className="flex gap-3"><button className="btn-ghost flex-1" onClick={() => setF({ status: '', category: '', month: '', year: '', date_from: '', date_to: '' })}>Reset</button><button className="btn-primary flex-1" onClick={() => setShowF(false)}>Apply</button></div></Sheet>
    <Sheet open={!!sel && !form} onClose={() => setSel(null)} title="Payment">{sel && <>
      <div className="mb-4 text-center"><p className="text-3xl font-bold">{money(sel.amount)}</p><p className="text-slate-500">{sel.description}</p></div>
      <dl className="mb-4 space-y-2 text-sm">{[['Transaction ID', sel.transaction_id], ['Date', fmtDate(sel.payment_date)], ['Category', sel.category], ['Method', sel.method || '-'], ['Reference', sel.reference || '-'], ['Notes', sel.notes || '-']].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
      <p className="label">Status</p><div className="mb-4 grid grid-cols-3 gap-2">{STATUSES.map(s => <button key={s} onClick={() => status(s)} className={`chip justify-center ${sel.status === s ? 'chip-on' : ''}`}>{s}</button>)}</div>
      {sel.receipt ? <div className="mb-3 flex gap-2"><button className="btn-ghost flex-1" onClick={viewReceipt}><Eye size={18} />View receipt</button><button className="btn-ghost flex-1" onClick={() => saveBlob(`/payments/${sel.id}/receipt?download=true`, 'receipt').catch(e => toast(e.message, 'err'))}><Download size={18} />Download</button></div> : <p className="mb-3 text-sm text-slate-400">No receipt attached. Edit the payment to add one.</p>}
      <div className="flex gap-3"><button className="btn-ghost flex-1" onClick={() => { setFile(null); setForm({ ...sel, transaction_id: sel.transaction_id, amount: String(sel.amount) }) }}><Pencil size={18} />Edit</button><button className="btn-danger flex-1" onClick={() => setDel(true)}><Trash2 size={18} />Delete</button></div></>}</Sheet>
    <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit payment' : 'Add payment'}>{form && <>
      <Field label="Description"><input className="input" value={form.description} onChange={set('description')} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Date"><input className="input" type="date" value={form.payment_date} onChange={set('payment_date')} /></Field>
        <Field label="Category"><select className="input" value={form.category} onChange={set('category')}>{PAY_CATS.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Method"><select className="input" value={form.method} onChange={set('method')}>{METHODS.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Status"><select className="input" value={form.status} onChange={set('status')}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Transaction ID"><input className="input" placeholder="Auto-generated" value={form.transaction_id} onChange={set('transaction_id')} /></Field></div>
      <Field label="Reference"><input className="input" value={form.reference} onChange={set('reference')} /></Field>
      <Field label="Notes"><textarea className="input py-2" rows={2} value={form.notes} onChange={set('notes')} /></Field>
      <Field label="Receipt (PDF or image)"><input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => setFile(e.target.files?.[0] || null)} className="text-sm" /></Field>
      <button className="btn-primary w-full" disabled={busy || !form.description.trim() || !(Number(form.amount) > 0)} onClick={save}>{busy ? 'Saving...' : 'Save payment'}</button></>}</Sheet>
    {rec && <div className="fixed inset-0 z-[160] flex flex-col bg-slate-100 dark:bg-slate-950"><div className="flex items-center justify-between bg-white p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] dark:bg-slate-900"><b>Receipt</b><button className="btn-ghost min-h-[40px]" onClick={closeRec}>Close</button></div>
      <div className="min-h-0 flex-1 overflow-auto">{rec.blob.type === 'application/pdf' ? <PdfView blob={rec.blob} /> : <ImageView url={rec.url} />}</div></div>}
    <Confirm open={del} onClose={() => setDel(false)} onYes={remove} title="Delete payment?" text="This deletes the payment record and its receipt." />
  </div>
}
