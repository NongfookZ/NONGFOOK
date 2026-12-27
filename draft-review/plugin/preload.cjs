const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('panel', async (name, ...args) => {
  const { value, error } = await ipcRenderer.invoke('panel', name, args)
  if (error) throw new Error(error)
  return value
})
