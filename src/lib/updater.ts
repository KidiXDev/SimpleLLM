import { invoke } from '@tauri-apps/api/core'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { toast } from 'vue-sonner'

import { reportError } from './notify'

async function install(update: Update) {
  const progress = toast.loading('Downloading update', { duration: Infinity })
  try {
    await update.download()
    // On Windows, installing ends the process without the exit event that normally deletes these.
    await invoke('temp_delete_private')
    await update.install()
    await invoke('restart')
  } catch (e) {
    reportError(e)
  } finally {
    toast.dismiss(progress)
  }
}

export async function checkForUpdate(): Promise<boolean> {
  const update = await check()
  if (!update) return false
  toast(`SimpleLLM ${update.version} is available`, {
    id: 'update',
    duration: Infinity,
    closeButton: true,
    action: { label: 'Install and restart', onClick: () => void install(update) },
  })
  return true
}
