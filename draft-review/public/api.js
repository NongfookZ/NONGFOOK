export async function api(method, path, body) {
  const raw = body instanceof Blob
  const res = await fetch(path, {
    method,
    headers: body && !raw ? { 'Content-Type': 'application/json' } : {},
    body: body && !raw ? JSON.stringify(body) : body,
  })
  if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => ({}))).error || res.status), { status: res.status })
  return res.json()
}
