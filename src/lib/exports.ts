import { toast } from 'vue-sonner'

import type { CardV3 } from '@/lib/cards/card'
import { cardToPng } from '@/lib/cards/io'
import { avatarPng, safeFileName, saveFile } from '@/lib/files'
import type { Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'

export async function exportConversation(c: Conversation) {
  const data = await useChats().exportChat(c)
  if (await saveFile(`${safeFileName(c.title)}.json`, JSON.stringify(data, null, 2), 'json')) {
    toast.success('Chat exported')
  }
}

export async function exportCard(card: CardV3, avatar: string | null, format: 'png' | 'json') {
  const contents =
    format === 'json' ? JSON.stringify(card, null, 2) : cardToPng(card, await avatarPng(avatar))
  if (await saveFile(`${safeFileName(card.data.name)}.${format}`, contents, format)) {
    toast.success('Exported')
  }
}
