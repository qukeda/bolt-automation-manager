import { ElectronAPI } from '@electron-toolkit/preload'

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      getScripts: () => Promise<any[]>
      saveScript: (script: any) => Promise<any[]>
      deleteScript: (id: string) => Promise<any[]>
      toggleScript: (id: string) => Promise<any[]>
      manualRun: (id: string) => Promise<void>
      getNextRuns: () => Promise<Record<string, number | null>>
      getScriptLogs: (id: string) => Promise<string>
      clearScriptLogs: (id: string) => Promise<boolean>
      getLoginItemSettings: () => Promise<any>
      setLoginItemSettings: (settings: { openAtLogin: boolean; openAsHidden?: boolean }) => Promise<void>
      onLog: (callback: (data: any) => void) => () => void
      onStatusChange: (callback: (data: any) => void) => () => void
      onNextRunsUpdate: (callback: (data: any) => void) => () => void
    }
  }
}
