import { expect, test } from 'vitest'
import { env } from 'cloudflare:workers'
import { call, owner, newJob, newDraft } from './helpers.js'

const post = (path, body, cookie) => call('POST', path, { body, headers: cookie ? { Cookie: cookie } : {} })
const cookieOf = res => res.headers.get('Set-Cookie').split(';')[0]
let n = 0

async function member(username = `user${++n}`) {
  const { token } = await (await owner('POST', '/api/invites', {})).json()
  const res = await post('/api/join', { token, username, name: 'นัท', password: 'long enough' })
  expect(res.status).toBe(201)
  const cookie = cookieOf(res)
  const as = (method, path, body) => call(method, path, { body, headers: { Cookie: cookie } })
  return { username, cookie, as, id: (await (await as('GET', '/api/me')).json()).id }
}

test('an invited person can sign in; a wrong password cannot', async () => {
  const { username } = await member()
  expect((await post('/api/login', { username, password: 'wrong one' })).status).toBe(401)
  expect((await post('/api/login', { username: 'nobody', password: 'wrong one' })).status).toBe(401)
  const res = await post('/api/login', { username: username.toUpperCase(), password: 'long enough' })
  expect(res.status).toBe(200)
  expect(res.headers.get('Set-Cookie')).toMatch(/HttpOnly; Secure; SameSite=Strict/)
  expect((await call('GET', '/api/jobs', { headers: { Cookie: cookieOf(res) } })).status).toBe(200)
})

test('an invite works once, not when expired, and needs a decent password and free name', async () => {
  const { token } = await (await owner('POST', '/api/invites', {})).json()
  const join = extra => post('/api/join', { token, username: 'once', name: 'a', password: 'long enough', ...extra })
  expect((await join({ password: 'short' })).status).toBe(400)
  expect((await join({ username: 'boss' })).status).toBe(409)
  expect((await join()).status).toBe(201)
  expect((await join({ username: 'twice' })).status).toBe(404)
  const late = (await (await owner('POST', '/api/invites', {})).json()).token
  await env.DB.prepare('UPDATE invites SET expires_at = 1').run()
  expect((await join({ token: late, username: 'late' })).status).toBe(404)
})

test("one account cannot see or change another account's work", async () => {
  const job = await newJob('ลับ')
  const draft = await newDraft(job.id)
  const comment = await (await owner('POST', `/api/drafts/${draft}/comments`, { frame: 1, author: 'a', body: 'x' })).json()
  const { as } = await member()
  expect(await (await as('GET', '/api/jobs')).json()).toEqual([])
  for (const [method, path, body] of [
    ['PATCH', `/api/jobs/${job.id}`, { linkOpen: false }],
    ['POST', `/api/jobs/${job.id}/drafts`, { fps: 25, durationSeconds: 5 }],
    ['PUT', `/api/drafts/${draft}/parts/1`],
    ['POST', `/api/drafts/${draft}/complete`, { parts: [1] }],
    ['DELETE', `/api/drafts/${draft}`],
    ['GET', `/api/drafts/${draft}/video`],
    ['GET', `/api/drafts/${draft}/comments`],
    ['POST', `/api/drafts/${draft}/comments`, { frame: 1, author: 'a', body: 'x' }],
    ['PATCH', `/api/comments/${comment.id}`, { resolved: true }],
    ['DELETE', `/api/comments/${comment.id}`],
  ]) expect([path, method, (await as(method, path, body)).status]).toEqual([path, method, 404])
  expect((await (await owner('GET', `/api/drafts/${draft}/comments`)).json())[0].resolved).toBe(false)
})

test('only the admin invites, lists or blocks people', async () => {
  const { as } = await member()
  expect((await as('POST', '/api/invites', {})).status).toBe(403)
  expect((await as('GET', '/api/users')).status).toBe(403)
  expect((await as('PATCH', '/api/users/u1', { disabled: true })).status).toBe(403)
})

test('a blocked person is signed out everywhere and cannot sign in', async () => {
  const { as, id, username } = await member()
  expect((await owner('PATCH', `/api/users/${id}`, { disabled: true })).status).toBe(200)
  expect((await as('GET', '/api/jobs')).status).toBe(401)
  expect((await post('/api/login', { username, password: 'long enough' })).status).toBe(401)
  expect((await owner('PATCH', '/api/users/u1', { disabled: true })).status).toBe(400) // not oneself
})

test('a reset link changes the password and ends old sessions', async () => {
  const { as, id, username } = await member()
  const { token } = await (await owner('POST', '/api/invites', { userId: id })).json()
  expect((await post('/api/join', { token, password: 'another one' })).status).toBe(201)
  expect((await as('GET', '/api/jobs')).status).toBe(401)
  expect((await post('/api/login', { username, password: 'long enough' })).status).toBe(401)
  expect((await post('/api/login', { username, password: 'another one' })).status).toBe(200)
})

test('signing out ends the session', async () => {
  const { as } = await member()
  await as('POST', '/api/logout', {})
  expect((await as('GET', '/api/jobs')).status).toBe(401)
})

test('too many wrong passwords are held off', async () => {
  const { username } = await member()
  for (let i = 0; i < 10; i++) await post('/api/login', { username, password: 'wrong one' })
  expect((await post('/api/login', { username, password: 'long enough' })).status).toBe(429)
})

test('a panel gets its own key only after the person allows its code', async () => {
  const { as } = await member()
  const { code, secret } = await (await post('/api/connect', {})).json()
  expect((await post('/api/connect/poll', { secret })).status).toBe(202)
  expect((await post('/api/connect/allow', { code })).status).toBe(401)
  expect((await as('POST', '/api/connect/allow', { code: 'ZZZZ-ZZZZ' })).status).toBe(404)
  expect((await as('POST', '/api/connect/allow', { code: code.toLowerCase().replace('-', '') })).status).toBe(200)
  const { token, name } = await (await post('/api/connect/poll', { secret })).json()
  expect(name).toBe('นัท')
  const panel = () => call('GET', '/api/jobs', { headers: { Authorization: `Bearer ${token}` } })
  expect((await panel()).status).toBe(200)
  expect((await post('/api/connect/poll', { secret })).status).toBe(404) // handed out once
  const [device] = await (await as('GET', '/api/panels')).json()
  expect((await owner('DELETE', `/api/panels/${device.id}`)).status).toBe(404)
  expect((await panel()).status).toBe(200)
  await as('DELETE', `/api/panels/${device.id}`)
  expect((await panel()).status).toBe(401)
})

test('a panel key cannot manage accounts or allow other panels', async () => {
  const { as } = await member()
  const { code, secret } = await (await post('/api/connect', {})).json()
  await as('POST', '/api/connect/allow', { code })
  const { token } = await (await post('/api/connect/poll', { secret })).json()
  const headers = { Authorization: `Bearer ${token}` }
  expect((await call('POST', '/api/connect/allow', { body: { code: 'AAAA-AAAA' }, headers })).status).toBe(403)
  expect((await call('GET', '/api/panels', { headers })).status).toBe(403)
})

test('the first account needs the setup code and takes over jobs without an owner', async () => {
  const setup = code => post('/api/setup', { code, username: 'first', name: 'ฟุ้ก', password: 'long enough' })
  expect((await setup('test-setup-code')).status).toBe(403) // accounts exist already
  await env.DB.batch(['UPDATE jobs SET owner_id = NULL', 'DELETE FROM tokens', 'DELETE FROM invites', 'DELETE FROM connects', 'DELETE FROM users'].map(q => env.DB.prepare(q)))
  await env.DB.prepare("INSERT INTO jobs (id, title, share_token, created_at) VALUES ('old', 'เก่า', 'old', 0)").run()
  expect(await (await call('GET', '/api/me')).json()).toMatchObject({ needsSetup: true })
  expect((await setup('nope')).status).toBe(401)
  const res = await setup('test-setup-code')
  expect(res.status).toBe(201)
  const jobs = await (await call('GET', '/api/jobs', { headers: { Cookie: cookieOf(res) } })).json()
  expect(jobs.map(j => j.id)).toContain('old')
})
