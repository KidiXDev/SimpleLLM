import { toast } from 'vue-sonner'

import type { CardV3 } from '@/lib/cards/card'
import { cardToPng } from '@/lib/cards/io'
import { parseChatFile } from '@/lib/chatImport'
import { avatarPng, fileExtension, pickFiles, safeFileName, saveFile } from '@/lib/files'
import { errorText } from '@/lib/notify'
import type { CreatedFile } from '@/lib/tools'
import type { Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'

export async function exportConversation(c: Conversation) {
  const data = await useChats().exportChat(c)
  if (await saveFile(`${safeFileName(c.title)}.json`, JSON.stringify(data, null, 2), 'json')) {
    toast.success('Chat exported')
  }
}

export async function downloadFile({ name, content }: CreatedFile) {
  if (await saveFile(name, content, fileExtension(name))) toast.success('File saved')
}

export async function importChats(): Promise<Conversation | undefined> {
  const chats = useChats()
  let last: Conversation | undefined
  for (const file of await pickFiles('.json,.jsonl', true)) {
    try {
      last = await chats.importChat(parseChatFile(file.name, await file.text()))
    } catch (e) {
      toast.error(`${file.name}: ${errorText(e)}`)
    }
  }
  if (last) toast.success('Chat imported')
  return last
}

export async function exportCard(card: CardV3, avatar: string | null, format: 'png' | 'json') {
  const contents =
    format === 'json' ? JSON.stringify(card, null, 2) : cardToPng(card, await avatarPng(avatar))
  if (await saveFile(`${safeFileName(card.data.name)}.${format}`, contents, format)) {
    toast.success('Exported')
  }
}
