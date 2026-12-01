export class ApiError extends Error {
  status: number; data: any
  constructor(m: string, s: number, d?: any) { super(m); this.status = s; this.data = d }
}
let token: string | null = localStorage.getItem('vault_token')
export const getToken = () => token
export function setToken(t: string | null) { token = t; t ? localStorage.setItem('vault_token', t) : localStorage.removeItem('vault_token') }
const msg = (d: any) => typeof d?.detail === 'string' ? d.detail : Array.isArray(d?.detail) ? d.detail.map((x: any) => x.msg).join(', ') : 'Request failed'
const auth = (): Record<string, string> => token ? { Authorization: 'Bearer ' + token } : {}

async function raw(path: string, init: RequestInit): Promise<Response> {
  let r: Response
  try { r = await fetch('/api' + path, init) } catch { throw new ApiError('Network error - check your connection', 0) }
  if (r.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/pin')) window.dispatchEvent(new Event('vault:unauth'))
  if (!r.ok) { let d: any = null; try { d = await r.json() } catch { /* empty */ } throw new ApiError(msg(d), r.status, d) }
  return r
}
export async function api<T = any>(path: string, o: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers = auth(); let body: BodyInit | undefined
  if (o.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.json) } else if (o.form) body = o.form
  const r = await raw(path, { method: o.method || (body ? 'POST' : 'GET'), headers, body })
  return (await r.json()) as T
}
export async function blobOf(path: string): Promise<Blob> { return (await raw(path, { headers: auth() })).blob() }
export async function saveBlob(path: string, fallbackName: string) {
  const r = await raw(path, { headers: auth() })
  const m = /filename="?([^"]+)"?/.exec(r.headers.get('content-disposition') || '')
  const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a')
  a.href = url; a.download = m?.[1] || fallbackName; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export function xhrUpload(path: string, form: FormData, onProgress: (p: number) => void): Promise<any> {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api' + path)
    if (token) x.setRequestHeader('Authorization', 'Bearer ' + token)
    x.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100))
    x.onerror = () => rej(new ApiError('Network error - upload failed', 0))
    x.onload = () => { let d: any = null; try { d = JSON.parse(x.responseText) } catch { /* empty */ }
      x.status >= 200 && x.status < 300 ? res(d) : rej(new ApiError(msg(d), x.status, d)) }
    x.send(form)
  })
}
export const currency = () => localStorage.getItem('vault_currency') || 'INR'
export const money = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: currency(), maximumFractionDigits: 2 }).format(n || 0)
export const fmtDate = (s?: string | null) => s ? new Date(s.length === 10 ? s + 'T00:00:00' : s + 'Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const fmtDT = (s?: string | null) => s ? new Date(s.length === 10 ? s + 'T00:00:00' : /(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s : s + 'Z').toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
export const fmtSize = (b: number) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB'
