import { invoke } from '@tauri-apps/api/core'

import type { Conversation } from '@/lib/types'
import { useProjects } from '@/stores/projects'

import { createWorkspace } from './folders'

interface ChatTemp {
  /** Where the chat works while the user has not chosen a folder. */
  folder: string
  scratchpad: string
}

/** The chat's temporary folders, created when they are missing. */
export const openTemp = (c: Conversation) =>
  invoke<ChatTemp>('temp_open', { id: c.id, private: c.private })

export const deleteTemp = (conversationId: string) => invoke('temp_delete', { id: conversationId })

/** The folders a chat works in, with its scratchpad. */
export async function openWorkspace(c: Conversation) {
  const { folder, scratchpad } = await openTemp(c)
  const chosen = useProjects().foldersOf(c)
  return createWorkspace(chosen.length ? chosen : [folder], scratchpad)
}
