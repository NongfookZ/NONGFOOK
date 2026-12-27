import { expect, test, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { isH264, remoteFile } from '../public/check-file.js'
import { commentNode } from '../public/render.js'

const box = (type, payload = '') => {
  const out = new Uint8Array(8 + payload.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(new TextEncoder().encode(type + payload), 4)
  return out
}

test('the codec is read from the moov box, wherever it sits', async () => {
  const file = codec => new Blob([box('ftyp', 'isom'), box('mdat', 'x'.repeat(100)), box('moov', `....${codec}....`)])
  expect(await isH264(file('avc1'))).toBe(true)
  expect(await isH264(file('hvc1'))).toBe(false)
  expect(await isH264(new Blob(['not a video']))).toBe(false)
})

test('the codec of a clip in Drive is found without reading the picture data', async () => {
  const file = new Blob([box('ftyp', 'isom'), box('mdat', 'x'.repeat(5000)), box('moov', '....avc1....')])
  let read = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, { headers }) => {
    const [, start, end] = /bytes=(\d+)-(\d+)/.exec(headers.Range).map(Number)
    const part = file.slice(start, end + 1)
    read += part.size
    return new Response(part, { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${file.size}` } })
  })
  expect(await isH264(await remoteFile('/x'))).toBe(true)
  expect(read).toBeLessThan(200)
  vi.restoreAllMocks()
})

test('comment text is shown as written, never as HTML', () => {
  const { document } = parseHTML('<html><body></body></html>')
  const body = 'บรรทัด 1\n<script>x</script>'
  const node = commentNode(document, { author: 'เมย์', body, frame: 1050, resolved: false }, 25)
  expect(node.querySelector('.body').textContent).toBe(body)
  expect(node.querySelector('script')).toBeNull()
  expect(node.querySelector('.time').textContent).toBe('00:42')
})
