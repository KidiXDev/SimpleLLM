import { openUrl } from '@tauri-apps/plugin-opener'

export function openExternal(url: string) {
  openUrl(url).catch((e: unknown) => console.error('Could not open link', e))
}
