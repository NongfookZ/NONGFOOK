import { afterEach, expect, test, vi } from 'vitest'
import { call, owner, newJob, newDraft, fakeDrive, FILE, OWNER } from './helpers.js'
import { stream } from '../worker/video.js'

afterEach(() => vi.restoreAllMocks())

test('owner routes reject a missing or wrong token', async () => {
  expect((await call('GET', '/api/jobs')).status).toBe(401)
  expect((await call('GET', '/api/jobs', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401)
})

test('second draft is number 2 and the share token is unchanged', async () => {
  const job = await newJob()
  await newDraft(job.id)
  await newDraft(job.id)
  const after = (await (await owner('GET', '/api/jobs')).json()).find(j => j.id === job.id)
  expect(after.drafts.map(d => d.number)).toEqual([2, 1])
  expect(after.shareToken).toBe(job.shareToken)
  expect(job.shareToken.length).toBeGreaterThanOrEqual(22)
})

test('a clip is passed on from Drive in the ranges the player asks for', async () => {
  const seen = fakeDrive()
  const job = await newJob()
  const id = await newDraft(job.id)
  const url = `/api/r/${job.shareToken}/drafts/${id}/video`
  const res = await call('GET', url, { headers: { Range: 'bytes=2-5' } })
  expect(res.status).toBe(206)
  expect(res.headers.get('Content-Range')).toBe('bytes 2-5/10')
  expect(await res.text()).toBe('2345')
  expect((await call('GET', url, { headers: { Range: 'bytes=50-' } })).status).toBe(416)
  const whole = await call('GET', url)
  expect(whole.headers.get('Content-Type')).toBe('video/mp4') // whatever Drive says
  expect(await whole.text()).toBe('0123456789')
  expect(seen[0].url).toContain(`https://drive.usercontent.google.com/download?id=${FILE}&`)
})

test('with a key set, the official API is asked, and the key is not in the address', async () => {
  const seen = fakeDrive()
  await (await stream(new Request('https://x.test'), { GOOGLE_API_KEY: 'k3y' }, FILE)).text()
  expect(seen[0].url).toContain(`https://www.googleapis.com/drive/v3/files/${FILE}?alt=media`)
  expect(seen[0].url).not.toContain('k3y')
  expect(seen[0].headers['X-Goog-Api-Key']).toBe('k3y')
})

test('a clip that Drive will not give has a reason', async () => {
  const id = await newDraft((await newJob()).id)
  for (const [from, to, error] of [[404, 404, 'drive file not shared'], [403, 503, 'drive refused'], [400, 502, 'drive error'], [200, 503, 'drive refused']]) {
    fakeDrive(() => new Response('<html>', { status: from, headers: { 'Content-Type': 'text/html' } }))
    const res = await call('GET', `/api/drafts/${id}/video`, { headers: OWNER })
    expect([res.status, await res.json()]).toEqual([to, { error }])
  }
})

test('only links to a file in Google Drive are taken', async () => {
  const job = await newJob()
  const add = async link => (await owner('POST', `/api/jobs/${job.id}/drafts`, { link, fps: 25, durationSeconds: 5 })).status
  for (const link of [`https://drive.google.com/open?id=${FILE}`, ` https://drive.google.com/uc?id=${FILE}&export=download `]) expect(await add(link)).toBe(201)
  for (const link of [undefined, 'x', `https://evil.test/file/d/${FILE}/view`, `http://drive.google.com/file/d/${FILE}`,
    `https://drive.google.com/drive/folders/${FILE}`, 'https://drive.google.com/file/d/../../x/view']) expect(await add(link)).toBe(400)
})

test('a clip can be checked before it is added, only when signed in', async () => {
  fakeDrive()
  const url = `/api/drive/${FILE}/video`
  expect((await call('GET', url)).status).toBe(401)
  const res = await call('GET', url, { headers: { ...OWNER, Range: 'bytes=0-0' } })
  expect(res.headers.get('Content-Range')).toBe('bytes 0-0/10')
  await res.text()
})

test('closed link returns 404 for page data and video', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  await owner('PATCH', `/api/jobs/${job.id}`, { linkOpen: false })
  expect((await call('GET', `/api/r/${job.shareToken}`)).status).toBe(404)
  expect((await call('GET', `/api/r/${job.shareToken}/drafts/${id}/video`)).status).toBe(404)
})

test("another job's draft id under this token returns 404", async () => {
  const a = await newJob('a')
  const b = await newJob('b')
  const id = await newDraft(b.id)
  expect((await call('GET', `/api/r/${a.shareToken}/drafts/${id}/video`)).status).toBe(404)
})

test('a deleted draft can no longer be played', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  expect((await owner('DELETE', `/api/drafts/${id}`)).status).toBe(200)
  expect((await call('GET', `/api/r/${job.shareToken}/drafts/${id}/video`)).status).toBe(404)
})

test('unsupported frame rate is refused', async () => {
  const job = await newJob()
  expect((await owner('POST', `/api/jobs/${job.id}/drafts`, { link: `https://drive.google.com/file/d/${FILE}/view`, fps: 12, durationSeconds: 5 })).status).toBe(400)
})

test('the client link and the home page serve their pages', async () => {
  const review = await call('GET', '/r/abc')
  expect(await review.text()).toContain('id="viewer"')
  expect(await (await call('GET', '/')).text()).toContain('id="login"')
})

test('the owner can play a clip while the client link is closed; others cannot', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  fakeDrive()
  await owner('PATCH', `/api/jobs/${job.id}`, { linkOpen: false })
  const res = await call('GET', `/api/drafts/${id}/video`, { headers: { ...OWNER, Range: 'bytes=0-0' } })
  expect(res.status).toBe(206)
  await res.arrayBuffer()
  expect((await call('GET', `/api/drafts/${id}/video`)).status).toBe(401)
})

test('the job list counts comments and how many are still open, without replies', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  const say = async body => (await owner('POST', `/api/drafts/${id}/comments`, body)).json()
  const first = await say({ frame: 1, author: 'a', body: 'x' })
  await say({ frame: 2, author: 'a', body: 'y' })
  await say({ parentId: first.id, author: 'b', body: 'z' })
  await owner('PATCH', `/api/comments/${first.id}`, { resolved: true })
  const jobs = await (await owner('GET', '/api/jobs')).json()
  expect(jobs.find(j => j.id === job.id).drafts[0]).toMatchObject({ commentCount: 2, openCount: 1 })
})
