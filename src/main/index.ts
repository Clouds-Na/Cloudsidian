import { app, shell, BrowserWindow, ipcMain, dialog, screen } from 'electron'
import type { MessageBoxOptions, OpenDialogOptions } from 'electron'
import { access, copyFile, mkdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import type { AppSettings, EntryType, MenuState, WindowBounds } from '../shared/types'
import {
  createFolder,
  createNote,
  folderExists,
  readNote,
  readNoteTree,
  renameEntry,
  writeNote
} from './notes'
import { setupApplicationMenu, updateMenuState } from './menu'
import { readSettings, writeSettings, writeSettingsSync } from './settings'

function getSettingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

// 从旧应用名 My Obsidian 的配置目录迁移设置（仅当新配置不存在时）
async function migrateLegacySettings(): Promise<void> {
  const newPath = getSettingsPath()
  const legacyPath = join(app.getPath('appData'), 'My Obsidian', 'settings.json')
  if (newPath === legacyPath) return

  try {
    await access(newPath)
    return
  } catch {
    // 新配置尚不存在，继续尝试迁移
  }

  try {
    await mkdir(dirname(newPath), { recursive: true })
    await copyFile(legacyPath, newPath)
  } catch {
    // 没有旧配置或迁移失败时忽略，按默认设置启动
  }
}

// 已被允许关闭的窗口，以及正在等待渲染进程确认关闭的窗口
const closableWindows = new WeakSet<BrowserWindow>()
const closeRequestedWindows = new WeakSet<BrowserWindow>()

// 检查上次保存的窗口位置是否仍在某个显示器内，避免外接显示器拔掉后窗口跑到屏幕外
function getRestorableBounds(saved: WindowBounds | null): WindowBounds | null {
  if (!saved) return null
  const visible = screen.getAllDisplays().some((display) => {
    const area = display.workArea
    return (
      saved.x < area.x + area.width &&
      saved.x + saved.width > area.x &&
      saved.y < area.y + area.height &&
      saved.y + saved.height > area.y
    )
  })
  if (!visible) return null
  return {
    ...saved,
    width: Math.max(saved.width, 960),
    height: Math.max(saved.height, 600)
  }
}

async function createWindow(): Promise<void> {
  const saved = await readSettings(getSettingsPath())
  const savedBounds = getRestorableBounds(saved.windowBounds)

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: savedBounds?.width ?? 1280,
    height: savedBounds?.height ?? 800,
    ...(savedBounds ? { x: savedBounds.x, y: savedBounds.y } : { center: true }),
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#1e1e1e',
    autoHideMenuBar: false,
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  if (saved.windowMaximized) {
    mainWindow.maximize()
  }

  // 记录窗口大小和位置（移动 / 缩放结束后延迟保存，关闭窗口时立即保存）
  let saveWindowStateTimer: ReturnType<typeof setTimeout> | null = null

  const persistWindowState = (): void => {
    if (mainWindow.isDestroyed()) return
    try {
      writeSettingsSync(getSettingsPath(), {
        windowBounds: mainWindow.getNormalBounds(),
        windowMaximized: mainWindow.isMaximized()
      })
    } catch {
      // 窗口状态保存失败不影响正常使用
    }
  }

  const schedulePersistWindowState = (): void => {
    if (saveWindowStateTimer) clearTimeout(saveWindowStateTimer)
    saveWindowStateTimer = setTimeout(() => {
      saveWindowStateTimer = null
      persistWindowState()
    }, 300)
  }

  mainWindow.on('resize', schedulePersistWindowState)
  mainWindow.on('move', schedulePersistWindowState)
  mainWindow.on('maximize', schedulePersistWindowState)
  mainWindow.on('unmaximize', schedulePersistWindowState)

  mainWindow.on('close', () => {
    if (saveWindowStateTimer) {
      clearTimeout(saveWindowStateTimer)
      saveWindowStateTimer = null
    }
    persistWindowState()
  })

  // 拦截窗口关闭：先让渲染进程检查是否有未保存的修改
  mainWindow.on('close', (event) => {
    if (closableWindows.has(mainWindow)) return
    event.preventDefault()
    if (closeRequestedWindows.has(mainWindow)) return
    closeRequestedWindows.add(mainWindow)
    mainWindow.webContents.send('window:close-requested')
  })

  mainWindow.on('closed', () => {
    closeRequestedWindows.delete(mainWindow)
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.cloudsidian.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // 选择笔记文件夹：弹出系统对话框，返回选中的文件夹路径（取消时返回 null）
  ipcMain.handle('vault:choose', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: '选择笔记文件夹',
      properties: ['openDirectory']
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  // 检查文件夹是否存在且为目录（用于启动时恢复上次打开的文件夹）
  ipcMain.handle('vault:check-folder', async (_event, folderPath: string) => {
    if (typeof folderPath !== 'string' || folderPath.length === 0) return false
    return folderExists(folderPath)
  })

  // 扫描笔记文件夹：递归返回文件夹和 .md 笔记组成的树
  ipcMain.handle('vault:list', (_event, rootPath: string) => {
    if (typeof rootPath !== 'string' || rootPath.length === 0) return []
    return readNoteTree(rootPath)
  })

  // 读取单篇笔记：返回 Markdown 原文
  ipcMain.handle('vault:read', async (_event, filePath: string) => {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new Error('无效的笔记路径')
    }
    return readNote(filePath)
  })

  // 保存笔记：把编辑后的内容写回磁盘
  ipcMain.handle('vault:save', async (_event, filePath: string, content: string) => {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new Error('无效的笔记路径')
    }
    if (typeof content !== 'string') {
      throw new Error('无效的笔记内容')
    }
    await writeNote(filePath, content)
  })

  // 新建笔记：在指定文件夹中创建一个空的 .md 文件
  ipcMain.handle('vault:create-note', async (_event, parentDir: string, name: string) => {
    if (typeof parentDir !== 'string' || parentDir.length === 0) {
      throw new Error('无效的文件夹路径')
    }
    if (typeof name !== 'string') {
      throw new Error('无效的名称')
    }
    return createNote(parentDir, name)
  })

  // 新建文件夹
  ipcMain.handle('vault:create-folder', async (_event, parentDir: string, name: string) => {
    if (typeof parentDir !== 'string' || parentDir.length === 0) {
      throw new Error('无效的文件夹路径')
    }
    if (typeof name !== 'string') {
      throw new Error('无效的名称')
    }
    return createFolder(parentDir, name)
  })

  // 重命名笔记或文件夹
  ipcMain.handle(
    'vault:rename',
    async (_event, targetPath: string, newName: string, type: EntryType) => {
      if (typeof targetPath !== 'string' || targetPath.length === 0) {
        throw new Error('无效的路径')
      }
      if (typeof newName !== 'string') {
        throw new Error('无效的名称')
      }
      if (type !== 'file' && type !== 'folder') {
        throw new Error('无效的类型')
      }
      return renameEntry(targetPath, newName, type)
    }
  )

  // 删除笔记或文件夹：先弹系统确认框，确认后移入系统回收站
  ipcMain.handle('vault:delete', async (event, targetPath: string, type: EntryType) => {
    if (typeof targetPath !== 'string' || targetPath.length === 0) {
      throw new Error('无效的路径')
    }
    if (type !== 'file' && type !== 'folder') {
      throw new Error('无效的类型')
    }

    const win = BrowserWindow.fromWebContents(event.sender)
    const rawName = basename(targetPath)
    const displayName = type === 'file' ? rawName.replace(/\.md$/i, '') : rawName
    const options: MessageBoxOptions = {
      type: 'warning',
      title: '删除确认',
      buttons: ['删除', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      message: `确定要删除${type === 'folder' ? '文件夹' : '笔记'}「${displayName}」吗？`,
      detail:
        type === 'folder'
          ? '该文件夹及其中的所有内容会被移入系统回收站。'
          : '该笔记会被移入系统回收站。'
    }
    const result = win
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options)
    if (result.response !== 0) return false

    await shell.trashItem(targetPath)
    return true
  })

  // 读取应用设置
  ipcMain.handle('settings:get', () => readSettings(getSettingsPath()))

  // 更新应用设置（渲染进程可修改的字段：自动保存开关、上次打开的文件夹）
  ipcMain.handle('settings:update', async (_event, patch: Partial<AppSettings>) => {
    if (!patch || typeof patch !== 'object') {
      throw new Error('无效的设置内容')
    }
    const allowed: Partial<AppSettings> = {}
    if (patch.autoSave !== undefined) {
      if (typeof patch.autoSave !== 'boolean') {
        throw new Error('无效的自动保存设置')
      }
      allowed.autoSave = patch.autoSave
    }
    if (patch.showFilePath !== undefined) {
      if (typeof patch.showFilePath !== 'boolean') {
        throw new Error('无效的文件路径显示设置')
      }
      allowed.showFilePath = patch.showFilePath
    }
    if (patch.lastFolder !== undefined) {
      if (typeof patch.lastFolder !== 'string') {
        throw new Error('无效的文件夹路径')
      }
      allowed.lastFolder = patch.lastFolder
    }
    return writeSettings(getSettingsPath(), allowed)
  })

  // 同步菜单项启用状态（渲染进程告知是否已打开文件夹 / 笔记）
  ipcMain.on('menu:set-state', (_event, state: MenuState) => {
    if (!state || typeof state !== 'object') return
    updateMenuState({
      hasFolder: Boolean(state.hasFolder),
      hasNote: Boolean(state.hasNote)
    })
  })

  // 渲染进程确认可以关闭窗口（无未保存修改、保存成功或用户选择直接退出）
  ipcMain.on('window:confirm-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    closeRequestedWindows.delete(win)
    closableWindows.add(win)
    win.close()
  })

  // 渲染进程取消本次关闭（用户在确认框里点了取消）
  ipcMain.on('window:cancel-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    closeRequestedWindows.delete(win)
  })

  await migrateLegacySettings()
  setupApplicationMenu()
  await createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow()
    }
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
