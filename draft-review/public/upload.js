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

async function retry(work, wait) {
  for (let attempt = 0; ; attempt++) {
    try { return await work() } catch (error) {
      if (attempt === 3) throw error
      await wait(1000 * 2 ** attempt)
    }
  }
}

// Only a draft whose parts failed is removed. Once every part is up, a failing
// "complete" may still have worked on the server, so the clip is left there.
export async function uploadDraft({ file, create, sendPart, complete, remove, onProgress, wait = sleep }) {
  const { draftId, partSize } = await create()
  let parts
  try {
    parts = await uploadParts({ file, partSize, sendPart: (n, blob) => sendPart(draftId, n, blob), onProgress, wait })
  } catch (error) {
    await remove(draftId).catch(() => {})
    throw error
  }
  await retry(() => complete(draftId, parts), wait)
}

// Ignores calls made while one is still running; resolves false for those.
export function singleFlight(work) {
  let running = false
  return async (...args) => {
    if (running) return false
    running = true
    try {
      await work(...args)
      return true
    } finally {
      running = false
    }
  }
}
