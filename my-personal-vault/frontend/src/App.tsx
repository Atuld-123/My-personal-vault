import { useEffect, useRef, useState, FormEvent } from 'react'
import { NavLink, Outlet, Route, Routes, useLocation, Navigate } from 'react-router-dom'
import { Home as HomeIcon, FileText, Wallet, BarChart3, User as UserIcon, PanelLeftClose, PanelLeftOpen, Upload, Users, ShieldCheck, Fingerprint, Eye, EyeOff } from 'lucide-react'
import { useAuth } from './auth'
import { api, setToken } from './api'
import { useToast } from './ui'
import { bioEnabled, bioUnlock } from './theme'
import Home from './pages/Home'
import Documents from './pages/Documents'
import UploadPage from './pages/Upload'
import Viewer from './pages/Viewer'
import Payments from './pages/Payments'
import Reports from './pages/Reports'
import Profile from './pages/Profile'
import Search from './pages/Search'
import { Clients, ClientDetail } from './pages/Clients'

const NAV = [{ to: '/', label: 'Home', Icon: HomeIcon }, { to: '/documents', label: 'Documents', Icon: FileText }, { to: '/payments', label: 'Payments', Icon: Wallet },
  { to: '/reports', label: 'Reports', Icon: BarChart3 }, { to: '/profile', label: 'Profile', Icon: UserIcon }]

function AuthScreen() {
  const { login, register } = useAuth(); const toast = useToast()
  const [mode, setMode] = useState<'in' | 'up'>('in'), [name, setName] = useState(''), [email, setEmail] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false), [resetSecret, setResetSecret] = useState(''), [showPassword, setShowPassword] = useState(false)
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true)
    try { mode === 'in' ? await login(email, pw) : await register(name, email, pw) } catch (x: any) { toast(x.message, 'err') } finally { setBusy(false) } }
  const resetPassword = async (e: FormEvent) => { e.preventDefault(); setBusy(true)
    try {
      await api('/auth/reset-password', { json: { email, reset_secret: resetSecret, new_password: pw } })
      toast('Password reset. You can now sign in.', 'ok'); setForgot(false); setPw(''); setResetSecret('')
    } catch (x: any) { toast(x.message, 'err') } finally { setBusy(false) } }
  return <div className="flex min-h-full flex-col justify-center bg-gradient-to-br from-navy to-navy-700 p-6 pt-[calc(1.5rem+env(safe-area-inset-top))]">
    <div className="mx-auto w-full max-w-sm">
      <div className="mb-8 text-center text-white"><img src="/icon-192.png" alt="" className="mx-auto mb-4 h-20 w-20 rounded-2xl shadow-xl" /><h1 className="text-2xl font-bold">My Personal Vault</h1>
        <p className="text-sm text-white/70">Your private documents and payments</p></div>
      {forgot ? <form onSubmit={resetPassword} className="card space-y-3 p-5">
        <h2 className="text-center font-semibold">Reset your password</h2>
        <input className="input" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" />
        <div className="relative"><input className="input pr-12" type={showPassword ? 'text' : 'password'} placeholder="New password (min 10 characters)" value={pw} onChange={e => setPw(e.target.value)} required minLength={10} autoComplete="new-password" />
          <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-2 grid w-10 place-items-center text-slate-500">{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
        <input className="input" type="password" placeholder="Recovery secret" value={resetSecret} onChange={e => setResetSecret(e.target.value)} required autoComplete="off" />
        <p className="text-xs text-slate-500">Password reset uses the recovery secret configured by the vault owner in the hosting settings. No reset email is sent.</p>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait...' : 'Reset password'}</button>
        <button type="button" className="w-full text-sm text-slate-500" onClick={() => { setForgot(false); setPw(''); setResetSecret('') }}>Back to sign in</button>
      </form> : <form onSubmit={submit} className="card space-y-3 p-5">
        {mode === 'up' && <input className="input" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} required autoComplete="name" />}
        <input className="input" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" />
        <div className="relative"><input className="input pr-12" type={showPassword ? 'text' : 'password'} placeholder={mode === 'up' ? 'Password (min 10 characters)' : 'Password'} value={pw} onChange={e => setPw(e.target.value)} required minLength={mode === 'up' ? 10 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
          <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-2 grid w-10 place-items-center text-slate-500">{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait...' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
        {mode === 'in' && <button type="button" className="w-full text-sm text-slate-500 underline" onClick={() => { setForgot(true); setPw('') }}>Forgot password?</button>}
        <button type="button" className="w-full text-sm text-slate-500" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'First time? Create the owner account' : 'Have an account? Sign in'}</button>
      </form>}</div></div>
}

function LockScreen() {
  const { user, setLocked, login, logout } = useAuth(); const toast = useToast()
  const [v, setV] = useState(''), [usePw, setUsePw] = useState(!user?.has_pin), [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true)
    try { if (usePw) await login(user!.email, v); else { await api('/auth/pin/verify', { json: { pin: v } }); setLocked(false) } }
    catch (x: any) { toast(x.message, 'err'); setV('') } finally { setBusy(false) } }
  const bio = async () => { try { await bioUnlock(); setLocked(false) } catch { toast('Biometric unlock failed', 'err') } }
  return <div className="fixed inset-0 z-[400] flex flex-col items-center justify-center bg-gradient-to-br from-navy to-navy-700 p-6 text-white">
    <ShieldCheck size={48} className="mb-3" /><h1 className="text-xl font-semibold">Vault locked</h1><p className="mb-6 text-sm text-white/70">{usePw ? 'Enter your password' : 'Enter your PIN'}</p>
    <form onSubmit={submit} className="w-full max-w-xs space-y-3">
      <input autoFocus className="input text-center text-slate-900" type="password" inputMode={usePw ? 'text' : 'numeric'} value={v} onChange={e => setV(e.target.value)} placeholder={usePw ? 'Password' : 'PIN'} />
      <button className="btn w-full bg-white text-navy" disabled={busy || !v}>Unlock</button></form>
    {bioEnabled() && <button className="btn mt-3 border border-white/40 text-white" onClick={bio}><Fingerprint size={20} /> Use biometrics</button>}
    <div className="mt-6 flex gap-6 text-sm text-white/70">{user?.has_pin && <button onClick={() => { setUsePw(!usePw); setV('') }}>{usePw ? 'Use PIN' : 'Use password'}</button>}<button onClick={logout}>Sign out</button></div></div>
}

function Shell() {
  const { user, locked, setLocked } = useAuth(); const loc = useLocation()
  const [collapsed, setCollapsed] = useState(localStorage.getItem('vault_sidebar') === '1')
  const last = useRef(Date.now())
  useEffect(() => { const t = () => { last.current = Date.now() }; const ev = ['pointerdown', 'keydown', 'scroll', 'touchstart']
    ev.forEach(e => window.addEventListener(e, t, { passive: true }))
    const id = setInterval(() => { const m = Number(localStorage.getItem('vault_autolock') ?? 5)
      if (m > 0 && Date.now() - last.current > m * 60000 && !locked) setLocked(true) }, 10000)
    const vis = () => { if (!document.hidden) { const m = Number(localStorage.getItem('vault_autolock') ?? 5); if (m > 0 && Date.now() - last.current > m * 60000) setLocked(true) } }
    document.addEventListener('visibilitychange', vis)
    return () => { ev.forEach(e => window.removeEventListener(e, t)); clearInterval(id); document.removeEventListener('visibilitychange', vis) } }, [locked, setLocked])
  useEffect(() => { const id = setInterval(() => { if (!locked) api('/auth/refresh', { method: 'POST' }).then(r => setToken(r.token)).catch(() => {}) }, 10 * 60000); return () => clearInterval(id) }, [locked])
  const fullscreen = loc.pathname.startsWith('/doc/')
  const link = (collapsedMode: boolean) => ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 min-h-[44px] text-sm font-medium ${isActive ? 'bg-navy text-white dark:bg-blue-600' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'} ${collapsedMode ? 'justify-center' : ''}`
  return <div className="flex h-full">
    {locked && <LockScreen />}
    <aside className={`hidden shrink-0 flex-col border-r border-slate-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 md:flex ${collapsed ? 'w-[72px]' : 'w-60'}`}>
      <div className="mb-4 flex items-center gap-2 px-1"><img src="/icon-192.png" className="h-9 w-9 rounded-xl" alt="" />{!collapsed && <span className="font-semibold">My Vault</span>}</div>
      <nav className="flex-1 space-y-1">{NAV.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={link(collapsed)} title={n.label}><n.Icon size={20} />{!collapsed && n.label}</NavLink>)}
        <NavLink to="/upload" className={link(collapsed)} title="Upload"><Upload size={20} />{!collapsed && 'Upload'}</NavLink>
        <NavLink to="/clients" className={link(collapsed)} title="Clients"><Users size={20} />{!collapsed && 'Clients'}</NavLink></nav>
      <button className="btn-ghost" aria-label="Toggle sidebar" onClick={() => { setCollapsed(!collapsed); localStorage.setItem('vault_sidebar', collapsed ? '0' : '1') }}>{collapsed ? <PanelLeftOpen size={18} /> : <><PanelLeftClose size={18} /> Collapse</>}</button>
      {!collapsed && <p className="mt-3 truncate px-1 text-xs text-slate-400">{user?.email}</p>}
    </aside>
    <main className={`min-w-0 flex-1 overflow-y-auto ${fullscreen ? '' : 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
      <div key={loc.pathname} className="mx-auto min-h-full max-w-5xl animate-fade"><Outlet /></div></main>
    {!fullscreen && <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 md:hidden">
      {NAV.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-navy dark:text-blue-400' : 'text-slate-400'}`}><n.Icon size={22} />{n.label}</NavLink>)}</nav>}
  </div>
}

export default function App() {
  const { user, ready } = useAuth()
  if (!ready) return null
  if (!user) return <AuthScreen />
  return <Routes><Route element={<Shell />}>
    <Route index element={<Home />} /><Route path="documents" element={<Documents />} /><Route path="upload" element={<UploadPage />} /><Route path="doc/:id" element={<Viewer />} />
    <Route path="clients" element={<Clients />} /><Route path="clients/:id" element={<ClientDetail />} />
    <Route path="payments" element={<Payments />} /><Route path="reports" element={<Reports />} /><Route path="profile" element={<Profile />} /><Route path="profile/:section" element={<Profile />} />
    <Route path="search" element={<Search />} /><Route path="*" element={<Navigate to="/" />} /></Route></Routes>
}
