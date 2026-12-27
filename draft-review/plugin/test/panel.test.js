import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApi, waitForKey } from '../lib/api.js'
import { createPanel } from '../lib/panel.js'
import { forgetGap } from '../lib/markers.js'

const reply = (status, body) => new Response(JSON.stringify(body), { status })

test('api sends the code as a bearer token and returns the data', async () => {
  const seen = []
  const api = createApi({ baseUrl: 'https://x.dev/', token: 'T', fetch: async (url, o) => { seen.push([url, o]); return reply(200, []) } })
  await api.jobs()
  await api.reply('d1', 'c1', 'ได้', 'ผู้ตัด')
  assert.equal(seen[0][0], 'https://x.dev/api/jobs')
  assert.equal(seen[0][1].headers.Authorization, 'Bearer T')
  assert.deepEqual(JSON.parse(seen[1][1].body), { parentId: 'c1', body: 'ได้', author: 'ผู้ตัด' })
})

test('api rejects on non-2xx and on network failure', async () => {
  const bad = createApi({ baseUrl: 'https://x.dev', token: 'T', fetch: async () => reply(401, { error: 'not logged in' }) })
  await assert.rejects(bad.jobs(), /not logged in/)
  const down = createApi({ baseUrl: 'https://x.dev', token: 'T', fetch: async () => { throw new Error('net') } })
  await assert.rejects(down.comments('d'), /net/)
})

test('api refuses to send the code over plain http, except to this machine', () => {
  assert.throws(() => createApi({ baseUrl: 'http://x.dev', token: 'T' }), /https/)
  createApi({ baseUrl: 'http://localhost:8787', token: 'T' })
})

// `shift` is how far below the real frame GetMarkers reports a marker. In Resolve's
// JavaScript API it is 1; adding and deleting take the real frame.
function setup({ shift = 0, seconds = 100, comments = [{ id: 'a', parentId: null, frame: 1500, author: 'เมย์', body: 'แก้', resolved: false, createdAt: 1 }] } = {}) {
  forgetGap()
  const markers = {}
  const world = { id: 't1', markers, comments, seeks: [] }
  const timeline = id => ({
    GetUniqueId: () => id, GetName: () => 'cut', GetStartFrame: () => 90000, GetEndFrame: () => 92500,
    GetSetting: key => ({ timelineFrameRate: 25, timelineDropFrameTimecode: '0' })[key],
    GetMarkers: () => Object.fromEntries(Object.entries(markers).map(([f, m]) => [f - shift, structuredClone(m)])),
    AddMarker: (f, color, name, note, duration, customData) => {
      if (markers[f]) return false
      markers[f] = { color, name, note, duration, customData }
      return true
    },
    DeleteMarkerAtFrame: f => !!markers[f] && delete markers[f],
    DeleteMarkerByCustomData: data => {
      const at = Object.keys(markers).find(f => markers[f].customData === data)
      return !!at && delete markers[at]
    },
    SetCurrentTimecode: tc => { world.seeks.push(tc); return true },
  })
  const resolve = { GetProjectManager: () => ({ GetCurrentProject: () => ({ GetCurrentTimeline: () => timeline(world.id) }) }) }
  const api = {
    jobs: async () => [{ id: 'j', title: 'งาน', shareToken: 'S', drafts: [
      { id: 'd1', number: 1, fps: 25, durationSeconds: seconds },
    ] }],
    comments: async () => structuredClone(world.comments),
    resolve: async (id, resolved) => { world.comments.find(c => c.id === id).resolved = resolved },
    reply: async () => {},
  }
  return { world, api, panel: createPanel({ resolve, api }) }
}

test('choosing a draft lists comments with timecode and writes nothing', async () => {
  const { panel, world } = setup()
  const state = await panel.select('j', 'd1')
  assert.equal(state.comments[0].time, '01:01:00:00')
  assert.equal(state.warning, null)
  assert.deepEqual(world.markers, {})
})

test('a length mismatch needs a confirmation before the first write', async () => {
  const { panel, world } = setup({ seconds: 80 })
  await panel.select('j', 'd1')
  const first = await panel.start(false)
  assert.equal(first.syncing, false)
  assert.match(first.warning, /ความยาว/)
  assert.deepEqual(world.markers, {})
  assert.equal((await panel.start(true)).syncing, true)
  assert.deepEqual(Object.keys(world.markers), ['1500'])
})

test('sync pauses on another timeline and resumes on the bound one', async () => {
  const { panel, world } = setup()
  await panel.select('j', 'd1')
  await panel.start(false)
  delete world.markers[1500]
  world.id = 't2'
  assert.equal((await panel.tick()).status, 'wrong-timeline')
  assert.deepEqual(world.markers, {})
  world.id = 't1'
  assert.equal((await panel.tick()).status, 'ok')
  assert.deepEqual(Object.keys(world.markers), ['1500'])
})

test('clicking a comment seeks to where its marker is now', async () => {
  const { panel, world } = setup()
  await panel.select('j', 'd1')
  await panel.start(false)
  world.markers[500] = world.markers[1500]
  delete world.markers[1500]
  await panel.seek('a')
  assert.deepEqual(world.seeks, ['01:00:20:00'])
})

test('ticking resolved turns the marker green at once', async () => {
  const { panel, world } = setup()
  await panel.select('j', 'd1')
  await panel.start(false)
  await panel.setResolved('a', true)
  assert.equal(world.markers[1500].color, 'Green')
})

test('removing this draft markers stops sync and keeps other markers', async () => {
  const { panel, world } = setup()
  world.markers[10] = { color: 'Blue', name: 'ของผม', note: '', duration: 1, customData: '' }
  await panel.select('j', 'd1')
  await panel.start(false)
  const state = await panel.removeMarkers()
  assert.equal(state.syncing, false)
  assert.deepEqual(Object.keys(world.markers), ['10'])
})

test('a dead connection keeps the markers and says so', async () => {
  const { panel, world, api } = setup()
  await panel.select('j', 'd1')
  await panel.start(false)
  api.comments = async () => { throw new Error('net') }
  assert.equal((await panel.tick()).status, 'offline')
  assert.deepEqual(Object.keys(world.markers), ['1500'])
})

test('the share link comes from the chosen job', async () => {
  const { panel } = setup()
  await panel.select('j', 'd1')
  assert.equal(panel.link('https://x.dev/'), 'https://x.dev/r/S')
})

test('connecting waits until the browser allows it, through network trouble', async () => {
  const answers = [[202, { waiting: true }], null, [200, { token: 'K', name: 'นัท' }]]
  const seen = []
  const fetch = async (url, o) => {
    seen.push([url, o.headers.Authorization])
    const next = answers.shift()
    if (!next) throw new Error('net')
    return reply(...next)
  }
  const got = await waitForKey({ api: createApi({ baseUrl: 'https://x.dev', fetch }), secret: 's', cancelled: () => false, wait: async () => {} })
  assert.deepEqual(got, { token: 'K', name: 'นัท' })
  assert.equal(seen[0][1], undefined)
})

test('connecting stops when cancelled or when the code has expired', async () => {
  const api = (status, body) => createApi({ baseUrl: 'https://x.dev', fetch: async () => reply(status, body) })
  const wait = async () => {}
  assert.equal(await waitForKey({ api: api(202, {}), secret: 's', cancelled: () => true, wait }), null)
  await assert.rejects(waitForKey({ api: api(404, { error: 'code not valid' }), secret: 's', cancelled: () => false, wait }), /หมดอายุ/)
})

test('a removed panel says so and keeps its markers', async () => {
  const { panel, world, api } = setup()
  await panel.select('j', 'd1')
  await panel.start(false)
  api.comments = async () => { throw Object.assign(new Error('not logged in'), { status: 401 }) }
  assert.equal((await panel.tick()).status, 'signed-out')
  assert.deepEqual(Object.keys(world.markers), ['1500'])
})

for (const shift of [0, 1]) {
  test(`markers stay on their frame and are not doubled when read back ${shift} low`, async () => {
    const { panel, world, api } = setup({ shift })
    await panel.select('j', 'd1')
    let state = await panel.start(false)
    assert.equal(state.comments[0].time, '01:01:00:00')
    await panel.seek('a')
    assert.deepEqual(world.seeks, ['01:01:00:00'])

    state = await panel.setResolved('a', true)
    assert.deepEqual(Object.keys(world.markers), ['1500'])
    assert.equal(world.markers[1500].color, 'Green')
    assert.equal(state.failed, 0)

    world.markers[700] = world.markers[1500] // a ripple edit moved it
    delete world.markers[1500]
    state = await panel.setResolved('a', false)
    assert.deepEqual(Object.keys(world.markers), ['700'])
    assert.equal(state.comments[0].time, '01:00:28:00')

    await panel.removeMarkers()
    assert.deepEqual(world.markers, {})
  })
}

test('a doubled marker left by an earlier version is cleaned up', async () => {
  const { panel, world } = setup({ shift: 1 })
  const old = { color: 'Red', name: 'เมย์', note: 'แก้', duration: 1, customData: 'dr:d1:a' }
  world.markers[1500] = { ...old }
  world.markers[1501] = { ...old }
  await panel.select('j', 'd1')
  await panel.start(false)
  assert.equal(Object.keys(world.markers).length, 1)
})

test('measuring leaves nothing behind and does not touch the editor\'s markers', async () => {
  const { panel, world } = setup({ shift: 1 })
  const mine = { color: 'Blue', name: 'ของฉัน', note: '', duration: 1, customData: '' }
  for (const f of [0, 1501, 2499]) world.markers[f] = { ...mine }
  await panel.select('j', 'd1')
  await panel.start(false)
  await panel.tick()
  assert.deepEqual(Object.keys(world.markers), ['0', '1500', '1501', '2499'])
  assert.equal(world.markers[1500].customData, 'dr:d1:a')
})
