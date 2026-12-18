export type EntryType = 'file' | 'folder'

export type MenuAction =
  'open-folder' | 'new-note' | 'new-folder' | 'save' | 'open-settings' | 'refresh-notes'

export interface MenuState {
  hasFolder: boolean
  hasNote: boolean
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface AppSettings {
  /** 是否开启自动保存（默认关闭） */
  autoSave: boolean
  /** 是否在底部状态栏显示当前笔记的绝对路径（默认开启） */
  showFilePath: boolean
  /** 上次打开的笔记文件夹（空字符串表示没有） */
  lastFolder: string
  /** 上次关闭时的窗口位置和大小（未保存时为 null） */
  windowBounds: WindowBounds | null
  /** 上次关闭时窗口是否处于最大化 */
  windowMaximized: boolean
}

export interface EntryInfo {
  /** 显示名称：文件夹名，或去掉 .md 后缀的笔记名 */
  name: string
  /** 完整路径 */
  path: string
  type: EntryType
}

export interface NoteTreeNode {
  /** 显示名称：文件夹名，或去掉 .md 后缀的笔记名 */
  name: string
  /** 完整路径 */
  path: string
  type: EntryType
  /** 仅文件夹有：子文件夹和笔记 */
  children?: NoteTreeNode[]
}
