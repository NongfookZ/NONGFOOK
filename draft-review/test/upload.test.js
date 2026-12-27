import { expect, test } from 'vitest'
import { splitParts, uploadParts } from '../public/upload.js'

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
