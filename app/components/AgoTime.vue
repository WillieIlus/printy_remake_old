<script setup lang="ts">
// Relative time ("30 seconds ago") that keeps itself current while the page
// sits open. The absolute date stays in the tooltip.
const props = defineProps<{ at?: string | null }>()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 20_000) })
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
const label = computed(() => timeAgo(props.at, now.value))
</script>
<template>
  <time v-if="at && label" :datetime="at" :title="dateTime(at)">{{ label }}</time>
</template>
