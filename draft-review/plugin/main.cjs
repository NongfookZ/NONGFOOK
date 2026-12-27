// Electron main process: owns Resolve, the connection code and all HTTP.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const WorkflowIntegration = require('./WorkflowIntegration.node')

const PLUGIN_ID = 'com.nongfook.draftreview'
const settingsFile = () => path.join(app.getPath('userData'), 'draft-review.json')

const readSettings = () => {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
  } catch {
    return {}
  }
}

let panel = null
let settings = {}

async function connect({ baseUrl, token, author }) {
  const { createApi } = await import('./lib/api.js')
  const { createPanel } = await import('./lib/panel.js')
  const api = createApi({ baseUrl, token })
  await api.jobs() // a wrong address or code fails here, before anything is saved
  if (!await WorkflowIntegration.Initialize(PLUGIN_ID)) throw new Error('เชื่อมต่อ Resolve ไม่ได้')
  const next = createPanel({ resolve: await WorkflowIntegration.GetResolve(), api })
  await panel?.stop()
  panel = next
  settings = { baseUrl, token, author }
}

const actions = {
  // The code is never sent back to the page.
  settings: () => ({ baseUrl: settings.baseUrl || '', author: settings.author || '', saved: !!settings.token }),
  async connect({ baseUrl, token, author }) {
    await connect({ baseUrl, token: token || settings.token, author })
    fs.writeFileSync(settingsFile(), JSON.stringify(settings), { mode: 0o600 })
  },
  jobs: () => panel.jobs(),
  select: (jobId, draftId) => panel.select(jobId, draftId),
  start: confirmed => panel.start(confirmed),
  tick: () => panel.tick(),
  stop: () => panel.stop(),
  seek: id => panel.seek(id),
  setResolved: (id, resolved) => panel.setResolved(id, resolved),
  reply: (parentId, body) => panel.reply(parentId, body, settings.author || 'ทีมตัดต่อ'),
  removeMarkers: () => panel.removeMarkers(),
  copyLink: () => clipboard.writeText(panel.link(settings.baseUrl)),
}

app.whenReady().then(() => {
  settings = readSettings()
  ipcMain.handle('panel', async (event, name, args) => {
    // Errors go back as data, so the page gets the message without Electron's wrapping.
    try {
      if (!Object.hasOwn(actions, name)) throw new Error('unknown action')
      if (!panel && !['settings', 'connect'].includes(name)) throw new Error('ยังไม่ได้เชื่อมต่อ')
      return { value: await actions[name](...args) }
    } catch (error) {
      return { error: error.message }
    }
  })
  const window = new BrowserWindow({
    width: 420,
    height: 760,
    title: 'Draft Review',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  })
  window.setMenu(null)
  window.loadFile('index.html')
})

app.on('window-all-closed', () => {
  WorkflowIntegration.CleanUp()
  app.quit()
})
