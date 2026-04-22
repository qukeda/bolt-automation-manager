import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  getScripts: () => ipcRenderer.invoke('get-scripts'),
  saveScript: (script: any) => ipcRenderer.invoke('save-script', script),
  deleteScript: (id: string) => ipcRenderer.invoke('delete-script', id),
  toggleScript: (id: string) => ipcRenderer.invoke('toggle-script', id),
  manualRun: (id: string) => ipcRenderer.invoke('manual-run', id),
  getNextRuns: () => ipcRenderer.invoke('get-next-runs'),
  getScriptLogs: (id: string) => ipcRenderer.invoke('get-script-logs', id),
  clearScriptLogs: (id: string) => ipcRenderer.invoke('clear-script-logs', id),
  getLoginItemSettings: () => ipcRenderer.invoke('get-login-item-settings'),
  setLoginItemSettings: (settings: any) => ipcRenderer.invoke('set-login-item-settings', settings),
  onLog: (callback: any) => {
    const listener = (_: any, data: any) => callback(data)
    ipcRenderer.on('script-log', listener)
    return () => {
      ipcRenderer.removeListener('script-log', listener)
    }
  },
  onStatusChange: (callback: any) => {
    const listener = (_: any, data: any) => callback(data)
    ipcRenderer.on('script-status-change', listener)
    return () => {
      ipcRenderer.removeListener('script-status-change', listener)
    }
  },
  onNextRunsUpdate: (callback: any) => {
    const listener = (_: any, data: any) => callback(data)
    ipcRenderer.on('next-runs-update', listener)
    return () => {
      ipcRenderer.removeListener('next-runs-update', listener)
    }
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
