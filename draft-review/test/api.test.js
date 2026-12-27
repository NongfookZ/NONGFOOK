import { expect, test } from 'vitest'
import { env } from 'cloudflare:workers'
import { call, owner, newJob, newDraft, OWNER } from './helpers.js'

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

test('uploading draft is absent from the client page data', async () => {
  const job = await newJob()
  await newDraft(job.id, { finish: false })
  const page = await (await call('GET', `/api/r/${job.shareToken}`)).json()
  expect(page).toEqual({ title: 'โฆษณา A', drafts: [] })
})

test('range request returns 206 with Content-Range', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  const url = `/api/r/${job.shareToken}/drafts/${id}/video`
  const res = await call('GET', url, { headers: { Range: 'bytes=2-5' } })
  expect(res.status).toBe(206)
  expect(res.headers.get('Content-Range')).toBe('bytes 2-5/10')
  expect(await res.text()).toBe('2345')
  expect((await call('GET', url, { headers: { Range: 'bytes=-3' } })).headers.get('Content-Range')).toBe('bytes 7-9/10')
  expect((await call('GET', url, { headers: { Range: 'bytes=50-' } })).status).toBe(416)
  expect(await (await call('GET', url)).text()).toBe('0123456789')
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

test('deleting a draft removes its clip', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  expect((await owner('DELETE', `/api/drafts/${id}`)).status).toBe(200)
  expect((await call('GET', `/api/r/${job.shareToken}/drafts/${id}/video`)).status).toBe(404)
})

test('unsupported frame rate is refused', async () => {
  const job = await newJob()
  expect((await owner('POST', `/api/jobs/${job.id}/drafts`, { fps: 12, durationSeconds: 5 })).status).toBe(400)
})

test('the client link and the home page serve their pages', async () => {
  const review = await call('GET', '/r/abc')
  expect(await review.text()).toContain('id="viewer"')
  expect(await (await call('GET', '/')).text()).toContain('id="login"')
})

test('completing an upload twice succeeds, also when the database missed the first', async () => {
  const job = await newJob()
  const id = await newDraft(job.id, { finish: false })
  const part = await (await call('PUT', `/api/drafts/${id}/parts/1`, { body: new TextEncoder().encode('abc'), headers: OWNER })).json()
  const complete = () => owner('POST', `/api/drafts/${id}/complete`, { parts: [part] })
  expect((await complete()).status).toBe(200)
  expect((await complete()).status).toBe(200)
  await env.DB.prepare("UPDATE drafts SET status = 'uploading' WHERE id = ?").bind(id).run()
  await env.DB.prepare("UPDATE drafts SET upload_id = 'gone' WHERE id = ?").bind(id).run()
  expect((await complete()).status).toBe(200)
})

test('a half-finished draft can be deleted even if its upload is gone, clip included', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
  await env.DB.prepare("UPDATE drafts SET status = 'uploading', upload_id = 'gone' WHERE id = ?").bind(id).run()
  expect((await owner('DELETE', `/api/drafts/${id}`)).status).toBe(200)
  expect(await env.CLIPS.head(`${job.id}/${id}.mp4`)).toBeNull()
})

test('the owner can play a clip while the client link is closed; others cannot', async () => {
  const job = await newJob()
  const id = await newDraft(job.id)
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
