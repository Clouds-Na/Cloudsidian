import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  AppSettings,
  EntryInfo,
  EntryType,
  MenuAction,
  MenuState,
  NoteTreeNode
} from '../shared/types'

// Custom APIs for renderer
const api = {
  openFolder: (): Promise<string | null> => ipcRenderer.invoke('vault:choose'),
  checkFolder: (folderPath: string): Promise<boolean> =>
    ipcRenderer.invoke('vault:check-folder', folderPath),
  listNotes: (folderPath: string): Promise<NoteTreeNode[]> =>
    ipcRenderer.invoke('vault:list', folderPath),
  readNote: (filePath: string): Promise<string> => ipcRenderer.invoke('vault:read', filePath),
  saveNote: (filePath: string, content: string): Promise<void> =>
    ipcRenderer.invoke('vault:save', filePath, content),
  createNote: (parentDir: string, name: string): Promise<EntryInfo> =>
    ipcRenderer.invoke('vault:create-note', parentDir, name),
  createFolder: (parentDir: string, name: string): Promise<EntryInfo> =>
    ipcRenderer.invoke('vault:create-folder', parentDir, name),
  renameEntry: (targetPath: string, newName: string, type: EntryType): Promise<EntryInfo> =>
    ipcRenderer.invoke('vault:rename', targetPath, newName, type),
  deleteEntry: (targetPath: string, type: EntryType): Promise<boolean> =>
    ipcRenderer.invoke('vault:delete', targetPath, type),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:update', patch),
  onCloseRequested: (callback: () => void): void => {
    ipcRenderer.on('window:close-requested', () => callback())
  },
  offCloseRequested: (): void => {
    ipcRenderer.removeAllListeners('window:close-requested')
  },
  confirmClose: (): void => {
    ipcRenderer.send('window:confirm-close')
  },
  cancelClose: (): void => {
    ipcRenderer.send('window:cancel-close')
  },
  onMenuAction: (callback: (action: MenuAction) => void): void => {
    ipcRenderer.on('menu:action', (_event, action: MenuAction) => callback(action))
  },
  offMenuAction: (): void => {
    ipcRenderer.removeAllListeners('menu:action')
  },
  setMenuState: (state: MenuState): void => {
    ipcRenderer.send('menu:set-state', state)
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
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
