export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers })

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const fail = (status, message) => { throw new HttpError(status, message) }

export async function readJson(request) {
  try {
    const body = await request.json()
    if (body && typeof body === 'object') return body
  } catch {}
  return fail(400, 'invalid JSON')
}
