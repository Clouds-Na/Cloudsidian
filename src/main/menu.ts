import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions, MessageBoxOptions } from 'electron'
import type { MenuAction, MenuState } from '../shared/types'

const REPO_URL = 'https://github.com/Clouds-Na/Cloudsidian'

function sendMenuAction(action: MenuAction): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!win || win.isDestroyed()) return
  win.webContents.send('menu:action', action)
}

function showAboutDialog(): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const options: MessageBoxOptions = {
    type: 'info',
    title: '关于 Cloudsidian',
    message: `Cloudsidian v${app.getVersion()}`,
    detail: `一个仿 Obsidian 风格的本地 Markdown 笔记桌面应用\n\n作者：云霄（Clouds-Na）\n${REPO_URL}`,
    buttons: ['好的'],
    noLink: true
  }
  if (win) {
    void dialog.showMessageBox(win, options)
  } else {
    void dialog.showMessageBox(options)
  }
}

export function setupApplicationMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        {
          id: 'open-folder',
          label: '打开文件夹…',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuAction('open-folder')
        },
        { type: 'separator' },
        {
          id: 'new-note',
          label: '新建笔记',
          accelerator: 'CmdOrCtrl+N',
          enabled: false,
          click: () => sendMenuAction('new-note')
        },
        {
          id: 'new-folder',
          label: '新建文件夹',
          accelerator: 'CmdOrCtrl+Shift+N',
          enabled: false,
          click: () => sendMenuAction('new-folder')
        },
        { type: 'separator' },
        {
          id: 'save',
          label: '保存',
          accelerator: 'CmdOrCtrl+S',
          enabled: false,
          click: () => sendMenuAction('save')
        },
        { type: 'separator' },
        {
          label: '设置…',
          accelerator: 'CmdOrCtrl+,',
          click: () => sendMenuAction('open-settings')
        },
        { type: 'separator' },
        {
          label: '退出',
          click: () => {
            app.quit()
          }
        }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo', accelerator: 'CmdOrCtrl+Z' },
        { label: '重做', role: 'redo', accelerator: 'CmdOrCtrl+Shift+Z' },
        { type: 'separator' },
        { label: '剪切', role: 'cut', accelerator: 'CmdOrCtrl+X' },
        { label: '复制', role: 'copy', accelerator: 'CmdOrCtrl+C' },
        { label: '粘贴', role: 'paste', accelerator: 'CmdOrCtrl+V' },
        { label: '全选', role: 'selectAll', accelerator: 'CmdOrCtrl+A' }
      ]
    },
    {
      label: '视图',
      submenu: [
        {
          id: 'refresh-notes',
          label: '刷新文件树',
          accelerator: 'F5',
          enabled: false,
          click: () => sendMenuAction('refresh-notes')
        },
        { type: 'separator' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' },
        { type: 'separator' },
        { label: '切换全屏', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: '开发者工具', role: 'toggleDevTools' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '访问 GitHub 仓库',
          click: () => {
            void shell.openExternal(REPO_URL)
          }
        },
        { type: 'separator' },
        {
          label: '关于 Cloudsidian',
          click: () => showAboutDialog()
        }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

export function updateMenuState(state: MenuState): void {
  const menu = Menu.getApplicationMenu()
  if (!menu) return
  const setEnabled = (id: string, enabled: boolean): void => {
    const item = menu.getMenuItemById(id)
    if (item) item.enabled = enabled
  }
  setEnabled('new-note', state.hasFolder)
  setEnabled('new-folder', state.hasFolder)
  setEnabled('refresh-notes', state.hasFolder)
  setEnabled('save', state.hasNote)
}
