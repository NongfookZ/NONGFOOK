import { expect, test } from 'vitest'
import { splitParts, uploadParts, uploadDraft, singleFlight } from '../public/upload.js'
import { startPolling } from '../public/poll.js'

const MiB = 1024 * 1024

test('a 120 MiB file is split into 3 parts ending at its size', () => {
  const parts = splitParts(120 * MiB, 50 * MiB)
  expect(parts.length).toBe(3)
  expect(parts.at(-1)).toEqual({ start: 100 * MiB, end: 120 * MiB })
})

test('a part that fails is retried and the upload still finishes', async () => {
  let calls = 0
  const done = await uploadParts({
    file: new Blob(['abcdef']), partSize: 6, wait: async () => {},
    sendPart: async number => { if (++calls < 3) throw new Error('net'); return { partNumber: number, etag: 'e' } },
  })
  expect(done).toEqual([{ partNumber: 1, etag: 'e' }])
})

test('after 3 retries the upload fails so complete is never reached', async () => {
  let calls = 0
  await expect(uploadParts({
    file: new Blob(['abc']), partSize: 3, wait: async () => {},
    sendPart: async () => { calls++; throw new Error('net') },
  })).rejects.toThrow('net')
  expect(calls).toBe(4)
})

const server = (overrides = {}) => {
  const log = []
  return {
    log,
    file: new Blob(['abc']), wait: async () => {},
    create: async () => ({ draftId: 'd', partSize: 3 }),
    sendPart: async (id, number) => ({ partNumber: number, etag: 'e' }),
    complete: async () => { log.push('complete') },
    remove: async id => { log.push('remove') },
    ...overrides,
  }
}

test('a lost reply to complete is retried and the clip is not deleted', async () => {
  let calls = 0
  const s = server({ complete: async () => { if (++calls < 3) throw new Error('net') } })
  await uploadDraft(s)
  expect(calls).toBe(3)
  expect(s.log).toEqual([])
})

test('complete that keeps failing leaves the draft on the server', async () => {
  const s = server({ complete: async () => { throw new Error('net') } })
  await expect(uploadDraft(s)).rejects.toThrow('net')
  expect(s.log).toEqual([])
})

test('a failed part removes the unfinished draft', async () => {
  const s = server({ sendPart: async () => { throw new Error('net') } })
  await expect(uploadDraft(s)).rejects.toThrow('net')
  expect(s.log).toEqual(['remove'])
})

test('a second click while the first is still checking the file does nothing', async () => {
  let runs = 0
  let release
  const run = singleFlight(() => { runs++; return new Promise(done => { release = done }) })
  const first = run()
  expect(await run()).toBe(false)
  release()
  expect(await first).toBe(true)
  expect(runs).toBe(1)
})

test('polling goes on after the first request fails', async () => {
  let tick
  let calls = 0
  const errors = []
  await startPolling({
    refresh: async () => { if (++calls === 1) throw new Error('net') },
    onError: e => errors.push(e.message),
    every: fn => { tick = fn },
  })
  await tick()
  expect(calls).toBe(2)
  expect(errors).toEqual(['net'])
})
