import { Trash2Icon } from '@lucide/vue'
import { ref, shallowRef } from 'vue'

import type { Action } from '@/lib/actions'

export function useDeleteConfirm<T>(remove: (item: T) => Promise<unknown>) {
  const target = shallowRef<T>()
  const open = ref(false)

  const action = (item: T): Action => ({
    label: 'Delete',
    icon: Trash2Icon,
    destructive: true,
    separated: true,
    run: () => {
      target.value = item
      open.value = true
    },
  })

  async function confirm() {
    const item = target.value
    open.value = false
    if (item !== undefined) await remove(item)
  }

  return { target, open, action, confirm }
}
