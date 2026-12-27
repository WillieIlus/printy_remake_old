import { onBeforeUnmount, onMounted, ref } from 'vue'
import { relativeTime } from '~/utils/format'

/**
 * One small clock per visible list.  Relative labels stay current even when no
 * socket event arrives, while the absolute timestamp remains in `datetime`.
 */
export function useRelativeTime() {
  const now = ref(new Date())
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    timer = setInterval(() => { now.value = new Date() }, 1000)
  })
  onBeforeUnmount(() => {
    if (timer) clearInterval(timer)
  })
  return {
    now,
    formatRelative: (value?: string | null) => relativeTime(value, now.value),
  }
}
