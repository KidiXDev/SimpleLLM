import { invoke } from '@tauri-apps/api/core'

export const getSecret = (name: string) => invoke<string | null>('secret_get', { name })

export const setSecret = (name: string, value: string) =>
  invoke<void>('secret_set', { name, value })

export const deleteSecret = (name: string) => invoke<void>('secret_delete', { name })
