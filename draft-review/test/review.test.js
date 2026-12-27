import { expect, test } from 'vitest'
import { parseHTML } from 'linkedom'
import { checkFile, isH264 } from '../public/check-file.js'
import { commentNode } from '../public/render.js'

const box = (type, payload = '') => {
  const out = new Uint8Array(8 + payload.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(new TextEncoder().encode(type + payload), 4)
  return out
}

test('a .mov file is refused in Thai', () => {
  expect(checkFile('a.mov', 'video/quicktime', true)).toMatch(/MP4/)
  expect(checkFile('a.mp4', 'video/quicktime', true)).toMatch(/MP4/)
})

test('an MP4 that cannot be played as H.264 is refused', () => {
  expect(checkFile('a.mp4', 'video/mp4', false)).toMatch(/H\.264/)
  expect(checkFile('a.mp4', 'video/mp4', true)).toBeNull()
})

test('the codec is read from the moov box, wherever it sits', async () => {
  const file = codec => new Blob([box('ftyp', 'isom'), box('mdat', 'x'.repeat(100)), box('moov', `....${codec}....`)])
  expect(await isH264(file('avc1'))).toBe(true)
  expect(await isH264(file('hvc1'))).toBe(false)
  expect(await isH264(new Blob(['not a video']))).toBe(false)
})

test('comment text is shown as written, never as HTML', () => {
  const { document } = parseHTML('<html><body></body></html>')
  const body = 'บรรทัด 1\n<script>x</script>'
  const node = commentNode(document, { author: 'เมย์', body, frame: 1050, resolved: false }, 25)
  expect(node.querySelector('.body').textContent).toBe(body)
  expect(node.querySelector('script')).toBeNull()
  expect(node.querySelector('.time').textContent).toBe('00:42')
})
