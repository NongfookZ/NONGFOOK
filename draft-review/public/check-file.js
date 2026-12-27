// Reads a clip by address like a Blob, fetching only the bytes that are asked for.
export async function remoteFile(url) {
  const read = async (start, end) => {
    const res = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } })
    if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => ({}))).error || res.status), { status: res.status })
    return res
  }
  const first = await read(0, 1)
  await first.arrayBuffer()
  const size = Number(first.headers.get('Content-Range')?.split('/')[1])
  if (!size) throw Object.assign(new Error('drive error'), { status: 502 })
  return { size, slice: (start, end) => ({ arrayBuffer: async () => (await read(start, Math.min(end, size))).arrayBuffer() }) }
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
