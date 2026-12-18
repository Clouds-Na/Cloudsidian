import type { Dirent } from 'node:fs'
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import type { EntryInfo, EntryType, NoteTreeNode } from '../shared/types'

const IGNORED_DIRS = new Set(['node_modules'])
const INVALID_NAME_CHARS = /[\\/:*?"<>|]/

function compareNames(a: NoteTreeNode, b: NoteTreeNode): number {
  return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' })
}

function hasControlChar(text: string): boolean {
  return [...text].some((char) => char.charCodeAt(0) < 32)
}

function normalizeName(rawName: string): string {
  const name = rawName.trim()
  if (!name) throw new Error('名称不能为空')
  if (name === '.' || name === '..') throw new Error('名称无效')
  if (name.startsWith('.')) throw new Error('名称不能以点开头')
  if (name.endsWith('.')) throw new Error('名称不能以点结尾')
  if (INVALID_NAME_CHARS.test(name) || hasControlChar(name)) {
    throw new Error('名称不能包含 \\ / : * ? " < > | 等字符')
  }
  if (name.length > 100) throw new Error('名称不能超过 100 个字符')
  return name
}

function toNoteFileName(rawName: string): { displayName: string; fileName: string } {
  let name = normalizeName(rawName)
  if (name.toLowerCase().endsWith('.md')) {
    name = name.slice(0, -3)
  }
  const displayName = normalizeName(name)
  return { displayName, fileName: `${displayName}.md` }
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

async function ensureTargetFree(targetPath: string, originalPath?: string): Promise<void> {
  if (originalPath && targetPath.toLowerCase() === originalPath.toLowerCase()) return
  if (await pathExists(targetPath)) {
    throw new Error('已存在同名文件或文件夹')
  }
}

async function listEntries(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

async function readFolder(dir: string): Promise<NoteTreeNode[]> {
  const entries = await listEntries(dir)
  const folders: NoteTreeNode[] = []
  const files: NoteTreeNode[] = []

  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue
    if (entry.isSymbolicLink()) continue

    const fullPath = join(dir, entry.name)

    if (entry.isDirectory()) {
      folders.push({
        name: entry.name,
        path: fullPath,
        type: 'folder',
        children: await readFolder(fullPath)
      })
    } else if (entry.isFile()) {
      const ext = extname(entry.name)
      if (ext.toLowerCase() !== '.md') continue
      files.push({
        name: entry.name.slice(0, -ext.length),
        path: fullPath,
        type: 'file'
      })
    }
  }

  folders.sort(compareNames)
  files.sort(compareNames)
  return [...folders, ...files]
}

export async function readNoteTree(rootDir: string): Promise<NoteTreeNode[]> {
  return readFolder(rootDir)
}

export async function readNote(filePath: string): Promise<string> {
  if (extname(filePath).toLowerCase() !== '.md') {
    throw new Error('只能读取 Markdown 文件')
  }
  return readFile(filePath, 'utf-8')
}

export async function writeNote(filePath: string, content: string): Promise<void> {
  if (extname(filePath).toLowerCase() !== '.md') {
    throw new Error('只能写入 Markdown 文件')
  }
  await writeFile(filePath, content, 'utf-8')
}

export async function createNote(parentDir: string, rawName: string): Promise<EntryInfo> {
  const { displayName, fileName } = toNoteFileName(rawName)
  const fullPath = join(parentDir, fileName)
  await ensureTargetFree(fullPath)
  await writeFile(fullPath, '', 'utf-8')
  return { name: displayName, path: fullPath, type: 'file' }
}

export async function createFolder(parentDir: string, rawName: string): Promise<EntryInfo> {
  const name = normalizeName(rawName)
  const fullPath = join(parentDir, name)
  await ensureTargetFree(fullPath)
  await mkdir(fullPath)
  return { name, path: fullPath, type: 'folder' }
}

export async function renameEntry(
  targetPath: string,
  rawName: string,
  type: EntryType
): Promise<EntryInfo> {
  if (type === 'file') {
    const { displayName, fileName } = toNoteFileName(rawName)
    const newPath = join(dirname(targetPath), fileName)
    if (newPath !== targetPath) {
      await ensureTargetFree(newPath, targetPath)
      await rename(targetPath, newPath)
    }
    return { name: displayName, path: newPath, type }
  }

  const name = normalizeName(rawName)
  const newPath = join(dirname(targetPath), name)
  if (newPath !== targetPath) {
    await ensureTargetFree(newPath, targetPath)
    await rename(targetPath, newPath)
  }
  return { name, path: newPath, type }
}

export async function folderExists(folderPath: string): Promise<boolean> {
  try {
    return (await stat(folderPath)).isDirectory()
  } catch {
    return false
  }
}
