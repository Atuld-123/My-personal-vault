import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react'
import { api, getToken, setToken } from './api'
export type User = { id: number; email: string; name: string; has_pin: boolean }
type Ctx = { user: User | null; ready: boolean; locked: boolean; setLocked: (b: boolean) => void; login: (e: string, p: string) => Promise<void>;
  register: (n: string, e: string, p: string) => Promise<void>; logout: () => void; refreshUser: () => Promise<void> }
const C = createContext<Ctx>(null as unknown as Ctx)
export const useAuth = () => useContext(C)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null), [ready, setReady] = useState(false)
  const [locked, setL] = useState(localStorage.getItem('vault_locked') === '1')
  const setLocked = (b: boolean) => { setL(b); b ? localStorage.setItem('vault_locked', '1') : localStorage.removeItem('vault_locked') }
  const logout = useCallback(() => { setToken(null); setUser(null); setL(false); localStorage.removeItem('vault_locked') }, [])
  const refreshUser = useCallback(async () => setUser(await api('/auth/me')), [])
  useEffect(() => { if (!getToken()) { setReady(true); return }
    api('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true)) }, [])
  useEffect(() => { window.addEventListener('vault:unauth', logout); return () => window.removeEventListener('vault:unauth', logout) }, [logout])
  const done = (r: any) => { setToken(r.token); setUser(r.user); setLocked(false) }
  return <C.Provider value={{ user, ready, locked, setLocked, refreshUser, logout,
    login: async (email, password) => done(await api('/auth/login', { json: { email, password } })),
    register: async (name, email, password) => done(await api('/auth/register', { json: { name, email, password } })) }}>{children}</C.Provider>
}
