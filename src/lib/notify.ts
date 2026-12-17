import { toast } from 'vue-sonner'

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function reportError(e: unknown) {
  console.error(e)
  toast.error(errorText(e))
}
