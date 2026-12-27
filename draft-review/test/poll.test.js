import { expect, test } from 'vitest'
import { startPolling } from '../public/poll.js'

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
