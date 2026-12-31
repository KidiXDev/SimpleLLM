import { invoke } from '@tauri-apps/api/core'

import type { Conversation } from '@/lib/types'
import { useProjects } from '@/stores/projects'

import { createWorkspace } from './folders'

interface ChatTemp {
  folder: string
  scratchpad: string
}

export const openTemp = (c: Conversation) =>
  invoke<ChatTemp>('temp_open', { id: c.id, private: c.private })

export const deleteTemp = (conversationId: string) => invoke('temp_delete', { id: conversationId })

export async function openWorkspace(c: Conversation) {
  const { folder, scratchpad } = await openTemp(c)
  const chosen = useProjects().foldersOf(c)
  return createWorkspace(chosen.length ? chosen : [folder], scratchpad)
}
