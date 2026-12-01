import { useState } from 'react'
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { api, money, saveBlob } from '../api'
import { useLoad, useToast, Header, Spinner, ErrorBox, Empty } from '../ui'

const COL = ['#0B1F4D', '#2563EB', '#0EA5E9', '#14B8A6', '#F59E0B', '#EF4444', '#8B5CF6', '#64748B']
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function range(k: string, cs: string, ce: string): [string, string] {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth()
  if (k === 'month') return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))]
  if (k === 'prevmonth') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))]
  if (k === 'prevyear') return [`${y - 1}-01-01`, `${y - 1}-12-31`]
  if (k === 'custom') return [cs, ce]
  return [`${y}-01-01`, `${y}-12-31`]
}
const Box = ({ t, children }: { t: string; children: React.ReactNode }) => <div className="card p-4"><h2 className="mb-3 font-semibold">{t}</h2><div className="h-60">{children}</div></div>

export default function Reports() {
  const toast = useToast(); const [k, setK] = useState('year'), [cs, setCs] = useState(''), [ce, setCe] = useState('')
  const [s, e] = range(k, cs, ce), ready = !!s && !!e
  const r = useLoad(() => ready ? api(`/reports/summary?start=${s}&end=${e}`) : Promise.resolve(null), [s, e])
  const ledger = useLoad(() => api('/clients'), [])
  const d = r.data, tick = (v: number) => v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
  const ex = (f: string) => saveBlob(`/reports/export?format=${f}&start=${s}&end=${e}`, `report.${f}`).catch(x => toast(x.message, 'err'))
  const bar = (data: any[]) => <ResponsiveContainer><BarChart data={data}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={tick} width={36} /><Tooltip formatter={(v: any) => money(v)} /><Bar dataKey="total" fill="#2563EB" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
  const pie = (data: any[]) => <ResponsiveContainer><PieChart><Pie data={data} dataKey="total" nameKey="label" outerRadius={80} innerRadius={42}>{data.map((_, i) => <Cell key={i} fill={COL[i % COL.length]} />)}</Pie><Tooltip formatter={(v: any) => money(v)} /><Legend wrapperStyle={{ fontSize: 11 }} /></PieChart></ResponsiveContainer>
  return <div><Header title="Reports" /><div className="space-y-4 p-4">
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">{[['month', 'This month'], ['prevmonth', 'Previous month'], ['year', 'This year'], ['prevyear', 'Previous year'], ['custom', 'Custom']].map(([v, l]) => <button key={v} className={`chip ${k === v ? 'chip-on' : ''}`} onClick={() => setK(v)}>{l}</button>)}</div>
    {k === 'custom' && <div className="grid grid-cols-2 gap-3"><input type="date" className="input" value={cs} onChange={x => setCs(x.target.value)} /><input type="date" className="input" value={ce} onChange={x => setCe(x.target.value)} /></div>}
    <div className="flex gap-3"><button className="btn-ghost flex-1" disabled={!ready} onClick={() => ex('xlsx')}><FileSpreadsheet size={18} />Excel</button><button className="btn-ghost flex-1" disabled={!ready} onClick={() => ex('pdf')}><FileText size={18} />PDF</button></div>
    <section className="space-y-3"><div><h2 className="font-semibold">Client balance ledger</h2><p className="text-xs text-slate-500">Billed = amount to collect · Received = amount collected · Pending = Billed − Received (minimum 0)</p></div>
      {ledger.loading ? <Spinner /> : ledger.error ? <ErrorBox text={ledger.error} retry={ledger.reload} /> : ledger.data && <>
        <div className="grid grid-cols-3 gap-2 text-center">{[['Billed', ledger.data.total_billed, ''], ['Received', ledger.data.total_received, 'text-emerald-600'], ['Pending balance', ledger.data.total_pending, 'text-amber-600']].map(([label, amount, color]) => <div key={label as string} className="card p-3"><p className={`truncate text-base font-bold ${color}`}>{money(amount as number)}</p><p className="text-xs text-slate-500">{label}</p></div>)}</div>
        {(ledger.data.items || []).length === 0 ? <Empty text="No client balances recorded yet." /> : <div className="card overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="border-b border-slate-100 text-xs text-slate-500 dark:border-slate-800"><th className="p-3">Client</th><th className="p-3 text-right">Billed</th><th className="p-3 text-right">Received</th><th className="p-3 text-right">Pending</th></tr></thead><tbody>{ledger.data.items.map((client: any) => <tr key={client.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800"><td className="p-3 font-medium">{client.name}</td><td className="p-3 text-right">{money(client.billed)}</td><td className="p-3 text-right text-emerald-600">{money(client.received)}</td><td className={`p-3 text-right font-semibold ${client.pending > 0 ? 'text-amber-600' : ''}`}>{money(client.pending)}</td></tr>)}</tbody><tfoot><tr className="font-semibold"><td className="p-3">Total</td><td className="p-3 text-right">{money(ledger.data.total_billed)}</td><td className="p-3 text-right text-emerald-600">{money(ledger.data.total_received)}</td><td className="p-3 text-right text-amber-600">{money(ledger.data.total_pending)}</td></tr></tfoot></table></div>}
      </>}
    </section>
    {!ready ? <Empty text="Pick a start and end date." /> : r.loading ? <Spinner /> : r.error ? <ErrorBox text={r.error} retry={r.reload} /> : d && <>
      <div className="card bg-gradient-to-br from-navy to-navy-700 p-5 text-white"><p className="text-sm text-white/70">Total paid ({s} to {e})</p><p className="text-3xl font-bold">{money(d.total_paid)}</p></div>
      {d.by_month.length === 0 ? <Empty text="No paid payments in this period." /> : <div className="grid gap-4 md:grid-cols-2">
        <Box t="Monthly spending">{bar(d.by_month)}</Box>
        <Box t="Monthly expense trend"><ResponsiveContainer><LineChart data={d.by_month}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={tick} width={36} /><Tooltip formatter={(v: any) => money(v)} /><Line dataKey="total" stroke="#0B1F4D" strokeWidth={3} dot /></LineChart></ResponsiveContainer></Box>
        <Box t="Yearly spending">{bar(d.by_year)}</Box><Box t="By category">{pie(d.by_category)}</Box><Box t="By payment method">{bar(d.by_method)}</Box>
        <Box t="Paid vs pending vs failed">{pie(d.by_status)}</Box></div>}</>}
  </div></div>
}
