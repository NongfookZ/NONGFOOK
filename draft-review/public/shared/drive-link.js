// The file id in a Google Drive share link, or null for anything else (folders too).
export function driveId(link) {
  let url
  try { url = new URL(String(link).trim()) } catch { return null }
  if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com' || url.pathname.includes('/folders/')) return null
  const id = /\/file\/d\/([^/]+)/.exec(url.pathname)?.[1] || url.searchParams.get('id')
  return /^[\w-]{20,100}$/.test(id || '') ? id : null
}
