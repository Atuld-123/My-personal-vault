import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Upload, Tags, Folder, DatabaseBackup, HardDrive, Lock, Settings, LogOut, ChevronRight, Trash2, Pencil, Download, FileDown, Fingerprint, ShieldCheck } from 'lucide-react'
import { api, fmtDate, fmtSize, saveBlob } from '../api'
import { useAuth } from '../auth'
import { useLoad, useToast, Header, Sheet, Confirm, Field, Spinner, Empty, ErrorBox } from '../ui'
import { applyTheme, bioDisable, bioEnable, bioEnabled, bioSupported, getMode, setMode, Mode } from '../theme'

const MENU = [['upload', 'Upload Document', Upload, '/upload'], ['categories', 'Categories', Tags], ['folders', 'Folders', Folder], ['backup', 'Backup & Restore', DatabaseBackup],
  ['storage', 'Storage', HardDrive], ['security', 'Security Settings', Lock], ['app', 'App Settings', Settings], ['export', 'Export Personal Data', FileDown], ['privacy', 'Privacy', ShieldCheck]] as const

function Folders() {
  const toast = useToast(), fl = useLoad(() => api('/folders'), []); const [ed, setEd] = useState<any>(null), [del, setDel] = useState<any>(null)
  const go = async () => { try { ed.id ? await api(`/folders/${ed.id}`, { method: 'PATCH', json: { name: ed.name } }) : await api('/folders', { json: { name: ed.name } }); setEd(null); fl.reload() } catch (e: any) { toast(e.message, 'err') } }
  return <div className="space-y-3">{fl.loading ? <Spinner /> : fl.error ? <ErrorBox text={fl.error} /> : (fl.data || []).length === 0 ? <Empty text="No folders yet." /> :
    <div className="card divide-y divide-slate-100 dark:divide-slate-800">{fl.data.map((f: any) => <div key={f.id} className="flex items-center gap-2 p-3"><Folder className="text-amber-500" /><Link to={`/documents?folder=${f.id}`} className="flex-1">{f.name}<span className="ml-2 text-xs text-slate-400">{f.documents}</span></Link>
      <button aria-label="Rename" className="grid h-10 w-10 place-items-center" onClick={() => setEd({ id: f.id, name: f.name })}><Pencil size={17} /></button><button aria-label="Delete" className="grid h-10 w-10 place-items-center text-red-500" onClick={() => setDel(f)}><Trash2 size={17} /></button></div>)}</div>}
    <button className="btn-primary w-full" onClick={() => setEd({ name: '' })}>New folder</button>
    <Sheet open={!!ed} onClose={() => setEd(null)} title={ed?.id ? 'Rename folder' : 'New folder'}><Field label="Name"><input autoFocus className="input" value={ed?.name || ''} onChange={e => setEd({ ...ed, name: e.target.value })} /></Field><button className="btn-primary w-full" disabled={!ed?.name?.trim()} onClick={go}>Save</button></Sheet>
    <Confirm open={!!del} onClose={() => setDel(null)} title="Delete folder?" text="Documents inside are kept and become unfiled." onYes={async () => { try { await api(`/folders/${del.id}`, { method: 'DELETE' }); fl.reload() } catch (e: any) { toast(e.message, 'err') } }} /></div>
}

function Backup() {
  const toast = useToast(), bl = useLoad(() => api('/backups'), []); const [busy, setBusy] = useState(false), [file, setFile] = useState<File | null>(null), [pass, setPass] = useState(''), [ask, setAsk] = useState(false)
  const create = async () => { setBusy(true); try { await api('/backups', { method: 'POST' }); toast('Backup created'); bl.reload() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) } }
  const restore = async () => { setBusy(true); try { const fd = new FormData(); fd.append('file', file!); fd.append('passphrase', pass); await api('/backups/restore', { form: fd }); toast('Restore complete'); setFile(null); bl.reload() } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) } }
  const last = bl.data?.[0]
  return <div className="space-y-4">
    <div className="card p-4"><p className="text-sm text-slate-500">Status</p><p className="font-semibold">{last ? `Last backup ${fmtDate(last.created_at)}` : 'No backup yet'}</p>
      <button className="btn-primary mt-3 w-full" disabled={busy} onClick={create}>{busy ? 'Working...' : 'Create backup now'}</button></div>
    <div className="card divide-y divide-slate-100 dark:divide-slate-800">{bl.loading ? <Spinner /> : (bl.data || []).length === 0 ? <Empty text="Backup history is empty." /> : bl.data.map((b: any) => <div key={b.id} className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{b.filename}</p><p className="text-xs text-slate-500">{fmtDate(b.created_at)} - {fmtSize(b.size)}</p></div>
      <button aria-label="Download backup" className="grid h-10 w-10 place-items-center" onClick={() => saveBlob(`/backups/${b.id}/download`, b.filename).catch(e => toast(e.message, 'err'))}><Download size={18} /></button></div>)}</div>
    <div className="card p-4"><h3 className="mb-2 font-semibold">Restore from a backup file</h3><input type="file" accept=".vault" className="mb-3 text-sm" onChange={e => setFile(e.target.files?.[0] || null)} />
      <input className="input mb-3" type="password" placeholder="Backup passphrase (leave empty to use server default)" value={pass} onChange={e => setPass(e.target.value)} />
      <button className="btn-danger w-full" disabled={!file || busy} onClick={() => setAsk(true)}>Restore backup</button></div>
    <div className="card p-4 text-sm text-slate-600 dark:text-slate-300"><h3 className="mb-1 font-semibold">Recovery instructions</h3><ol className="list-decimal space-y-1 pl-5"><li>Download backups and keep copies off this server (another device or cloud drive).</li><li>Backups are encrypted. Without the passphrase they cannot be opened, so store it safely.</li><li>To recover on a new server: deploy the app, create the owner account, then restore the .vault file here.</li><li>Restoring replaces your current documents and payments. A safety backup of the current state is made first.</li></ol></div>
    <Confirm open={ask} onClose={() => setAsk(false)} onYes={restore} yes="Restore" title="Replace current data?" text="All current documents, folders and payments will be replaced by the backup. A safety backup is created first." /></div>
}

function Security() {
  const { user, refreshUser } = useAuth(), toast = useToast(); const [cur, setCur] = useState(''), [nw, setNw] = useState(''), [pin, setPin] = useState(''), [lock, setLock] = useState(localStorage.getItem('vault_autolock') ?? '5'), [bio, setBio] = useState(bioEnabled())
  const wrap = (fn: () => Promise<any>, ok: string) => async () => { try { await fn(); toast(ok) } catch (e: any) { toast(e.message, 'err') } }
  return <div className="space-y-4">
    <div className="card p-4"><h3 className="mb-3 font-semibold">Change password</h3><Field label="Current password"><input className="input" type="password" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" /></Field>
      <Field label="New password (min 10 characters)"><input className="input" type="password" value={nw} onChange={e => setNw(e.target.value)} autoComplete="new-password" /></Field>
      <button className="btn-primary w-full" disabled={!cur || nw.length < 10} onClick={wrap(async () => { await api('/auth/change-password', { json: { current_password: cur, new_password: nw } }); setCur(''); setNw('') }, 'Password changed')}>Update password</button></div>
    <div className="card p-4"><h3 className="mb-1 font-semibold">PIN lock</h3><p className="mb-3 text-sm text-slate-500">{user?.has_pin ? 'PIN is on. It unlocks the app after auto-lock.' : 'Set a 4-8 digit PIN for quick unlock.'}</p>
      <input className="input mb-3" inputMode="numeric" maxLength={8} placeholder="4-8 digits" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
      <div className="flex gap-3"><button className="btn-primary flex-1" disabled={pin.length < 4} onClick={wrap(async () => { await api('/auth/pin', { method: 'PUT', json: { pin } }); setPin(''); await refreshUser() }, 'PIN saved')}>{user?.has_pin ? 'Change PIN' : 'Set PIN'}</button>
        {user?.has_pin && <button className="btn-ghost flex-1" onClick={wrap(async () => { await api('/auth/pin', { method: 'DELETE' }); await refreshUser() }, 'PIN removed')}>Remove</button>}</div></div>
    <div className="card p-4"><h3 className="mb-1 flex items-center gap-2 font-semibold"><Fingerprint size={18} />Biometric unlock</h3><p className="mb-3 text-sm text-slate-500">{bioSupported() ? 'Uses your phone fingerprint or face unlock to open the locked app. Works over HTTPS.' : 'Not available here (needs HTTPS and a supported device).'}</p>
      <button className="btn-ghost w-full" disabled={!bioSupported()} onClick={wrap(async () => { if (bio) { bioDisable(); setBio(false) } else { await bioEnable(); setBio(true) } }, bio ? 'Biometric off' : 'Biometric on')}>{bio ? 'Turn off' : 'Turn on'}</button></div>
    <div className="card p-4"><Field label="Auto-lock after inactivity"><select className="input" value={lock} onChange={e => { setLock(e.target.value); localStorage.setItem('vault_autolock', e.target.value) }}>
      <option value="1">1 minute</option><option value="5">5 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="0">Never</option></select></Field></div></div>
}

function AppSettings() {
  const toast = useToast(); const [m, setM] = useState<Mode>(getMode()), [cur, setCur] = useState(localStorage.getItem('vault_currency') || 'INR'), [n, setN] = useState(localStorage.getItem('vault_notify') === '1')
  const notify = async (on: boolean) => { if (on && 'Notification' in window && (await Notification.requestPermission()) !== 'granted') { toast('Notification permission denied', 'err'); return }
    setN(on); localStorage.setItem('vault_notify', on ? '1' : '0'); api('/settings', { method: 'PUT', json: { notifications: on ? '1' : '0' } }).catch(() => {}) }
  return <div className="card space-y-4 p-4"><Field label="Theme"><div className="grid grid-cols-3 gap-2">{(['light', 'dark', 'system'] as Mode[]).map(x => <button key={x} className={`chip justify-center capitalize ${m === x ? 'chip-on' : ''}`} onClick={() => { setM(x); setMode(x); applyTheme(x) }}>{x}</button>)}</div></Field>
    <Field label="Currency"><select className="input" value={cur} onChange={e => { setCur(e.target.value); localStorage.setItem('vault_currency', e.target.value) }}>{['INR', 'USD', 'EUR', 'GBP', 'AED', 'AUD', 'CAD'].map(c => <option key={c}>{c}</option>)}</select></Field>
    <label className="flex min-h-[44px] items-center justify-between"><span>Notifications</span><input type="checkbox" className="h-6 w-6" checked={n} onChange={e => notify(e.target.checked)} /></label></div>
}

export default function Profile() {
  const { section } = useParams(), nav = useNavigate(); const { user, logout } = useAuth(), toast = useToast()
  const dash = useLoad(() => section === 'storage' ? api('/dashboard') : Promise.resolve(null), [section]), cats = useLoad(() => section === 'categories' ? api('/categories') : Promise.resolve(null), [section])
  const [ask, setAsk] = useState(false); const fileRef = useRef(null)
  if (!section) return <div><Header title="Profile" /><div className="space-y-4 p-4">
    <div className="card flex items-center gap-4 p-4"><div className="grid h-14 w-14 place-items-center rounded-full bg-navy text-xl font-bold text-white dark:bg-blue-600">{user?.name?.[0]?.toUpperCase()}</div><div className="min-w-0"><p className="font-semibold">{user?.name}</p><p className="truncate text-sm text-slate-500">{user?.email}</p></div></div>
    <div className="card divide-y divide-slate-100 dark:divide-slate-800">{MENU.map(([k, l, I, to]) => <Link key={k} to={to || `/profile/${k}`} className="flex min-h-[52px] items-center gap-3 px-4"><I size={20} className="text-navy-700 dark:text-blue-400" /><span className="flex-1">{l}</span><ChevronRight size={18} className="text-slate-300" /></Link>)}</div>
    <button className="btn-ghost w-full text-red-600" onClick={() => setAsk(true)}><LogOut size={18} />Logout</button>
    <Confirm open={ask} onClose={() => setAsk(false)} onYes={logout} yes="Logout" title="Log out?" text="You will need to sign in again." /></div></div>
  const title = MENU.find(m => m[0] === section)?.[1] || 'Settings'; void fileRef
  return <div><Header title={title} back /><div className="p-4">
    {section === 'folders' && <Folders />}{section === 'backup' && <Backup />}{section === 'security' && <Security />}{section === 'app' && <AppSettings />}
    {section === 'categories' && (cats.loading ? <Spinner /> : <div className="card divide-y divide-slate-100 dark:divide-slate-800">{(cats.data || []).map((c: any) => <Link key={c.id} to={`/documents?category=${c.id}`} className="flex min-h-[48px] items-center justify-between px-4">{c.name}<ChevronRight size={18} className="text-slate-300" /></Link>)}</div>)}
    {section === 'storage' && (dash.loading ? <Spinner /> : dash.data && <div className="card space-y-2 p-5"><p className="text-3xl font-bold">{fmtSize(dash.data.storage_bytes)}</p><p className="text-sm text-slate-500">used by {dash.data.total_documents} documents and payment receipts</p></div>)}
    {section === 'export' && <div className="card space-y-3 p-5 text-sm"><p>Your complete data (records and files) can be exported as an encrypted backup file, or your payments as a spreadsheet.</p>
      <button className="btn-primary w-full" onClick={() => api('/backups', { method: 'POST' }).then(b => saveBlob(`/backups/${b.id}/download`, b.filename)).catch(e => toast(e.message, 'err'))}>Download full encrypted backup</button>
      <button className="btn-ghost w-full" onClick={() => saveBlob('/reports/export?format=xlsx&start=2000-01-01&end=2100-01-01', 'payments.xlsx').catch(e => toast(e.message, 'err'))}>Download all payments (Excel)</button></div>}
    {section === 'privacy' && <div className="card space-y-2 p-5 text-sm text-slate-600 dark:text-slate-300"><p>Your documents are stored on your own server and are only served to you after sign-in. They are never reachable through public links.</p><p>Nothing is sent to third parties. Sharing only happens when you tap Share on a document.</p><p>Auto-lock, PIN and biometrics protect the app on this device if your phone is picked up while signed in.</p></div>}
    {!MENU.some(m => m[0] === section) && <button className="btn-ghost" onClick={() => nav('/profile')}>Back</button>}</div></div>
}
