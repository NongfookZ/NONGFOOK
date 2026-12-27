import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planMarkers } from '../lib/plan.js'
import { syncOnce, checkMatch } from '../lib/sync.js'

const c = (id, frame, extra = {}) => ({ id, parentId: null, frame, author: 'เมย์', body: `แก้ ${id}`, resolved: false, createdAt: 1, ...extra })

// Behaves like a Resolve timeline: one marker per frame, promise-based.
function fakeTimeline(markers = {}) {
  const writes = []
  return {
    markers, writes,
    GetMarkers: async () => structuredClone(markers),
    DeleteMarkerAtFrame: async f => { writes.push(['del', f]); delete markers[f]; return true },
    AddMarker: async (f, color, name, note, duration, customData) => {
      writes.push(['add', f])
      if (markers[f]) return false
      markers[f] = { color, name, note, duration, customData }
      return true
    },
  }
}
const run = (timeline, comments, extra = {}) => syncOnce({
  fetchComments: async () => comments, timeline,
  getCurrentTimelineId: async () => 't1', boundTimelineId: 't1', draftId: 'd1', ...extra,
})

test('second run with the same comments changes nothing', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10)])
  assert.deepEqual(await run(tl, [c('a', 10)]), { status: 'ok', added: 0, removed: 0, failed: 0 })
  assert.equal(Object.keys(tl.markers).length, 1)
})

test('two comments on frame 10 make one marker holding both', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10), c('b', 10, { createdAt: 2 })])
  assert.deepEqual(Object.keys(tl.markers), ['10'])
  assert.match(tl.markers[10].note, /แก้ a[\s\S]*แก้ b/)
  assert.equal(tl.markers[10].customData, 'dr:d1:a,b')
})

test('replies are written under their comment', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10), c('r', 10, { parentId: 'a', author: 'ผู้ตัด', body: 'ได้ครับ' })])
  assert.match(tl.markers[10].note, /แก้ a\n↳ ผู้ตัด: ได้ครับ/)
})

test('editor marker on frame 10 is kept and ours goes to frame 11', async () => {
  const mine = { color: 'Blue', name: 'ของผม', note: '', duration: 1, customData: '' }
  const tl = fakeTimeline({ 10: mine })
  await run(tl, [c('a', 10)])
  assert.deepEqual(tl.markers[10], mine)
  assert.equal(tl.markers[11].customData, 'dr:d1:a')
  assert.deepEqual(await run(tl, [c('a', 10)]), { status: 'ok', added: 0, removed: 0, failed: 0 })
})

test('resolved comment becomes Green; deleted comment removes its marker', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10), c('b', 20)])
  assert.equal(tl.markers[10].color, 'Red')
  await run(tl, [c('a', 10, { resolved: true })])
  assert.equal(tl.markers[10].color, 'Green')
  assert.equal(tl.markers[20], undefined)
})

test('a shared marker is Green only when every comment is resolved', () => {
  const plan = planMarkers([c('a', 10, { resolved: true }), c('b', 10)], {}, 'd1')
  assert.equal(plan.add[0].color, 'Red')
})

test('markers without this draft prefix are never removed', async () => {
  const other = { color: 'Red', name: 'x', note: '', duration: 1, customData: 'dr:d10:z' }
  const tl = fakeTimeline({ 5: other })
  await run(tl, [])
  assert.deepEqual(tl.writes, [])
})

test('failed fetch returns offline and calls neither add nor delete', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10)])
  tl.writes.length = 0
  const result = await run(tl, [], { fetchComments: async () => { throw new Error('net') } })
  assert.equal(result.status, 'offline')
  assert.deepEqual(tl.writes, [])
})

test('changed timeline id returns wrong-timeline and writes nothing', async () => {
  const tl = fakeTimeline()
  const result = await run(tl, [c('a', 10)], { getCurrentTimelineId: async () => 't2' })
  assert.equal(result.status, 'wrong-timeline')
  assert.deepEqual(tl.writes, [])
})

test('switching timeline in the middle stops further writes', async () => {
  const tl = fakeTimeline()
  let asked = 0
  const result = await run(tl, [c('a', 10), c('b', 20)], { getCurrentTimelineId: async () => (++asked > 2 ? 't2' : 't1') })
  assert.equal(result.status, 'wrong-timeline')
  assert.equal(tl.writes.length, 1)
})

test('length or fps mismatch returns a Thai warning', () => {
  const draft = { durationSeconds: 60, fps: 25 }
  assert.equal(checkMatch(draft, { startFrame: 90000, endFrame: 91501, fps: 25 }), null)
  assert.match(checkMatch(draft, { startFrame: 90000, endFrame: 91600, fps: 25 }), /ความยาว/)
  assert.match(checkMatch(draft, { startFrame: 90000, endFrame: 91500, fps: 24 }), /เฟรมเรต/)
})

test('the plugin copy of frames.js matches the web one', () => {
  const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
  assert.equal(read('../lib/frames.js'), read('../../public/shared/frames.js'))
})

test('a comment past the end of the timeline is put on the last frame', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 100), c('b', 250)], { lengthFrames: 100 })
  assert.deepEqual(Object.keys(tl.markers), ['99'])
  assert.equal(tl.markers[99].customData, 'dr:d1:a,b')
})

test('with the last frame taken by the editor, ours goes just before it', async () => {
  const tl = fakeTimeline({ 99: { color: 'Blue', name: '', note: '', duration: 1, customData: '' } })
  await run(tl, [c('a', 99)], { lengthFrames: 100 })
  assert.equal(tl.markers[98].customData, 'dr:d1:a')
})

test('a marker Resolve refuses is reported, not hidden', async () => {
  const tl = fakeTimeline()
  tl.AddMarker = async () => false
  assert.deepEqual(await run(tl, [c('a', 10)]), { status: 'ok', added: 0, removed: 0, failed: 1 })
})

// Resolve moves markers along with the picture on a ripple edit.
const ripple = (tl, from, to) => { tl.markers[to] = tl.markers[from]; delete tl.markers[from]; tl.writes.length = 0 }

test('a marker moved by a ripple edit stays where it is', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 1500)])
  ripple(tl, 1500, 501)
  assert.deepEqual(await run(tl, [c('a', 1500)]), { status: 'ok', added: 0, removed: 0, failed: 0 })
  assert.deepEqual(tl.writes, [])
})

test('a moved marker is updated where it now is', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 1500)])
  ripple(tl, 1500, 501)
  await run(tl, [c('a', 1500, { resolved: true })])
  assert.deepEqual(Object.keys(tl.markers), ['501'])
  assert.equal(tl.markers[501].color, 'Green')
})

test('a new comment on the same clip frame joins the moved marker', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 1500)])
  ripple(tl, 1500, 501)
  await run(tl, [c('a', 1500), c('b', 1500, { createdAt: 2 })])
  assert.deepEqual(Object.keys(tl.markers), ['501'])
  assert.equal(tl.markers[501].customData, 'dr:d1:a,b')
})

test('deleting comments of a moved marker rewrites it in place, then removes it', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 1500), c('b', 1500, { createdAt: 2 })])
  ripple(tl, 1500, 501)
  await run(tl, [c('b', 1500, { createdAt: 2 })])
  assert.deepEqual(Object.keys(tl.markers), ['501'])
  assert.equal(tl.markers[501].customData, 'dr:d1:b')
  await run(tl, [])
  assert.deepEqual(Object.keys(tl.markers), [])
})

test('a new comment whose frame now holds a moved marker goes to the next frame', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 1500)])
  ripple(tl, 1500, 501)
  await run(tl, [c('a', 1500), c('n', 501)])
  assert.equal(tl.markers[501].customData, 'dr:d1:a')
  assert.equal(tl.markers[502].customData, 'dr:d1:n')
})

test('a marker that cannot be deleted is not given a second one', async () => {
  const tl = fakeTimeline()
  await run(tl, [c('a', 10)])
  tl.DeleteMarkerAtFrame = async () => false
  const result = await run(tl, [c('a', 10, { resolved: true })])
  assert.equal(result.failed, 1)
  assert.deepEqual(Object.keys(tl.markers), ['10'])
})
