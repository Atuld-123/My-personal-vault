import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, FileText, Mail, MessageCircle, Plus, Sparkles } from 'lucide-react'
import { api, fmtDate, money, saveBlob } from '../api'
import { useLoad, useToast, Header, Sheet, Field, Spinner, Empty, ErrorBox } from '../ui'

const today = () => new Date().toISOString().slice(0, 10)
const blank = (client_id = '', service_name = '') => ({ client_id, invoice_date: today(), service_name, description: '', amount: '', discount: '0', tax_mode: 'none', tax_rate: '0' })

export default function Invoices() {
  const toast = useToast(), [sp] = useSearchParams()
  const list = useLoad(() => api('/invoices'), []), clients = useLoad(() => api('/client-profiles'), [])
  const [form, setForm] = useState<any>(null), [busy, setBusy] = useState(false), [paid, setPaid] = useState<Record<number, string>>({})
  const clientItems: any[] = clients.data?.items || [], items: any[] = list.data?.items || []
  const clientMap = useMemo(() => new Map(clientItems.map(c => [c.id, c])), [clientItems])
  const save = async () => {
    if (!form) return
    setBusy(true)
    try {
      const body = { ...form, client_id: Number(form.client_id), amount: Number(form.amount), discount: Number(form.discount || 0), tax_rate: Number(form.tax_rate || 0) }
      await api('/invoices', { json: body }); setForm(null); list.reload(); toast('Invoice draft saved. Review and approve it before generating the PDF.')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  const suggest = async () => {
    if (!form?.service_name) return
    setBusy(true)
    try { const r = await api('/invoices/suggest', { json: { service_name: form.service_name, notes: form.description } }); setForm({ ...form, service_name: r.service_name, description: r.description }) }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  const approve = async (id: number) => { try { await api(`/invoices/${id}/approve`, { method: 'POST' }); list.reload(); toast('Invoice approved') } catch (e: any) { toast(e.message, 'err') } }
  const savePaid = async (x: any) => { try { await api(`/invoices/${x.id}/payment`, { method: 'PATCH', json: { paid_amount: Number(paid[x.id] ?? x.paid_amount) } }); list.reload(); toast('Payment status updated') } catch (e: any) { toast(e.message, 'err') } }
  const openDraft = () => setForm(blank(sp.get('client_id') || '', sp.get('service') || ''))
  return <div><Header title="Invoices" right={<button className="btn-primary min-h-[40px]" onClick={openDraft}><Plus size={18} />New draft</button>} />
    <div className="space-y-4 p-4">
      <div className="card flex flex-wrap items-center justify-between gap-2 p-3"><p className="text-sm text-slate-500">Invoice PDF becomes available only after admin approval.</p><button className="btn-ghost" onClick={() => saveBlob('/invoices/export.csv', 'invoices.csv').catch(e => toast(e.message, 'err'))}>Export CSV</button></div>
      {list.loading ? <Spinner /> : list.error ? <ErrorBox text={list.error} retry={list.reload} /> : items.length === 0 ? <Empty text="No invoices yet. Create a draft to start an invoice history." /> : <div className="space-y-3">{items.map(x => { const c = x.client || clientMap.get(x.client_id) || {}; const remaining = Math.max(0, Number(x.total) - Number(x.paid_amount)); return <article key={x.id} className="card space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold">{x.invoice_number} · {x.service_name}</p><p className="text-sm text-slate-500">{c.name || 'Client'} · {fmtDate(x.invoice_date)}</p></div><div className="flex gap-2"><span className={`rounded-full px-2 py-1 text-xs ${x.approval_status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{x.approval_status === 'approved' ? 'Approved' : 'Needs approval'}</span><span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{x.payment_status}</span></div></div>
        <p className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{x.description}</p><div className="flex justify-between border-t border-slate-100 pt-2 text-sm dark:border-slate-800"><span>Total {money(Number(x.total))}</span><span>Paid {money(Number(x.paid_amount))} · Due {money(remaining)}</span></div>
        <div className="flex flex-wrap gap-2">{x.approval_status === 'pending' ? <button className="btn-primary" onClick={() => approve(x.id)}>Review &amp; approve</button> : <>
          <button className="btn-ghost" onClick={() => saveBlob(`/invoices/${x.id}/pdf`, `${x.invoice_number.replaceAll('/', '-')}.pdf`).catch(e => toast(e.message, 'err'))}><Download size={17} />PDF</button>
          <button className="btn-ghost" onClick={() => window.print()}><FileText size={17} />Print</button>
          {c.phone && <a className="btn-ghost" target="_blank" rel="noreferrer" href={`https://wa.me/${String(c.phone).replace(/\D/g, '')}?text=${encodeURIComponent(`Invoice ${x.invoice_number} for ${x.service_name}. Total: ${money(Number(x.total))}. Please see the attached invoice PDF.`)}`}><MessageCircle size={17} />WhatsApp</a>}
          {c.email && <a className="btn-ghost" href={`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(`Invoice ${x.invoice_number}`)}&body=${encodeURIComponent(`Dear ${c.name},\n\nPlease find invoice ${x.invoice_number} for ${x.service_name}, total ${money(Number(x.total))}.\n\nRegards,\nAdv. Chandan Dubey`)}`}><Mail size={17} />Email</a>}
          <input className="input max-w-40" aria-label="Amount received" type="number" min="0" max={x.total} step="0.01" placeholder="Paid amount" value={paid[x.id] ?? x.paid_amount} onChange={e => setPaid({ ...paid, [x.id]: e.target.value })} /><button className="btn-ghost" onClick={() => savePaid(x)}>Update payment</button>
        </>}</div><p className="text-xs text-slate-400">Share links open WhatsApp/email with a message; attach the downloaded PDF before sending.</p>
      </article>})}</div>}
    </div>
    <Sheet open={!!form} onClose={() => setForm(null)} title="Create invoice draft">{form && <>
      <Field label="Client"><select className="input" value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}><option value="">Select a client</option>{clientItems.map(c => <option key={c.id} value={c.id}>{c.client_code} · {c.name}</option>)}</select></Field>
      <Field label="Invoice date"><input className="input" type="date" value={form.invoice_date} onChange={e => setForm({ ...form, invoice_date: e.target.value })} /></Field>
      <Field label="Service name"><input className="input" value={form.service_name} onChange={e => setForm({ ...form, service_name: e.target.value })} placeholder="GST Return Filing" /></Field>
      <Field label="Service description"><textarea className="input py-2" rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
      <button className="btn-ghost mb-3 w-full" disabled={busy || !form.service_name} onClick={suggest}><Sparkles size={18} />Improve description with AI</button>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount"><input className="input" type="number" min="0.01" step="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></Field><Field label="Discount"><input className="input" type="number" min="0" step="0.01" value={form.discount} onChange={e => setForm({ ...form, discount: e.target.value })} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="GST type"><select className="input" value={form.tax_mode} onChange={e => setForm({ ...form, tax_mode: e.target.value })}><option value="none">No GST</option><option value="cgst_sgst">CGST + SGST</option><option value="igst">IGST</option></select></Field><Field label="GST rate %"><input className="input" type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={e => setForm({ ...form, tax_rate: e.target.value })} /></Field></div>
      <p className="mb-3 text-xs text-slate-500">AI never chooses tax rates or fees. Verify all figures before saving and approving.</p>
      <button className="btn-primary w-full" disabled={busy || !form.client_id || !form.service_name || !form.description || !(Number(form.amount) > 0)} onClick={save}>{busy ? 'Saving...' : 'Save draft for approval'}</button>
    </>}</Sheet>
  </div>
}
