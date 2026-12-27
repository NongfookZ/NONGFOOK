// 23.976, 29.97 and 59.94 are short names for 24000/1001 and so on.
const exact = fps => Number.isInteger(fps) ? fps : Math.round(fps) * 1000 / 1001

export function secondsToFrame(seconds, fps) {
  return Math.floor(seconds * exact(fps) + 0.001)
}

// Middle of the frame, so a seek never lands on the frame before.
export function frameToSeconds(frame, fps) {
  return (frame + 0.5) / exact(fps)
}

export function frameToTimecode(frame, fps, dropFrame) {
  const base = Math.round(fps)
  let n = frame
  if (dropFrame) {
    const dropped = base / 15 // 2 at 29.97, 4 at 59.94
    const perTenMinutes = base * 600 - dropped * 9
    const perMinute = base * 60 - dropped
    const tens = Math.floor(n / perTenMinutes)
    const rest = n % perTenMinutes
    n += dropped * 9 * tens
    if (rest > dropped) n += dropped * Math.floor((rest - dropped) / perMinute)
  }
  const two = v => String(v).padStart(2, '0')
  const hh = two(Math.floor(n / (base * 3600)) % 24)
  const mm = two(Math.floor(n / (base * 60)) % 60)
  const ss = two(Math.floor(n / base) % 60)
  return `${hh}:${mm}:${ss}${dropFrame ? ';' : ':'}${two(n % base)}`
}
