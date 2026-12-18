import { open, save } from '@tauri-apps/plugin-dialog'
import { writeFile, writeTextFile } from '@tauri-apps/plugin-fs'

/** Returns false when the user cancels the dialog. */
export async function saveFile(
  defaultPath: string,
  contents: string | Uint8Array,
  extension: string,
): Promise<boolean> {
  const path = await save({
    defaultPath,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  })
  if (!path) return false
  if (typeof contents === 'string') await writeTextFile(path, contents)
  else await writeFile(path, contents)
  return true
}

/** Returns null when the user cancels the dialog. */
export const pickFolder = () => open({ directory: true })

export const pickFiles = (accept: string, multiple = false) =>
  new Promise<File[]>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.addEventListener('change', () => resolve([...(input.files ?? [])]))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })

export const TEXT_FILE_ACCEPT = [
  'text/*',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.jsonl',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.log',
  '.html',
  '.css',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.vue',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.cs',
  '.rb',
  '.php',
  '.swift',
  '.sh',
  '.ps1',
  '.sql',
].join(',')

const MAX_TEXT_FILE_CHARS = 500_000

// shortcut: no PDF/DOCX text extraction (needs a dependency like pdfjs-dist), add if asked.
export async function readTextFile(file: Blob & { name: string }): Promise<string> {
  const text = await file.text()
  if (text.includes('\u0000')) throw new Error(`${file.name} is not a text file`)
  if (text.length > MAX_TEXT_FILE_CHARS) throw new Error(`${file.name} is too large`)
  return text
}

export const safeFileName = (name: string) =>
  name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'untitled'

export const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as string))
    reader.addEventListener('error', () => reject(reader.error ?? new Error('Could not read file')))
    reader.readAsDataURL(file)
  })

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.addEventListener('load', () => resolve(img))
    img.addEventListener('error', () => reject(new Error('Could not load image')))
    img.src = src
  })

/** PNG bytes for an avatar data URL, re-encoding other formats; a plain placeholder when there is none. */
export async function avatarPng(avatar: string | null): Promise<Uint8Array> {
  if (avatar?.startsWith('data:image/png;base64,')) {
    return Uint8Array.from(atob(avatar.slice(avatar.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  }
  const canvas = document.createElement('canvas')
  const img = avatar ? await loadImage(avatar) : null
  canvas.width = img?.naturalWidth ?? 400
  canvas.height = img?.naturalHeight ?? 600
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  if (img) ctx.drawImage(img, 0, 0)
  else {
    ctx.fillStyle = '#737373'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not encode PNG')
  return new Uint8Array(await blob.arrayBuffer())
}
