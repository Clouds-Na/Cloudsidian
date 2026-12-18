import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { AppSettings, WindowBounds } from '../shared/types'

export const DEFAULT_SETTINGS: AppSettings = {
  autoSave: false,
  showFilePath: true,
  lastFolder: '',
  windowBounds: null,
  windowMaximized: false
}

function normalizeBounds(value: unknown): WindowBounds | null {
  if (!value || typeof value !== 'object') return null
  const bounds = value as Record<string, unknown>
  const { x, y, width, height } = bounds
  if (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y) &&
    typeof width === 'number' &&
    Number.isFinite(width) &&
    typeof height === 'number' &&
    Number.isFinite(height)
  ) {
    return {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height)
    }
  }
  return null
}

function normalizeSettings(value: unknown): AppSettings {
  const source: Record<string, unknown> =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

  return {
    autoSave: typeof source.autoSave === 'boolean' ? source.autoSave : DEFAULT_SETTINGS.autoSave,
    showFilePath:
      typeof source.showFilePath === 'boolean'
        ? source.showFilePath
        : DEFAULT_SETTINGS.showFilePath,
    lastFolder:
      typeof source.lastFolder === 'string' ? source.lastFolder : DEFAULT_SETTINGS.lastFolder,
    windowBounds: normalizeBounds(source.windowBounds),
    windowMaximized:
      typeof source.windowMaximized === 'boolean'
        ? source.windowMaximized
        : DEFAULT_SETTINGS.windowMaximized
  }
}

export async function readSettings(filePath: string): Promise<AppSettings> {
  try {
    const raw = await readFile(filePath, 'utf-8')
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

// 串行化写入，避免窗口移动与设置开关同时写 settings.json 时互相覆盖
let writeChain: Promise<void> = Promise.resolve()

export async function writeSettings(
  filePath: string,
  patch: Partial<AppSettings>
): Promise<AppSettings> {
  let result: AppSettings = { ...DEFAULT_SETTINGS }

  const task = writeChain.then(async () => {
    const current = await readSettings(filePath)
    const next = normalizeSettings({ ...current, ...patch })
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, JSON.stringify(next, null, 2), 'utf-8')
    result = next
  })

  writeChain = task.catch(() => undefined)
  await task
  return result
}

// 同步写入：用于关闭窗口等需要立即落盘的场景
export function writeSettingsSync(filePath: string, patch: Partial<AppSettings>): AppSettings {
  let current: AppSettings = { ...DEFAULT_SETTINGS }
  try {
    current = normalizeSettings(JSON.parse(readFileSync(filePath, 'utf-8')))
  } catch {
    // 文件不存在或损坏时使用默认设置
  }
  const next = normalizeSettings({ ...current, ...patch })
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8')
  return next
}
