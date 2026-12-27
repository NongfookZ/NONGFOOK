import { fail } from './http.js'

const DAY = 24 * 3600 * 1000
const LIFE = { session: 30 * DAY, panel: 365 * DAY }
const ROUNDS = 100000 // the most Workers allows for PBKDF2
const enc = new TextEncoder()

const base64url = bytes =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')

export const newSecret = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
export const hash = async text => base64url(await crypto.subtle.digest('SHA-256', enc.encode(text)))

// Compares digests so that timing does not reveal the secret.
export async function same(given, expected) {
  if (typeof given !== 'string' || !expected) return false
  const [a, b] = await Promise.all([given, expected].map(v => crypto.subtle.digest('SHA-256', enc.encode(v))))
  return crypto.subtle.timingSafeEqual(a, b)
}

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  return base64url(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ROUNDS }, key, 256))
}
export async function hashPassword(password) {
  const salt = newSecret()
  return `${salt}.${await derive(password, salt)}`
}
export async function checkPassword(password, stored) {
  const [salt, expected] = stored.split('.')
  return same(await derive(password, salt), expected)
}

// Returns the secret; only its hash is stored.
export async function issueToken(env, userId, kind) {
  const secret = newSecret()
  await env.DB.prepare('INSERT INTO tokens (hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await hash(secret), userId, kind, Date.now(), Date.now() + LIFE[kind]).run()
  return secret
}

export const sessionCookie = secret => ({
  'Set-Cookie': `s=${secret}; Path=/; Max-Age=${secret ? LIFE.session / 1000 : 0}; HttpOnly; Secure; SameSite=Strict`,
})

// Who is asking: a browser by cookie or a panel by bearer key. Null if nobody.
export async function whoIs(request, env) {
  const bearer = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '')?.[1]
  const secret = bearer || /(?:^|;\s*)s=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1]
  if (!secret) return null
  const row = await env.DB.prepare(
    `SELECT u.id, u.username, u.name, u.is_admin, t.kind, t.hash FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.hash = ? AND t.kind = ? AND t.expires_at > ? AND u.disabled = 0`,
  ).bind(await hash(secret), bearer ? 'panel' : 'session', Date.now()).first()
  return row && { id: row.id, username: row.username, name: row.name, isAdmin: !!row.is_admin, kind: row.kind, tokenHash: row.hash }
}

// Counts a try for this address and name before it is checked, so tries sent
// at the same moment are all counted.
export async function limit(request, env, name, most) {
  const key = `${name.toLowerCase()}|${request.headers.get('CF-Connecting-IP') || ''}`
  const now = Date.now()
  const { count } = await env.DB.prepare(
    `INSERT INTO attempts (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN reset_at < ?3 THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END
     RETURNING count`,
  ).bind(key, now + 15 * 60 * 1000, now).first()
  if (count > most) fail(429, 'too many tries, wait 15 minutes')
  return () => env.DB.prepare('DELETE FROM attempts WHERE key = ?').bind(key).run()
}
