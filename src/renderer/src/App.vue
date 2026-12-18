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
  lastFolder: '',
  windowBounds: null,
  windowMaximized: false
})
const isSettingsOpen = ref(false)
const isSettingsSaving = ref(false)
const settingsError = ref<string | null>(null)
let autoSaveTimer: number | null = null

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

const currentNotePath = ref<string | null>(null)
const currentNoteName = ref<string | null>(null)
const noteContent = ref('')
const isLoadingNote = ref(false)
const noteError = ref<string | null>(null)
const isDirty = ref(false)
const isSaving = ref(false)
const saveError = ref<string | null>(null)
const showCloseDialog = ref(false)
const isCloseSaving = ref(false)
let noteRequestId = 0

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

function resetCurrentNote(): void {
  clearAutoSaveTimer()
  noteRequestId++
  currentNotePath.value = null
  currentNoteName.value = null
  noteContent.value = ''
  noteError.value = null
  isDirty.value = false
  saveError.value = null
  isLoadingNote.value = false
}

async function saveCurrentNote(): Promise<void> {
  const path = currentNotePath.value
  if (!path || !isDirty.value || isSaving.value) return

  clearAutoSaveTimer()
  const contentToSave = noteContent.value
  isSaving.value = true
  saveError.value = null

  try {
    await window.api.saveNote(path, contentToSave)
    if (currentNotePath.value === path) {
      isDirty.value = noteContent.value !== contentToSave
    }
  } catch (error) {
    if (currentNotePath.value === path) {
      saveError.value = getErrorMessage(error, '保存笔记失败')
    }
  } finally {
    isSaving.value = false
  }
}

async function handleChooseFolder(): Promise<void> {
  if (isDirty.value) {
    await saveCurrentNote()
    if (isDirty.value) return
  }

  const selectedPath = await window.api.openFolder()
  if (selectedPath) {
    folderPath.value = selectedPath
    resetCurrentNote()
    try {
      settings.value = await window.api.updateSettings({ lastFolder: selectedPath })
    } catch (error) {
      settingsError.value = getErrorMessage(error, '保存文件夹设置失败')
    }
    await loadNotes(selectedPath)
  }
}

async function handleSelectNote(node: NoteTreeNode): Promise<void> {
  if (node.path === currentNotePath.value) return

  if (isDirty.value) {
    await saveCurrentNote()
    if (isDirty.value) return
  }

  clearAutoSaveTimer()
  const requestId = ++noteRequestId
  currentNotePath.value = node.path
  currentNoteName.value = node.name
  isLoadingNote.value = true
  noteError.value = null
  saveError.value = null
  isDirty.value = false

  try {
    const content = await window.api.readNote(node.path)
    if (requestId !== noteRequestId) return
    noteContent.value = content
  } catch (error) {
    if (requestId !== noteRequestId) return
    noteContent.value = ''
    noteError.value = getErrorMessage(error, '读取笔记失败')
  } finally {
    if (requestId === noteRequestId) {
      isLoadingNote.value = false
    }
  }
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
  const current = currentNotePath.value
  if (!current) return
  if (current === oldPath) {
    currentNotePath.value = renamed.path
    currentNoteName.value = renamed.name
  } else if (current.startsWith(oldPath + '\\') || current.startsWith(oldPath + '/')) {
    currentNotePath.value = renamed.path + current.slice(oldPath.length)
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

async function handleDeleteEntry(node: NoteTreeNode): Promise<void> {
  treeError.value = null
  try {
    const deleted = await window.api.deleteEntry(node.path, node.type)
    if (!deleted) return
    const current = currentNotePath.value
    if (
      current &&
      (current === node.path ||
        current.startsWith(node.path + '\\') ||
        current.startsWith(node.path + '/'))
    ) {
      resetCurrentNote()
    }
    await refreshNotes()
  } catch (error) {
    treeError.value = getErrorMessage(error, '删除失败')
  }
}

function handleContentInput(): void {
  isDirty.value = true
  saveError.value = null
  scheduleAutoSave()
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (!isLoadingNote.value) {
      void saveCurrentNote()
    }
  }
}

function clearAutoSaveTimer(): void {
  if (autoSaveTimer !== null) {
    window.clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }
}

function scheduleAutoSave(): void {
  clearAutoSaveTimer()
  if (!settings.value.autoSave || !isDirty.value || !currentNotePath.value) return

  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null
    if (!settings.value.autoSave || !isDirty.value) return
    if (isLoadingNote.value || isSaving.value) {
      scheduleAutoSave()
      return
    }
    void saveCurrentNote()
  }, AUTO_SAVE_DELAY)
}

async function loadSettings(): Promise<void> {
  try {
    settings.value = await window.api.getSettings()
    if (settings.value.autoSave && isDirty.value) {
      scheduleAutoSave()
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
      scheduleAutoSave()
    } else {
      clearAutoSaveTimer()
    }
  } catch (error) {
    target.checked = settings.value.autoSave
    settingsError.value = getErrorMessage(error, '保存设置失败')
  } finally {
    isSettingsSaving.value = false
  }
}

function handleCloseRequested(): void {
  clearAutoSaveTimer()
  if (!isDirty.value) {
    window.api.confirmClose()
    return
  }
  showCloseDialog.value = true
}

async function handleCloseSaveAndExit(): Promise<void> {
  if (isCloseSaving.value || isSaving.value) return
  isCloseSaving.value = true
  await saveCurrentNote()
  isCloseSaving.value = false
  if (!isDirty.value) {
    showCloseDialog.value = false
    window.api.confirmClose()
  }
}

function handleCloseDiscard(): void {
  if (isCloseSaving.value) return
  clearAutoSaveTimer()
  showCloseDialog.value = false
  window.api.confirmClose()
}

function handleCloseCancel(): void {
  if (isCloseSaving.value) return
  showCloseDialog.value = false
  window.api.cancelClose()
  scheduleAutoSave()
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
      if (!isLoadingNote.value) void saveCurrentNote()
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
  clearAutoSaveTimer()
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
          <div v-if="currentNoteName" class="tab-item">
            <span class="tab-name">{{ currentNoteName }}</span>
            <span v-if="isDirty" class="tab-dot" title="有未保存的修改"></span>
          </div>
          <span v-else class="tab-empty">未打开笔记</span>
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
        <p class="close-dialog__desc">
          当前笔记「{{ currentNoteName }}」还有未保存的修改，关闭窗口前要保存吗？
        </p>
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
  height: 38px;
  padding: 0 12px;
  background-color: #202020;
  border-bottom: 1px solid #2e2e2e;
}

.tab-item {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 260px;
  padding: 5px 12px;
  border-radius: 6px;
  background-color: #2c2c2c;
  color: #e6e6e6;
  font-size: 13px;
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

.tab-empty {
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
