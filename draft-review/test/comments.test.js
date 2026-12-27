import { expect, test } from 'vitest'
import { call, owner, newJob, newDraft } from './helpers.js'

async function setup() {
  const job = await newJob()
  const draft = await newDraft(job.id) // 25 fps, 100 s
  const client = `/api/r/${job.shareToken}/drafts/${draft}/comments`
  const say = (extra = {}) => call('POST', client, { body: { frame: 10, author: 'เมย์', body: 'ตัดให้สั้นลง', ...extra } })
  const list = async () => (await owner('GET', `/api/drafts/${draft}/comments`)).json()
  return { job, draft, client, say, list }
}

test('client comment round-trips Thai text and newlines unchanged', async () => {
  const { client, say } = await setup()
  await say({ body: 'บรรทัด 1\n<script>x</script>' })
  const [c] = await (await call('GET', client)).json()
  expect(c).toMatchObject({ frame: 10, author: 'เมย์', body: 'บรรทัด 1\n<script>x</script>', parentId: null, resolved: false })
})

test('negative, fractional or past-the-end frame is rejected', async () => {
  const { say } = await setup()
  for (const frame of [-1, 1.5, 2501, '3']) expect((await say({ frame })).status).toBe(400)
})

test('empty or over-long text is rejected', async () => {
  const { say } = await setup()
  expect((await say({ body: '   ' })).status).toBe(400)
  expect((await say({ body: 'a'.repeat(2001) })).status).toBe(400)
  expect((await say({ author: '' })).status).toBe(400)
})

test("reply inherits the parent's frame", async () => {
  const { draft, say, list } = await setup()
  const root = await (await say()).json()
  await owner('POST', `/api/drafts/${draft}/comments`, { parentId: root.id, frame: 99, author: 'ผู้ตัด', body: 'ได้ครับ' })
  expect((await list()).find(c => c.parentId === root.id).frame).toBe(10)
})

test('client cannot reply-as-owner, patch or delete', async () => {
  const { say, list } = await setup()
  const root = await (await say()).json()
  expect((await call('PATCH', `/api/comments/${root.id}`, { body: { resolved: true } })).status).toBe(401)
  expect((await call('DELETE', `/api/comments/${root.id}`)).status).toBe(401)
  await say({ parentId: root.id })
  expect((await list()).every(c => c.parentId === null)).toBe(true)
})

test('owner resolves a comment', async () => {
  const { say, list } = await setup()
  const root = await (await say()).json()
  await owner('PATCH', `/api/comments/${root.id}`, { resolved: true })
  expect((await list())[0].resolved).toBe(true)
})

test('deleting a comment removes its replies', async () => {
  const { draft, say, list } = await setup()
  const root = await (await say()).json()
  await owner('POST', `/api/drafts/${draft}/comments`, { parentId: root.id, author: 'ผู้ตัด', body: 'ได้' })
  await owner('DELETE', `/api/comments/${root.id}`)
  expect(await list()).toEqual([])
})

test('comments of a draft under another token are not reachable', async () => {
  const { draft } = await setup()
  const other = await newJob('b')
  expect((await call('GET', `/api/r/${other.shareToken}/drafts/${draft}/comments`)).status).toBe(404)
})

test('a comment made when the clip has finished lands on the last frame', async () => {
  const { say } = await setup()
  expect((await (await say({ frame: 2500 })).json()).frame).toBe(2499)
})
