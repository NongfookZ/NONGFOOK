import { json, fail, readJson } from './http.js'

const MONTH = 30 * 24 * 3600
const enc = new TextEncoder()

async function sign(text, secret) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(mac))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

// Compares digests so that timing does not reveal the secret.
async function same(given, expected) {
  if (typeof given !== 'string' || !expected) return false
  const [a, b] = await Promise.all([given, expected].map(v => crypto.subtle.digest('SHA-256', enc.encode(v))))
  return crypto.subtle.timingSafeEqual(a, b)
}

export async function login(request, env) {
  const { password } = await readJson(request)
  if (!await same(password, env.OWNER_PASSWORD)) fail(401, 'wrong password')
  const expires = String(Math.floor(Date.now() / 1000) + MONTH)
  const value = `${expires}.${await sign(expires, env.SESSION_SECRET)}`
  return json({ ok: true }, 200, {
    'Set-Cookie': `s=${value}; Path=/; Max-Age=${MONTH}; HttpOnly; Secure; SameSite=Strict`,
  })
}

async function hasSession(request, env) {
  const value = /(?:^|;\s*)s=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1]
  if (!value) return false
  const [expires, mac] = value.split('.')
  return Number(expires) > Date.now() / 1000 && same(mac, await sign(expires, env.SESSION_SECRET))
}

export async function requireOwner(request, env) {
  const bearer = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '')?.[1]
  if (bearer && await same(bearer, env.PANEL_TOKEN)) return
  if (await hasSession(request, env)) return
  fail(401, 'not logged in')
}

export async function panelToken(request, env) {
  if (!await hasSession(request, env)) fail(401, 'not logged in')
  return json({ token: env.PANEL_TOKEN })
}
