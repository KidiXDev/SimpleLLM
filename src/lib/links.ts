import { openUrl } from '@tauri-apps/plugin-opener'

export function hostname(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

export function openExternal(url: string) {
  openUrl(url).catch((e: unknown) => console.error('Could not open link', e))
}
