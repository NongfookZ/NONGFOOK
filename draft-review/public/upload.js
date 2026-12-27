export function splitParts(sizeBytes, partSize) {
  const parts = []
  for (let start = 0; start < sizeBytes; start += partSize) {
    parts.push({ start, end: Math.min(start + partSize, sizeBytes) })
  }
  return parts
}

const sleep = ms => new Promise(done => setTimeout(done, ms))

// Sends every part in order. Each gets 1 try and 3 retries; a final failure rejects.
export async function uploadParts({ file, partSize, sendPart, onProgress = () => {}, wait = sleep }) {
  const done = []
  const parts = splitParts(file.size, partSize)
  for (const [index, { start, end }] of parts.entries()) {
    for (let attempt = 0; ; attempt++) {
      try {
        done.push(await sendPart(index + 1, file.slice(start, end)))
        break
      } catch (error) {
        if (attempt === 3) throw error
        await wait(1000 * 2 ** attempt)
      }
    }
    onProgress((index + 1) / parts.length)
  }
  return done
}
