import { app, shell, BrowserWindow, ipcMain, Notification } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { spawn } from 'child_process'
import { Cron } from 'croner'
import Store from 'electron-store'
import fs from 'fs'
import path from 'path'

const store = new Store()
const LOGS_DIR = path.join(app.getPath('userData'), 'script-logs')
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR)

function appendLog(id: string, data: string) {
  try {
    const logFile = path.join(LOGS_DIR, `${id}.log`)
    const timestamp = new Date().toLocaleString('zh-CN', { hour12: false })
    const content = `[${timestamp}] ${data}\n`
    fs.appendFileSync(logFile, content)
  } catch (err) {
    console.error('Failed to append log:', err)
  }
}

interface Script {
  id: string
  name: string
  command: string
  schedule: string
  isActive: boolean
  lastRun?: number
  lastStatus?: 'success' | 'error' | 'running'
}

let mainWindow: BrowserWindow | null = null
const activeJobs: Map<string, Cron> = new Map()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 750,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 15, y: 15 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// 脚本执行引擎
function runScript(scriptId: string) {
  const scripts = store.get('scripts', []) as Script[]
  const script = scripts.find(s => s.id === scriptId)
  if (!script) return

  mainWindow?.webContents.send('script-status-change', { id: scriptId, status: 'running' })
  
  const child = spawn(script.command, { shell: true })
  
  child.stdout.on('data', (data) => {
    const text = data.toString()
    mainWindow?.webContents.send('script-log', { id: scriptId, data: text })
    appendLog(scriptId, text)
  })

  child.stderr.on('data', (data) => {
    const text = data.toString()
    mainWindow?.webContents.send('script-log', { id: scriptId, data: text, isError: true })
    appendLog(scriptId, `ERROR: ${text}`)
  })

  child.on('close', (code) => {
    const status = code === 0 ? 'success' : 'error'
    const updatedScripts = (store.get('scripts', []) as Script[]).map(s => 
      s.id === scriptId ? { ...s, lastRun: Date.now(), lastStatus: status } : s
    )
    store.set('scripts', updatedScripts)
    mainWindow?.webContents.send('script-status-change', { id: scriptId, status, lastRun: Date.now() })
    
    if (Notification.isSupported()) {
      new Notification({
        title: `脚本执行完毕: ${script.name}`,
        body: status === 'success' ? '执行成功 ✅' : `执行失败 (退出代码: ${code}) ❌`
      }).show()
    }
    broadcastNextRuns()
  })
}

// 调度管理
function updateSchedules() {
  const scripts = store.get('scripts', []) as Script[]
  
  // 清理现有任务
  activeJobs.forEach(job => job.stop())
  activeJobs.clear()

  // 重新创建活跃任务
  scripts.filter(s => s.isActive && s.schedule).forEach(s => {
    try {
      const job = new Cron(s.schedule, () => {
        runScript(s.id)
      })
      activeJobs.set(s.id, job)
    } catch (e) {
      console.error(`Invalid cron expression for script ${s.name}:`, e)
    }
  })
  broadcastNextRuns()
}

// IPC 处理器
ipcMain.handle('get-scripts', () => store.get('scripts', []))

ipcMain.handle('save-script', (_, script: Script) => {
  const scripts = store.get('scripts', []) as Script[]
  const index = scripts.findIndex(s => s.id === script.id)
  if (index > -1) {
    scripts[index] = script
  } else {
    scripts.push(script)
  }
  store.set('scripts', scripts)
  updateSchedules()
  broadcastNextRuns()
  return scripts
})

ipcMain.handle('delete-script', (_, id: string) => {
  const scripts = (store.get('scripts', []) as Script[]).filter(s => s.id !== id)
  store.set('scripts', scripts)
  updateSchedules()
  broadcastNextRuns()
  return scripts
})

ipcMain.handle('toggle-script', (_, id: string) => {
  const scripts = store.get('scripts', []) as Script[]
  const script = scripts.find(s => s.id === id)
  if (script) {
    script.isActive = !script.isActive
    store.set('scripts', scripts)
    updateSchedules()
    broadcastNextRuns()
  }
  return scripts
})

ipcMain.handle('manual-run', (_, id: string) => {
  runScript(id)
})

ipcMain.handle('get-script-logs', (_, id: string) => {
  const logFile = path.join(LOGS_DIR, `${id}.log`)
  if (fs.existsSync(logFile)) {
    return fs.readFileSync(logFile, 'utf8')
  }
  return '暂无历史记录'
})

ipcMain.handle('clear-script-logs', (_, id: string) => {
  const logFile = path.join(LOGS_DIR, `${id}.log`)
  if (fs.existsSync(logFile)) fs.unlinkSync(logFile)
  return true
})

const getNextRunsData = () => {
  const scripts = store.get('scripts', []) as Script[]
  const nextRuns: Record<string, number | null> = {}
  scripts.forEach(s => {
    if (s.schedule && s.isActive) {
      const activeJob = activeJobs.get(s.id)
      if (activeJob) {
        const next = activeJob.nextRun()
        nextRuns[s.id] = next ? next.getTime() : null
      } else {
        try {
          const next = new Cron(s.schedule).nextRun()
          nextRuns[s.id] = next ? next.getTime() : null
        } catch (e) { nextRuns[s.id] = null }
      }
    } else {
      nextRuns[s.id] = null
    }
  })
  return nextRuns
}

const broadcastNextRuns = () => {
  const nextRuns = getNextRunsData()
  BrowserWindow.getAllWindows().forEach(win => {
    win.webContents.send('next-runs-update', nextRuns)
  })
}

ipcMain.handle('get-next-runs', () => {
  return getNextRunsData()
})

ipcMain.handle('get-login-item-settings', () => {
  return app.getLoginItemSettings()
})

ipcMain.handle('set-login-item-settings', (_, settings: any) => {
  const options = {
    openAtLogin: settings.openAtLogin,
    path: app.getPath('exe'),
    args: []
  }
  app.setLoginItemSettings(options)
  console.log('Startup Settings Updated:', app.getLoginItemSettings())
})

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.electron.automation-manager')
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  createWindow()
  updateSchedules()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
