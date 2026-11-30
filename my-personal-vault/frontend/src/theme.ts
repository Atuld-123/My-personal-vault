export type Mode = 'light' | 'dark' | 'system'
export const getMode = (): Mode => (localStorage.getItem('vault_theme') as Mode) || 'system'
export function applyTheme(m: Mode = getMode()) {
  const dark = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#020617' : '#0B1F4D')
}
export function setMode(m: Mode) { localStorage.setItem('vault_theme', m); applyTheme(m) }
// Biometric: a device-level gate using the platform authenticator (WebAuthn). Needs HTTPS.
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
export const bioSupported = () => !!window.PublicKeyCredential && window.isSecureContext
export const bioEnabled = () => !!localStorage.getItem('vault_bio')
export async function bioEnable() {
  const c = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'My Personal Vault' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'owner', displayName: 'Owner' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000 } }) as PublicKeyCredential
  localStorage.setItem('vault_bio', b64(c.rawId))
}
export const bioDisable = () => localStorage.removeItem('vault_bio')
export async function bioUnlock() {
  const id = localStorage.getItem('vault_bio'); if (!id) throw new Error('Biometric not set up')
  await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64(id) as BufferSource }] } })
}
