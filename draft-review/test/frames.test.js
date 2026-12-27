import { expect, test } from 'vitest'
import { secondsToFrame, frameToSeconds, frameToTimecode } from '../public/shared/frames.js'

test('seconds become a clip frame number', () => {
  expect(secondsToFrame(42, 25)).toBe(1050)
})
test('seeking to a frame and reading it back gives the same frame', () => {
  expect(secondsToFrame(frameToSeconds(1001, 23.976), 23.976)).toBe(1001)
})
test('timecode counts from the timeline start', () => {
  expect(frameToTimecode(90000 + 1050, 25, false)).toBe('01:00:42:00')
})
test('drop-frame timecode skips two numbers each minute', () => {
  expect(frameToTimecode(1800, 29.97, true)).toBe('00:01:00;02')
})

test('the exact start of a frame stays on that frame at NTSC rates', () => {
  for (const [fps, exact] of [[23.976, 24000 / 1001], [29.97, 30000 / 1001], [59.94, 60000 / 1001]]) {
    for (const frame of [1001, 14400, 215784]) expect(secondsToFrame(frame / exact, fps)).toBe(frame)
  }
})
