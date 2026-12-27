import { json, fail, readJson } from './http.js'
import { newSecret, hash, same, hashPassword, checkPassword, issueToken, sessionCookie, whoIs, limit } from './auth.js'

const DAY = 24 * 3600 * 1000
const NOBODY = `${'0'.repeat(43)}.${'0'.repeat(43)}` // checked for unknown names, so both take as long

const publicUser = u => ({ id: u.id, username: u.username, name: u.name, isAdmin: u.isAdmin })

function checkNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) fail(400, 'password must be 8-200 characters')
  return password
}

async function createUser(env, { username, name, password }, isAdmin) {
  username = String(username || '').trim()
  name = String(name || '').trim()
  if (!/^[\w.@-]{3,60}$/.test(username)) fail(400, 'username must be 3-60 letters or digits')
  if (!name || name.length > 80) fail(400, 'name must be 1-80 characters')
  checkNewPassword(password)
  if (await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()) fail(409, 'username taken')
  return { id: crypto.randomUUID(), username, name, isAdmin, password: await hashPassword(password) }
}

const insertUser = (env, u) =>
  env.DB.prepare('INSERT INTO users (id, username, name, password, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(u.id, u.username, u.name, u.password, +u.isAdmin, Date.now())

const signedIn = async (env, user, status = 200) =>
  json(publicUser(user), status, sessionCookie(await issueToken(env, user.id, 'session')))

const hasUsers = async env => !!await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first()

export async function me(request, env) {
  const user = await whoIs(request, env)
  return user ? json(publicUser(user)) : json({ error: 'not logged in', needsSetup: !await hasUsers(env) }, 401)
}

// Makes the first account, which is the admin.
export async function setup(request, env) {
  const body = await readJson(request)
  if (await hasUsers(env)) fail(403, 'already set up')
  await limit(request, env, 'setup', 10)
  if (!await same(body.code, env.SETUP_CODE)) fail(401, 'wrong setup code')
  const user = await createUser(env, body, true)
  await env.DB.batch([
    insertUser(env, user),
    env.DB.prepare('UPDATE jobs SET owner_id = ? WHERE owner_id IS NULL').bind(user.id),
  ])
  return signedIn(env, user, 201)
}

export async function login(request, env) {
  const { username, password } = await readJson(request)
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200) fail(401, 'wrong username or password')
  const clear = await limit(request, env, `login ${username.trim().slice(0, 60)}`, 10)
  const row = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username.trim()).first()
  const ok = await checkPassword(password, row?.password || NOBODY)
  if (!ok || !row || row.disabled) fail(401, 'wrong username or password')
  await clear()
  await env.DB.prepare('DELETE FROM tokens WHERE expires_at < ?').bind(Date.now()).run()
  return signedIn(env, { ...row, isAdmin: !!row.is_admin })
}

export async function logout(request, env, user) {
  await env.DB.prepare('DELETE FROM tokens WHERE hash = ?').bind(user.tokenHash).run()
  return json({ ok: true }, 200, sessionCookie(''))
}

// With userId: a link for that person to choose a new password.
export async function invite(request, env) {
  const { userId = null } = await readJson(request)
  if (userId !== null && !await env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(String(userId)).first()) fail(404, 'not found')
  const token = newSecret()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM invites WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO invites (hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await hash(token), userId, Date.now() + (userId ? DAY : 7 * DAY)),
  ])
  return json({ token }, 201)
}

const findInvite = async (env, token) =>
  await env.DB.prepare(
    `SELECT i.hash, u.id, u.username, u.name, u.is_admin FROM invites i LEFT JOIN users u ON u.id = i.user_id
     WHERE i.hash = ? AND i.expires_at > ? AND COALESCE(u.disabled, 0) = 0`,
  ).bind(await hash(String(token)), Date.now()).first() || fail(404, 'invite not valid')

export async function checkInvite(request, env) {
  const found = await findInvite(env, (await readJson(request)).token)
  return json({ resetFor: found.id && found.username })
}

export async function join(request, env) {
  const body = await readJson(request)
  const found = await findInvite(env, body.token)
  const user = found.id
    ? { id: found.id, username: found.username, name: found.name, isAdmin: !!found.is_admin }
    : await createUser(env, body, false)
  const password = found.id && await hashPassword(checkNewPassword(body.password))
  // Deleting is the claim: of two people using one link, only one gets past here.
  const { meta } = await env.DB.prepare('DELETE FROM invites WHERE hash = ?').bind(found.hash).run()
  if (!meta.changes) fail(404, 'invite not valid')
  await env.DB.batch(found.id
    ? [
        env.DB.prepare('UPDATE users SET password = ? WHERE id = ?').bind(password, user.id),
        env.DB.prepare('DELETE FROM tokens WHERE user_id = ?').bind(user.id),
      ]
    : [insertUser(env, user)])
  return signedIn(env, user, 201)
}

export async function listUsers(request, env) {
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY created_at').all()
  return json(results.map(u => ({ ...publicUser({ ...u, isAdmin: !!u.is_admin }), disabled: !!u.disabled })))
}

export async function updateUser(request, env, user, id) {
  const { disabled } = await readJson(request)
  if (typeof disabled !== 'boolean') fail(400, 'disabled required')
  if (id === user.id) fail(400, 'cannot block yourself')
  const [{ meta }] = await env.DB.batch([
    env.DB.prepare('UPDATE users SET disabled = ? WHERE id = ?').bind(+disabled, id),
    env.DB.prepare('DELETE FROM tokens WHERE user_id = ?').bind(id),
  ])
  if (!meta.changes) fail(404, 'not found')
  return json({ ok: true })
}

// Connecting a panel: it shows a code, the signed-in person allows that code in
// the browser, and the panel then collects a key of its own.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 32, without the look-alikes I O 0 1

export async function connectStart(request, env) {
  await limit(request, env, 'connect', 30)
  const letters = [...crypto.getRandomValues(new Uint8Array(8))].map(b => LETTERS[b % 32]).join('')
  const secret = newSecret()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM connects WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO connects (hash, code, expires_at) VALUES (?, ?, ?)')
      .bind(await hash(secret), letters, Date.now() + 10 * 60 * 1000),
  ])
  return json({ secret, code: `${letters.slice(0, 4)}-${letters.slice(4)}` }, 201)
}

export async function connectAllow(request, env, user) {
  await limit(request, env, `allow ${user.id}`, 30)
  const code = String((await readJson(request)).code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const { meta } = await env.DB.prepare('UPDATE connects SET user_id = ? WHERE code = ? AND user_id IS NULL AND expires_at > ?')
    .bind(user.id, code, Date.now()).run()
  if (!meta.changes) fail(404, 'code not valid')
  return json({ ok: true })
}

export async function connectPoll(request, env) {
  const id = await hash(String((await readJson(request)).secret))
  const done = await env.DB.prepare('DELETE FROM connects WHERE hash = ? AND user_id IS NOT NULL AND expires_at > ? RETURNING user_id')
    .bind(id, Date.now()).first()
  if (!done) {
    const waiting = await env.DB.prepare('SELECT 1 FROM connects WHERE hash = ? AND expires_at > ?').bind(id, Date.now()).first()
    return waiting ? json({ waiting: true }, 202) : fail(404, 'code not valid')
  }
  const user = await env.DB.prepare('SELECT name FROM users WHERE id = ? AND disabled = 0').bind(done.user_id).first() || fail(404, 'code not valid')
  return json({ token: await issueToken(env, done.user_id, 'panel'), name: user.name })
}

export async function listPanels(request, env, user) {
  const { results } = await env.DB.prepare(
    "SELECT hash, created_at FROM tokens WHERE user_id = ? AND kind = 'panel' AND expires_at > ? ORDER BY created_at DESC",
  ).bind(user.id, Date.now()).all()
  return json(results.map(t => ({ id: t.hash, createdAt: t.created_at })))
}

export async function removePanel(request, env, user, id) {
  const { meta } = await env.DB.prepare("DELETE FROM tokens WHERE hash = ? AND user_id = ? AND kind = 'panel'").bind(id, user.id).run()
  if (!meta.changes) fail(404, 'not found')
  return json({ ok: true })
}
