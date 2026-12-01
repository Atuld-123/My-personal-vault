import { useState, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, Search, Upload, Plus, ScanLine, BarChart3, FileText, Wallet, IndianRupee, Clock, HardDrive, Eye, Receipt, User, Users } from 'lucide-react'
import { api, fmtDate, fmtSize, money } from '../api'
import { useAuth } from '../auth'
import { useLoad, FileIcon, StatusBadge, Spinner, ErrorBox, Empty } from '../ui'

export default function Home() {
  const { user } = useAuth(); const nav = useNavigate(); const [q, setQ] = useState('')
  const { data: d, loading, error, reload } = useLoad(() => api('/dashboard'), [])
  const go = (e: FormEvent) => { e.preventDefault(); if (q.trim()) nav('/search?q=' + encodeURIComponent(q.trim())) }
  const stats = d ? [{ l: 'Documents', v: d.total_documents, I: FileText }, { l: 'Payments', v: d.total_payments, I: Wallet }, { l: 'Total paid', v: money(d.total_paid), I: IndianRupee },
    { l: 'Pending', v: d.pending_payments, I: Clock }, { l: 'Storage', v: fmtSize(d.storage_bytes), I: HardDrive }, { l: 'Client dues', v: money(d.client_pending), I: Users }] : []
  const actions = [{ l: 'Upload', I: Upload, to: '/upload' }, { l: 'Add payment', I: Plus, to: '/payments?add=1' }, { l: 'Scan', I: ScanLine, to: '/upload?scan=1' }, { l: 'Reports', I: BarChart3, to: '/reports' }, { l: 'Clients', I: Users, to: '/clients' }]
  return <div>
    <div className="rounded-b-3xl bg-gradient-to-br from-navy to-navy-700 px-4 pb-6 pt-[calc(1rem+env(safe-area-inset-top))] text-white md:rounded-3xl md:mt-4">
      <div className="flex items-center justify-between"><div><p className="text-sm text-white/70">Welcome back</p><h1 className="text-xl font-semibold">{user?.name}</h1></div>
        <div className="flex gap-2"><button aria-label="Pending payments" onClick={() => nav(d?.due_reminders ? '/clients' : '/payments?status=Pending')} className="relative grid h-11 w-11 place-items-center rounded-full bg-white/15"><Bell size={20} />
          {!!(d?.pending_payments + (d?.due_reminders || 0)) && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px]">{d.pending_payments + (d.due_reminders || 0)}</span>}</button>
          <Link aria-label="Profile" to="/profile" className="grid h-11 w-11 place-items-center rounded-full bg-white/15"><User size={20} /></Link></div></div>
      <form onSubmit={go} className="relative mt-4"><Search size={18} className="absolute left-3 top-3.5 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search documents, payments, folders..." className="input pl-10 text-slate-900" /></form></div>
    {loading ? <Spinner /> : error ? <ErrorBox text={error} retry={reload} /> : d && <div className="space-y-6 p-4">
      <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-6 md:px-0">{stats.map(s => <div key={s.l} className="card min-w-[140px] flex-1 p-4"><s.I size={18} className="mb-2 text-navy-700 dark:text-blue-400" /><p className="truncate text-lg font-semibold">{s.v}</p><p className="text-xs text-slate-500">{s.l}</p></div>)}</div>
      <div className="grid grid-cols-5 gap-3">{actions.map(a => <Link key={a.l} to={a.to} className="card flex flex-col items-center gap-2 p-3 text-xs font-medium active:scale-95"><span className="grid h-11 w-11 place-items-center rounded-xl bg-navy-50 text-navy dark:bg-slate-800 dark:text-blue-400"><a.I size={20} /></span>{a.l}</Link>)}</div>
      <section><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent documents</h2><Link to="/documents" className="text-sm text-navy-700 dark:text-blue-400">See all</Link></div>
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">{d.recent_documents.length === 0 && <Empty text="No documents yet. Upload your first one." />}
          {d.recent_documents.map((x: any) => <Link key={x.id} to={`/doc/${x.id}`} className="flex items-center gap-3 p-3"><FileIcon mime={x.mime} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{x.title}</p>
            <p className="truncate text-xs text-slate-500">{x.category || 'Uncategorized'} - {fmtDate(x.created_at)}</p></div><Eye size={18} className="text-slate-400" /></Link>)}</div></section>
      <section><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Recent payments</h2><Link to="/payments" className="text-sm text-navy-700 dark:text-blue-400">See all</Link></div>
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">{d.recent_payments.length === 0 && <Empty text="No payments recorded yet." />}
          {d.recent_payments.map((p: any) => <Link key={p.id} to="/payments" className="flex items-center gap-3 p-3"><div className="min-w-0 flex-1"><p className="truncate font-medium">{p.description}</p>
            <p className="text-xs text-slate-500">{fmtDate(p.payment_date)}</p></div><div className="text-right"><p className="font-semibold">{money(p.amount)}</p><StatusBadge s={p.status} /></div>{p.receipt && <Receipt size={18} className="text-slate-400" />}</Link>)}</div></section></div>}</div>
}
