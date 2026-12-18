<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import FileTreeNode from './components/FileTreeNode.vue'
import MarkdownPreview from './components/MarkdownPreview.vue'
import type {
  AppSettings,
  EntryInfo,
  EntryType,
  MenuAction,
  NoteTreeNode
} from '../../shared/types'

interface InputDialogState {
  visible: boolean
  mode: 'create-note' | 'create-folder' | 'rename'
  targetPath: string
  targetType: EntryType
  title: string
  placeholder: string
  name: string
  error: string | null
  submitting: boolean
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback
  const match = error.message.match(/Error:\s*(.+)$/s)
  return match ? match[1] : error.message
}

function createEmptyInputDialog(): InputDialogState {
  return {
    visible: false,
    mode: 'create-note',
    targetPath: '',
    targetType: 'file',
    title: '',
    placeholder: '',
    name: '',
    error: null,
    submitting: false
  }
}

const nameInput = ref<HTMLInputElement | null>(null)
const treeError = ref<string | null>(null)
const inputDialog = ref<InputDialogState>(createEmptyInputDialog())

const AUTO_SAVE_DELAY = 1000
const settings = ref<AppSettings>({
  autoSave: false,
  showFilePath: true,
  lastFolder: '',
  windowBounds: null,
  windowMaximized: false
})
const isSettingsOpen = ref(false)
const isSettingsSaving = ref(false)
const settingsError = ref<string | null>(null)

const folderPath = ref<string | null>(null)
const noteTree = ref<NoteTreeNode[]>([])
const isScanning = ref(false)
const scanError = ref<string | null>(null)

const folderName = computed(() => {
  const path = folderPath.value
  if (!path) return ''
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length > 1 ? parts[parts.length - 1] : path
})

interface NoteTab {
  id: number
  path: string
  name: string
  content: string
  isLoading: boolean
  error: string | null
  isDirty: boolean
  isSaving: boolean
  saveError: string | null
  requestId: number
}

const tabs = ref<NoteTab[]>([])
const activeTabId = ref<number | null>(null)
let tabIdSeed = 0
let noteRequestId = 0
const autoSaveTimers = new Map<number, number>()

const activeTab = computed<NoteTab | null>(() => {
  const id = activeTabId.value
  if (id === null) return null
  return tabs.value.find((tab) => tab.id === id) ?? null
})

const currentNotePath = computed(() => activeTab.value?.path ?? null)
const currentNoteName = computed(() => activeTab.value?.name ?? null)
const noteContent = computed({
  get: () => activeTab.value?.content ?? '',
  set: (value: string) => {
    if (activeTab.value) {
      activeTab.value.content = value
    }
  }
})
const isLoadingNote = computed(() => activeTab.value?.isLoading ?? false)
const noteError = computed(() => activeTab.value?.error ?? null)
const isDirty = computed(() => activeTab.value?.isDirty ?? false)
const isSaving = computed(() => activeTab.value?.isSaving ?? false)
const saveError = computed(() => activeTab.value?.saveError ?? null)
const dirtyTabs = computed(() => tabs.value.filter((tab) => tab.isDirty))
const closeDialogDescription = computed(() => {
  const dirty = dirtyTabs.value
  if (dirty.length <= 1) {
    const name = dirty[0]?.name ?? currentNoteName.value ?? ''
    return `当前笔记「${name}」还有未保存的修改，关闭窗口前要保存吗？`
  }
  return `有 ${dirty.length} 个标签页存在未保存的修改，关闭窗口前要保存吗？`
})

const showCloseDialog = ref(false)
const isCloseSaving = ref(false)
const closingTab = ref<NoteTab | null>(null)
const isTabCloseSaving = ref(false)

async function loadNotes(rootPath: string): Promise<void> {
  isScanning.value = true
  scanError.value = null
  try {
    noteTree.value = await window.api.listNotes(rootPath)
  } catch (error) {
    noteTree.value = []
    scanError.value = getErrorMessage(error, '扫描文件夹失败')
  } finally {
    isScanning.value = false
  }
}

function clearAutoSaveTimer(tabId: number): void {
  const timer = autoSaveTimers.get(tabId)
  if (timer !== undefined) {
    window.clearTimeout(timer)
    autoSaveTimers.delete(tabId)
  }
}

function clearAllAutoSaveTimers(): void {
  for (const timer of autoSaveTimers.values()) {
    window.clearTimeout(timer)
  }
  autoSaveTimers.clear()
}

function scheduleAutoSave(tab: NoteTab): void {
  clearAutoSaveTimer(tab.id)
  if (!settings.value.autoSave || !tab.isDirty) return

  const timer = window.setTimeout(() => {
    autoSaveTimers.delete(tab.id)
    if (!tabs.value.includes(tab) || !settings.value.autoSave || !tab.isDirty) return
    if (tab.isLoading || tab.isSaving) {
      scheduleAutoSave(tab)
      return
    }
    void saveTab(tab)
  }, AUTO_SAVE_DELAY)
  autoSaveTimers.set(tab.id, timer)
}

function scheduleAutoSaveForDirtyTabs(): void {
  for (const tab of tabs.value) {
    if (tab.isDirty) scheduleAutoSave(tab)
  }
}

function resetAllTabs(): void {
  clearAllAutoSaveTimers()
  closingTab.value = null
  showCloseDialog.value = false
  tabs.value = []
  activeTabId.value = null
}

async function saveTab(tab: NoteTab): Promise<void> {
  if (!tabs.value.includes(tab) || !tab.isDirty || tab.isSaving || tab.isLoading) return

  clearAutoSaveTimer(tab.id)
  const contentToSave = tab.content
  const path = tab.path
  tab.isSaving = true
  tab.saveError = null

  try {
    await window.api.saveNote(path, contentToSave)
    if (tabs.value.includes(tab)) {
      tab.isDirty = tab.content !== contentToSave
    }
  } catch (error) {
    if (tabs.value.includes(tab)) {
      tab.saveError = getErrorMessage(error, '保存笔记失败')
    }
  } finally {
    tab.isSaving = false
  }
}

async function saveActiveTab(): Promise<void> {
  const tab = activeTab.value
  if (tab) await saveTab(tab)
}

async function saveAllDirtyTabs(): Promise<boolean> {
  let allSaved = true
  let firstFailed: NoteTab | null = null
  for (const tab of [...tabs.value]) {
    if (!tab.isDirty) continue
    await saveTab(tab)
    if (tab.isDirty) {
      allSaved = false
      if (!firstFailed) firstFailed = tab
    }
  }
  if (!allSaved && firstFailed) {
    activeTabId.value = firstFailed.id
  }
  return allSaved
}

async function loadTabContent(tab: NoteTab): Promise<void> {
  const requestId = ++noteRequestId
  tab.requestId = requestId
  tab.isLoading = true
  tab.error = null
  tab.isDirty = false
  tab.saveError = null
  tab.content = ''

  try {
    const content = await window.api.readNote(tab.path)
    if (!tabs.value.includes(tab) || tab.requestId !== requestId) return
    tab.content = content
  } catch (error) {
    if (!tabs.value.includes(tab) || tab.requestId !== requestId) return
    tab.content = ''
    tab.error = getErrorMessage(error, '读取笔记失败')
  } finally {
    if (tabs.value.includes(tab) && tab.requestId === requestId) {
      tab.isLoading = false
    }
  }
}

async function handleChooseFolder(): Promise<void> {
  if (!(await saveAllDirtyTabs())) return

  const selectedPath = await window.api.openFolder()
  if (selectedPath) {
    folderPath.value = selectedPath
    resetAllTabs()
    try {
      settings.value = await window.api.updateSettings({ lastFolder: selectedPath })
    } catch (error) {
      settingsError.value = getErrorMessage(error, '保存文件夹设置失败')
    }
    await loadNotes(selectedPath)
  }
}

async function handleSelectNote(node: NoteTreeNode, openInNewTab = false): Promise<void> {
  const existing = tabs.value.find((tab) => tab.path === node.path)
  if (existing) {
    activateTab(existing.id)
    return
  }

  let targetTab: NoteTab
  const current = activeTab.value

  if (openInNewTab || !current) {
    const tab: NoteTab = {
      id: ++tabIdSeed,
      path: node.path,
      name: node.name,
      content: '',
      isLoading: true,
      error: null,
      isDirty: false,
      isSaving: false,
      saveError: null,
      requestId: 0
    }
    tabs.value.push(tab)
    targetTab = tabs.value[tabs.value.length - 1]
    activeTabId.value = targetTab.id
  } else {
    if (current.isDirty) {
      await saveTab(current)
      if (current.isDirty) return
    }
    clearAutoSaveTimer(current.id)
    targetTab = current
    targetTab.path = node.path
    targetTab.name = node.name
  }

  await loadTabContent(targetTab)
}

async function refreshNotes(): Promise<void> {
  if (!folderPath.value) return
  await loadNotes(folderPath.value)
}

function focusNameInput(): void {
  void nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
}

function openCreateDialog(kind: 'note' | 'folder', parentDir: string): void {
  treeError.value = null
  inputDialog.value = {
    visible: true,
    mode: kind === 'note' ? 'create-note' : 'create-folder',
    targetPath: parentDir,
    targetType: kind === 'note' ? 'file' : 'folder',
    title: kind === 'note' ? '新建笔记' : '新建文件夹',
    placeholder:
      kind === 'note' ? '输入笔记名称，例如：读书笔记' : '输入文件夹名称，例如：项目资料',
    name: '',
    error: null,
    submitting: false
  }
  focusNameInput()
}

function openRenameDialog(node: NoteTreeNode): void {
  treeError.value = null
  inputDialog.value = {
    visible: true,
    mode: 'rename',
    targetPath: node.path,
    targetType: node.type,
    title: node.type === 'folder' ? '重命名文件夹' : '重命名笔记',
    placeholder: '',
    name: node.name,
    error: null,
    submitting: false
  }
  focusNameInput()
}

function closeInputDialog(): void {
  if (inputDialog.value.submitting) return
  inputDialog.value.visible = false
}

function handleEntryRenamed(oldPath: string, renamed: EntryInfo): void {
  for (const tab of tabs.value) {
    if (tab.path === oldPath) {
      tab.path = renamed.path
      tab.name = renamed.name
    } else if (tab.path.startsWith(oldPath + '\\') || tab.path.startsWith(oldPath + '/')) {
      tab.path = renamed.path + tab.path.slice(oldPath.length)
    }
  }
}

async function submitInputDialog(): Promise<void> {
  const dialog = inputDialog.value
  if (!dialog.visible || dialog.submitting) return
  const name = dialog.name.trim()
  if (!name) {
    dialog.error = '名称不能为空'
    return
  }

  dialog.submitting = true
  dialog.error = null

  try {
    if (dialog.mode === 'create-note') {
      const created = await window.api.createNote(dialog.targetPath, name)
      dialog.visible = false
      await refreshNotes()
      await handleSelectNote({ name: created.name, path: created.path, type: 'file' })
    } else if (dialog.mode === 'create-folder') {
      await window.api.createFolder(dialog.targetPath, name)
      dialog.visible = false
      await refreshNotes()
    } else {
      const renamed = await window.api.renameEntry(dialog.targetPath, name, dialog.targetType)
      dialog.visible = false
      handleEntryRenamed(dialog.targetPath, renamed)
      await refreshNotes()
    }
  } catch (error) {
    dialog.error = getErrorMessage(error, '操作失败')
  } finally {
    dialog.submitting = false
  }
}

function closeTabsUnderPath(targetPath: string, isFolder: boolean): void {
  const oldTabs = tabs.value
  const activeIndex = oldTabs.findIndex((tab) => tab.id === activeTabId.value)
  const isUnderTarget = (tab: NoteTab): boolean => {
    if (tab.path === targetPath) return true
    if (!isFolder) return false
    return tab.path.startsWith(targetPath + '\\') || tab.path.startsWith(targetPath + '/')
  }
  const keep = oldTabs.filter((tab) => !isUnderTarget(tab))
  if (keep.length === oldTabs.length) return

  for (const tab of oldTabs) {
    if (!keep.includes(tab)) {
      clearAutoSaveTimer(tab.id)
      if (closingTab.value?.id === tab.id) closingTab.value = null
    }
  }
  tabs.value = keep
  if (activeTabId.value !== null && !keep.some((tab) => tab.id === activeTabId.value)) {
    const nextIndex = Math.min(Math.max(activeIndex, 0), keep.length - 1)
    activeTabId.value = keep.length === 0 ? null : keep[nextIndex].id
  }
}

async function handleDeleteEntry(node: NoteTreeNode): Promise<void> {
  treeError.value = null
  try {
    const deleted = await window.api.deleteEntry(node.path, node.type)
    if (!deleted) return
    closeTabsUnderPath(node.path, node.type === 'folder')
    await refreshNotes()
  } catch (error) {
    treeError.value = getErrorMessage(error, '删除失败')
  }
}

function activateTab(tabId: number): void {
  if (activeTabId.value === tabId) return
  if (tabs.value.some((tab) => tab.id === tabId)) {
    activeTabId.value = tabId
  }
}

function closeTab(tabId: number): void {
  const index = tabs.value.findIndex((tab) => tab.id === tabId)
  if (index === -1) return

  clearAutoSaveTimer(tabId)
  const oldTabs = tabs.value
  const keep = oldTabs.filter((tab) => tab.id !== tabId)
  tabs.value = keep
  if (activeTabId.value === tabId) {
    if (keep.length === 0) {
      activeTabId.value = null
    } else {
      const nextIndex = Math.min(index, keep.length - 1)
      activeTabId.value = keep[nextIndex].id
    }
  }
}

function requestCloseTab(tab: NoteTab): void {
  if (tab.isDirty) {
    clearAutoSaveTimer(tab.id)
    closingTab.value = tab
    return
  }
  closeTab(tab.id)
}

async function handleTabCloseSave(): Promise<void> {
  const tab = closingTab.value
  if (!tab || isTabCloseSaving.value) return
  isTabCloseSaving.value = true
  await saveTab(tab)
  isTabCloseSaving.value = false
  if (!tab.isDirty) {
    closingTab.value = null
    closeTab(tab.id)
  }
}

function handleTabCloseDiscard(): void {
  const tab = closingTab.value
  if (!tab || isTabCloseSaving.value) return
  closingTab.value = null
  closeTab(tab.id)
}

function handleTabCloseCancel(): void {
  const tab = closingTab.value
  if (!tab || isTabCloseSaving.value) return
  closingTab.value = null
  scheduleAutoSave(tab)
}

function handleContentInput(): void {
  const tab = activeTab.value
  if (!tab) return
  tab.isDirty = true
  tab.saveError = null
  scheduleAutoSave(tab)
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (!isLoadingNote.value) {
      void saveActiveTab()
    }
  }
}

async function loadSettings(): Promise<void> {
  try {
    settings.value = await window.api.getSettings()
    if (settings.value.autoSave) {
      scheduleAutoSaveForDirtyTabs()
    }
    const lastFolder = settings.value.lastFolder
    if (lastFolder && !folderPath.value) {
      const exists = await window.api.checkFolder(lastFolder)
      if (exists) {
        folderPath.value = lastFolder
        await loadNotes(lastFolder)
      }
    }
  } catch (error) {
    settingsError.value = getErrorMessage(error, '读取设置失败')
  }
}

function openSettings(): void {
  settingsError.value = null
  isSettingsOpen.value = true
}

function closeSettings(): void {
  if (isSettingsSaving.value) return
  isSettingsOpen.value = false
}

async function handleToggleAutoSave(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement
  const nextAutoSave = target.checked
  isSettingsSaving.value = true
  settingsError.value = null

  try {
    const updated = await window.api.updateSettings({ autoSave: nextAutoSave })
    settings.value = updated
    if (updated.autoSave) {
      scheduleAutoSaveForDirtyTabs()
    } else {
      clearAllAutoSaveTimers()
    }
  } catch (error) {
    target.checked = settings.value.autoSave
    settingsError.value = getErrorMessage(error, '保存设置失败')
  } finally {
    isSettingsSaving.value = false
  }
}

async function handleToggleShowFilePath(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement
  const nextValue = target.checked
  isSettingsSaving.value = true
  settingsError.value = null

  try {
    settings.value = await window.api.updateSettings({ showFilePath: nextValue })
  } catch (error) {
    target.checked = settings.value.showFilePath
    settingsError.value = getErrorMessage(error, '保存设置失败')
  } finally {
    isSettingsSaving.value = false
  }
}

function handleCloseRequested(): void {
  clearAllAutoSaveTimers()
  if (dirtyTabs.value.length === 0) {
    window.api.confirmClose()
    return
  }
  showCloseDialog.value = true
}

async function handleCloseSaveAndExit(): Promise<void> {
  if (isCloseSaving.value || isSaving.value) return
  isCloseSaving.value = true
  const allSaved = await saveAllDirtyTabs()
  isCloseSaving.value = false
  if (allSaved) {
    showCloseDialog.value = false
    window.api.confirmClose()
  }
}

function handleCloseDiscard(): void {
  if (isCloseSaving.value) return
  clearAllAutoSaveTimers()
  showCloseDialog.value = false
  window.api.confirmClose()
}

function handleCloseCancel(): void {
  if (isCloseSaving.value) return
  showCloseDialog.value = false
  window.api.cancelClose()
  scheduleAutoSaveForDirtyTabs()
}

function handleMenuAction(action: MenuAction): void {
  switch (action) {
    case 'open-folder':
      void handleChooseFolder()
      break
    case 'new-note':
      if (folderPath.value) openCreateDialog('note', folderPath.value)
      break
    case 'new-folder':
      if (folderPath.value) openCreateDialog('folder', folderPath.value)
      break
    case 'save':
      if (!isLoadingNote.value) void saveActiveTab()
      break
    case 'open-settings':
      openSettings()
      break
    case 'refresh-notes':
      if (folderPath.value) void refreshNotes()
      break
  }
}

watch(
  [folderPath, currentNotePath],
  () => {
    window.api.setMenuState({
      hasFolder: Boolean(folderPath.value),
      hasNote: Boolean(currentNotePath.value)
    })
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  window.api.onCloseRequested(handleCloseRequested)
  window.api.onMenuAction(handleMenuAction)
  void loadSettings()
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
  window.api.offCloseRequested()
  window.api.offMenuAction()
  clearAllAutoSaveTimers()
})
</script>

<template>
  <div class="app-shell">
    <div class="workspace">
      <aside class="sidebar">
        <div class="sidebar__header">
          <div class="brand">
            <img class="brand__icon" src="./assets/icon.svg" alt="" />
            <div class="brand__text">
              <div class="brand__name">Cloudsidian</div>
              <div class="brand__subtitle">本地 Markdown 笔记</div>
            </div>
          </div>
        </div>
        <div class="sidebar__body">
          <template v-if="folderPath">
            <div class="vault-bar">
              <span class="vault-bar__name" :title="folderPath">
                <svg class="vault-bar__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10Z"
                  />
                </svg>
                <span class="vault-bar__text">{{ folderName }}</span>
              </span>
              <button
                class="vault-bar__switch"
                type="button"
                title="切换文件夹"
                @click="handleChooseFolder"
              >
                切换
              </button>
            </div>

            <div class="tree-toolbar">
              <button
                class="tree-toolbar__button"
                type="button"
                :disabled="isScanning"
                @click="openCreateDialog('note', folderPath)"
              >
                ＋ 笔记
              </button>
              <button
                class="tree-toolbar__button"
                type="button"
                :disabled="isScanning"
                @click="openCreateDialog('folder', folderPath)"
              >
                ＋ 文件夹
              </button>
              <button
                class="tree-toolbar__button"
                type="button"
                :disabled="isScanning"
                @click="refreshNotes"
              >
                刷新
              </button>
            </div>
            <p v-if="treeError" class="error-line">{{ treeError }}</p>

            <div class="file-tree">
              <p v-if="isScanning" class="placeholder-line">正在扫描文件夹…</p>
              <p v-else-if="scanError" class="error-line">{{ scanError }}</p>
              <p v-else-if="noteTree.length === 0" class="placeholder-line">
                没有找到 Markdown 笔记
              </p>
              <ul v-else class="tree-root">
                <FileTreeNode
                  v-for="node in noteTree"
                  :key="node.path"
                  :node="node"
                  :depth="0"
                  :selected-path="currentNotePath"
                  @select="handleSelectNote"
                  @rename="openRenameDialog"
                  @delete="handleDeleteEntry"
                  @create-note="openCreateDialog('note', $event.path)"
                />
              </ul>
            </div>
          </template>
          <template v-else>
            <button class="folder-button" type="button" @click="handleChooseFolder">
              打开文件夹
            </button>
            <p class="placeholder-line">选择一个文件夹作为笔记库</p>
          </template>
        </div>
        <div class="sidebar__footer">
          <button class="settings-button" type="button" @click="openSettings">⚙ 设置</button>
        </div>
      </aside>

      <main class="main-area">
        <div class="tab-bar">
          <div
            v-for="tab in tabs"
            :key="tab.id"
            class="tab-item"
            :class="{ 'tab-item--active': tab.id === activeTabId }"
          >
            <button
              class="tab-item__main"
              type="button"
              :title="tab.path"
              @click="activateTab(tab.id)"
            >
              <span class="tab-name">{{ tab.name }}</span>
              <span v-if="tab.isDirty" class="tab-dot" title="有未保存的修改"></span>
            </button>
            <button
              class="tab-item__close"
              type="button"
              title="关闭标签"
              aria-label="关闭标签"
              @click="requestCloseTab(tab)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m7 7 10 10M17 7 7 17" />
              </svg>
            </button>
          </div>
          <span v-if="tabs.length === 0" class="tab-empty">未打开笔记</span>
        </div>

        <div class="panes">
          <section class="pane editor-pane">
            <template v-if="currentNotePath">
              <p v-if="isLoadingNote" class="pane__hint">正在读取笔记…</p>
              <p v-else-if="noteError" class="error-line">{{ noteError }}</p>
              <textarea
                v-else
                v-model="noteContent"
                class="editor-input"
                spellcheck="false"
                @input="handleContentInput"
              ></textarea>
            </template>
            <template v-else>
              <div class="empty-state">
                <svg class="empty-state__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
                  <path d="M14 3v5h5" />
                  <path d="M9 13h6M9 16h4" />
                </svg>
                <p class="empty-state__title">还没有打开笔记</p>
                <p class="empty-state__hint">从左侧文件树选择一篇笔记，或点击「＋ 笔记」新建</p>
              </div>
            </template>
          </section>
          <section class="pane preview-pane">
            <MarkdownPreview
              v-if="currentNotePath && !isLoadingNote && !noteError"
              :source="noteContent"
            />
            <p v-else-if="currentNotePath && isLoadingNote" class="pane__hint">正在读取笔记…</p>
            <p v-else-if="currentNotePath && noteError" class="pane__hint">无法预览该笔记</p>
            <template v-else>
              <div class="empty-state">
                <svg class="empty-state__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <p class="empty-state__title">预览</p>
                <p class="empty-state__hint">打开笔记后，这里会实时显示 Markdown 渲染效果</p>
              </div>
            </template>
          </section>
        </div>
      </main>
    </div>

    <footer class="status-bar">
      <div class="status-bar__left">
        <template v-if="currentNotePath">
          <span>{{ noteContent.length }} 字符</span>
          <span class="status-sep">·</span>
          <span v-if="isSaving">保存中…</span>
          <span v-else-if="saveError" class="status-error">保存失败：{{ saveError }}</span>
          <span v-else-if="isDirty">
            {{ settings.autoSave ? '未保存（即将自动保存…）' : '未保存（Ctrl+S 保存）' }}
          </span>
          <span v-else>已保存</span>
          <template v-if="settings.showFilePath">
            <span class="status-sep">·</span>
            <span class="status-path" :title="currentNotePath">{{ currentNotePath }}</span>
          </template>
        </template>
        <span v-else>未打开笔记</span>
      </div>
      <button class="status-auto-save" type="button" title="打开设置" @click="openSettings">
        <span class="status-dot" :class="{ 'status-dot--on': settings.autoSave }"></span>
        <span>自动保存：{{ settings.autoSave ? '开' : '关' }}</span>
      </button>
    </footer>

    <div
      v-if="isSettingsOpen"
      class="close-dialog__overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      @keydown.esc="closeSettings"
    >
      <div class="close-dialog settings-dialog">
        <h2 id="settings-dialog-title" class="close-dialog__title">设置</h2>
        <div class="settings-item">
          <div>
            <div class="settings-item__label">自动保存</div>
            <p class="settings-item__desc">
              停止输入约 1 秒后自动把修改写回磁盘；关闭后仍可用 Ctrl+S 手动保存。
            </p>
          </div>
          <label class="switch">
            <input
              class="switch__input"
              type="checkbox"
              aria-label="自动保存"
              :checked="settings.autoSave"
              :disabled="isSettingsSaving"
              @change="handleToggleAutoSave"
            />
            <span class="switch__slider"></span>
          </label>
        </div>
        <div class="settings-item">
          <div>
            <div class="settings-item__label">状态栏显示文件路径</div>
            <p class="settings-item__desc">
              在底部状态栏显示当前笔记的绝对路径；开启多个标签时显示当前激活标签的路径。
            </p>
          </div>
          <label class="switch">
            <input
              class="switch__input"
              type="checkbox"
              aria-label="状态栏显示文件路径"
              :checked="settings.showFilePath"
              :disabled="isSettingsSaving"
              @change="handleToggleShowFilePath"
            />
            <span class="switch__slider"></span>
          </label>
        </div>
        <p v-if="settingsError" class="close-dialog__error">{{ settingsError }}</p>
        <div class="close-dialog__actions">
          <button class="dialog-button dialog-button--primary" type="button" @click="closeSettings">
            完成
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="inputDialog.visible"
      class="close-dialog__overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="input-dialog-title"
      @keydown.esc="closeInputDialog"
    >
      <form class="close-dialog input-dialog" @submit.prevent="submitInputDialog">
        <h2 id="input-dialog-title" class="close-dialog__title">{{ inputDialog.title }}</h2>
        <input
          ref="nameInput"
          v-model="inputDialog.name"
          class="input-dialog__input"
          type="text"
          :placeholder="inputDialog.placeholder"
          spellcheck="false"
          :disabled="inputDialog.submitting"
        />
        <p v-if="inputDialog.error" class="close-dialog__error">{{ inputDialog.error }}</p>
        <div class="close-dialog__actions">
          <button
            class="dialog-button dialog-button--primary"
            type="submit"
            :disabled="inputDialog.submitting"
          >
            {{ inputDialog.submitting ? '处理中…' : '确定' }}
          </button>
          <button
            class="dialog-button"
            type="button"
            :disabled="inputDialog.submitting"
            @click="closeInputDialog"
          >
            取消
          </button>
        </div>
      </form>
    </div>

    <div
      v-if="showCloseDialog"
      class="close-dialog__overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-dialog-title"
    >
      <div class="close-dialog">
        <h2 id="close-dialog-title" class="close-dialog__title">有未保存的修改</h2>
        <p class="close-dialog__desc">{{ closeDialogDescription }}</p>
        <p v-if="saveError" class="close-dialog__error">保存失败：{{ saveError }}</p>
        <div class="close-dialog__actions">
          <button
            class="dialog-button dialog-button--primary"
            type="button"
            :disabled="isCloseSaving || isSaving"
            @click="handleCloseSaveAndExit"
          >
            {{ isCloseSaving ? '保存中…' : '保存并退出' }}
          </button>
          <button
            class="dialog-button dialog-button--danger"
            type="button"
            :disabled="isCloseSaving"
            @click="handleCloseDiscard"
          >
            直接退出
          </button>
          <button
            class="dialog-button"
            type="button"
            :disabled="isCloseSaving"
            @click="handleCloseCancel"
          >
            取消
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="closingTab"
      class="close-dialog__overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tab-close-dialog-title"
    >
      <div class="close-dialog">
        <h2 id="tab-close-dialog-title" class="close-dialog__title">有未保存的修改</h2>
        <p class="close-dialog__desc">
          笔记「{{ closingTab.name }}」还有未保存的修改，关闭标签前要保存吗？
        </p>
        <p v-if="closingTab.saveError" class="close-dialog__error">
          保存失败：{{ closingTab.saveError }}
        </p>
        <div class="close-dialog__actions">
          <button
            class="dialog-button dialog-button--primary"
            type="button"
            :disabled="isTabCloseSaving"
            @click="handleTabCloseSave"
          >
            {{ isTabCloseSaving ? '保存中…' : '保存并关闭' }}
          </button>
          <button
            class="dialog-button dialog-button--danger"
            type="button"
            :disabled="isTabCloseSaving"
            @click="handleTabCloseDiscard"
          >
            不保存
          </button>
          <button
            class="dialog-button"
            type="button"
            :disabled="isTabCloseSaving"
            @click="handleTabCloseCancel"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: #1e1e1e;
  color: #d6d6d6;
  font-size: 14px;
}

.workspace {
  flex: 1;
  display: flex;
  min-height: 0;
}

.sidebar {
  flex: none;
  width: 240px;
  display: flex;
  flex-direction: column;
  background-color: #242424;
  border-right: 1px solid #2e2e2e;
}

.sidebar__header {
  flex: none;
  padding: 14px 16px;
  border-bottom: 1px solid #2e2e2e;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand__icon {
  flex: none;
  display: block;
  width: 28px;
  height: 28px;
  border-radius: 7px;
}

.brand__name {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  color: #f0f0f0;
}

.brand__subtitle {
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.4;
  color: #7a7a7a;
}

.sidebar__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}

.folder-button {
  padding: 8px 12px;
  border: 1px solid #3a3a3a;
  border-radius: 6px;
  background-color: #2f2f2f;
  color: #e6e6e6;
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s;
}

.folder-button:hover {
  background-color: #3a3a3a;
  border-color: #4a4a4a;
}

.folder-button:active {
  background-color: #2a2a2a;
}

.vault-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.vault-bar__name {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: #e6e6e6;
}

.vault-bar__icon {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: #8a8a8a;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.vault-bar__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vault-bar__switch {
  flex: none;
  padding: 2px 8px;
  border: 1px solid #3a3a3a;
  border-radius: 5px;
  background-color: transparent;
  color: #9a9a9a;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s;
}

.vault-bar__switch:hover {
  border-color: #4a4a4a;
  background-color: #2f2f2f;
  color: #e6e6e6;
}

.file-tree {
  flex: 1;
  min-height: 0;
  margin: 0 -8px;
  overflow-y: auto;
}

.file-tree::-webkit-scrollbar {
  width: 8px;
}

.file-tree::-webkit-scrollbar-thumb {
  border-radius: 4px;
  background-color: #3a3a3a;
}

.tree-root {
  margin: 0;
  padding: 0;
}

.error-line {
  font-size: 12px;
  line-height: 1.5;
  color: #e08a8a;
  word-break: break-all;
}

.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.tab-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 10px;
  background-color: #202020;
  border-bottom: 1px solid #2e2e2e;
  overflow-x: auto;
  overflow-y: hidden;
}

.tab-bar::-webkit-scrollbar {
  height: 0;
}

.tab-item {
  flex: none;
  display: flex;
  align-items: center;
  max-width: 240px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: 6px;
  background-color: #262626;
  color: #b8b8b8;
  font-size: 13px;
  transition:
    background-color 0.15s,
    border-color 0.15s,
    color 0.15s;
}

.tab-item:hover {
  background-color: #2e2e2e;
  color: #e0e0e0;
}

.tab-item--active,
.tab-item--active:hover {
  border-color: #4a4266;
  background-color: #332d52;
  color: #f0f0f0;
}

.tab-item__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 100%;
  padding: 0 4px 0 12px;
  border: none;
  background-color: transparent;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
}

.tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: #e5b567;
}

.tab-item__close {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-right: 3px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background-color: transparent;
  color: #8a8a8a;
  cursor: pointer;
}

.tab-item__close svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tab-item__close:hover {
  background-color: #4a3535;
  color: #e08a8a;
}

.tab-empty {
  padding: 0 4px;
  font-size: 13px;
  color: #6f6f6f;
}

.panes {
  flex: 1;
  display: flex;
  min-height: 0;
}

.pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  padding: 24px;
}

.editor-pane {
  background-color: #1e1e1e;
  border-right: 1px solid #2e2e2e;
}

.editor-input {
  flex: 1;
  align-self: stretch;
  width: 100%;
  min-height: 0;
  padding: 0;
  border: none;
  outline: none;
  resize: none;
  background-color: transparent;
  color: #d6d6d6;
  font-family: inherit;
  font-size: 14px;
  line-height: 1.8;
  user-select: text;
  caret-color: #e6e6e6;
}

.preview-pane {
  background-color: #212121;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}

.empty-state__icon {
  width: 36px;
  height: 36px;
  margin-bottom: 4px;
  fill: none;
  stroke: #555555;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.empty-state__title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  color: #9a9a9a;
}

.empty-state__hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: #6f6f6f;
}

.pane__hint,
.placeholder-line {
  font-size: 13px;
  color: #6f6f6f;
}

.status-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 26px;
  padding: 0 12px 0 16px;
  background-color: #1a1a1a;
  border-top: 1px solid #2e2e2e;
  font-size: 12px;
  color: #8a8a8a;
  white-space: nowrap;
}

.status-bar__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}

.status-sep {
  color: #555555;
}

.status-error {
  color: #e08a8a;
}

.status-path {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #7a7a7a;
  user-select: text;
}

.status-auto-save {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border: none;
  border-radius: 4px;
  background-color: transparent;
  color: #8a8a8a;
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.status-auto-save:hover {
  background-color: #2a2a2a;
  color: #d6d6d6;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: #5a5a5a;
}

.status-dot--on {
  background-color: #7bd88f;
}

.close-dialog__overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: rgba(0, 0, 0, 0.55);
}

.close-dialog {
  width: 400px;
  max-width: 100%;
  padding: 20px 22px;
  border: 1px solid #3a3a3a;
  border-radius: 10px;
  background-color: #2a2a2a;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
}

.close-dialog__title {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 600;
  color: #f0f0f0;
}

.close-dialog__desc {
  margin: 0 0 16px;
  font-size: 13px;
  line-height: 1.6;
  color: #b8b8b8;
  word-break: break-all;
}

.close-dialog__error {
  margin: -6px 0 12px;
  font-size: 12px;
  line-height: 1.5;
  color: #e08a8a;
  word-break: break-all;
}

.close-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.dialog-button {
  padding: 7px 14px;
  border: 1px solid #3f3f3f;
  border-radius: 6px;
  background-color: #333333;
  color: #e0e0e0;
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition:
    background-color 0.15s,
    border-color 0.15s;
}

.dialog-button:hover:not(:disabled) {
  background-color: #3d3d3d;
  border-color: #4a4a4a;
}

.dialog-button:disabled {
  opacity: 0.55;
  cursor: default;
}

.dialog-button--primary {
  border-color: transparent;
  background-color: #6c5ce7;
  color: #ffffff;
}

.dialog-button--primary:hover:not(:disabled) {
  border-color: transparent;
  background-color: #7d6ef0;
}

.dialog-button--danger {
  border-color: #5a3a3a;
  background-color: #332929;
  color: #e08a8a;
}

.dialog-button--danger:hover:not(:disabled) {
  border-color: #6d4646;
  background-color: #403030;
}

.tree-toolbar {
  display: flex;
  gap: 6px;
}

.tree-toolbar__button {
  flex: 1;
  padding: 5px 4px;
  border: 1px solid #383838;
  border-radius: 5px;
  background-color: #2b2b2b;
  color: #b8b8b8;
  font-family: inherit;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.tree-toolbar__button:hover:not(:disabled) {
  background-color: #343434;
  color: #e6e6e6;
}

.tree-toolbar__button:disabled {
  opacity: 0.5;
  cursor: default;
}

.input-dialog {
  width: 380px;
}

.input-dialog__input {
  width: 100%;
  margin: 4px 0 14px;
  padding: 8px 10px;
  border: 1px solid #454545;
  border-radius: 6px;
  outline: none;
  background-color: #1f1f1f;
  color: #e6e6e6;
  font-family: inherit;
  font-size: 13px;
  user-select: text;
}

.input-dialog__input:focus {
  border-color: #7c6ab0;
}

.input-dialog__input::placeholder {
  color: #6f6f6f;
}

.sidebar__footer {
  flex: none;
  padding: 10px 12px;
  border-top: 1px solid #2e2e2e;
}

.settings-button {
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background-color: transparent;
  color: #b8b8b8;
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.settings-button:hover {
  background-color: #2e2e2e;
  color: #e6e6e6;
}

.settings-dialog {
  width: 440px;
}

.settings-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  padding: 12px 14px;
  border: 1px solid #383838;
  border-radius: 8px;
  background-color: #242424;
}

.settings-item + .settings-item {
  margin-top: -6px;
}

.settings-item__label {
  font-size: 14px;
  font-weight: 500;
  color: #e6e6e6;
}

.settings-item__desc {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: #8f8f8f;
}

.switch {
  position: relative;
  flex: none;
  display: inline-block;
  width: 38px;
  height: 22px;
  margin-top: 2px;
  cursor: pointer;
}

.switch__input {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
}

.switch__slider {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background-color: #4a4a4a;
  transition: background-color 0.18s;
}

.switch__slider::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background-color: #f0f0f0;
  transition: transform 0.18s;
}

.switch__input:checked + .switch__slider {
  background-color: #6c5ce7;
}

.switch__input:checked + .switch__slider::before {
  transform: translateX(16px);
}

.switch__input:disabled + .switch__slider {
  opacity: 0.6;
}

.switch__input:focus-visible + .switch__slider {
  outline: 2px solid #8b7bf5;
  outline-offset: 2px;
}
</style>
