import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  AppSettings,
  EntryInfo,
  EntryType,
  MenuAction,
  MenuState,
  NoteTreeNode
} from '../shared/types'

export interface Api {
  openFolder: () => Promise<string | null>
  checkFolder: (folderPath: string) => Promise<boolean>
  listNotes: (folderPath: string) => Promise<NoteTreeNode[]>
  readNote: (filePath: string) => Promise<string>
  saveNote: (filePath: string, content: string) => Promise<void>
  createNote: (parentDir: string, name: string) => Promise<EntryInfo>
  createFolder: (parentDir: string, name: string) => Promise<EntryInfo>
  renameEntry: (targetPath: string, newName: string, type: EntryType) => Promise<EntryInfo>
  deleteEntry: (targetPath: string, type: EntryType) => Promise<boolean>
  getSettings: () => Promise<AppSettings>
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  onCloseRequested: (callback: () => void) => void
  offCloseRequested: () => void
  confirmClose: () => void
  cancelClose: () => void
  onMenuAction: (callback: (action: MenuAction) => void) => void
  offMenuAction: () => void
  setMenuState: (state: MenuState) => void
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: Api
  }
}
