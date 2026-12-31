import { defineStore } from 'pinia'
import { ref } from 'vue'

import { newId } from '@/lib/types'
import type { ReviewComment } from '@/plugins/host/review'

/** Comments on diffs that were not sent yet, by chat. They are kept until the app closes. */
export const useReviews = defineStore('reviews', () => {
  const comments = ref<Record<string, ReviewComment[]>>({})

  const of = (conversationId: string) => comments.value[conversationId] ?? []

  function add(conversationId: string, comment: Omit<ReviewComment, 'id' | 'text'>) {
    comments.value[conversationId] = [...of(conversationId), { ...comment, id: newId(), text: '' }]
  }

  function remove(conversationId: string, ids: string[]) {
    comments.value[conversationId] = of(conversationId).filter((c) => !ids.includes(c.id))
  }

  return { comments, of, add, remove }
})
