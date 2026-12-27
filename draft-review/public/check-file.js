export function checkFile(name, type, canPlay) {
  if (!/\.mp4$/i.test(name) || (type && type !== 'video/mp4')) {
    return 'รับเฉพาะไฟล์ MP4 ครับ ตอนเรนเดอร์เลือก Format: MP4, Codec: H.264'
  }
  if (!canPlay) return 'ไฟล์นี้เบราว์เซอร์เล่นไม่ได้ กรุณาเรนเดอร์ใหม่เป็น H.264'
  return null
}

// Walks the top-level MP4 boxes to "moov" and looks for an H.264 sample entry.
export async function isH264(blob) {
  for (let at = 0; at + 8 <= blob.size;) {
    const header = new DataView(await blob.slice(at, at + 16).arrayBuffer())
    let size = header.getUint32(0)
    const type = String.fromCharCode(...[4, 5, 6, 7].map(i => header.getUint8(i)))
    if (size === 1 && header.byteLength === 16) size = Number(header.getBigUint64(8))
    if (size === 0) size = blob.size - at
    if (size < 8) return false
    if (type === 'moov') {
      return /avc[13]/.test(new TextDecoder('latin1').decode(await blob.slice(at, at + size).arrayBuffer()))
    }
    at += size
  }
  return false
}
