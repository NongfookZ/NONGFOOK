// Refreshes now and then on a timer. The timer starts first, so a failed
// first request does not stop later ones.
export function startPolling({ refresh, onError, onOk = () => {}, every = fn => setInterval(fn, 15000) }) {
  const tick = () => refresh().then(onOk, onError)
  every(tick)
  return tick()
}
