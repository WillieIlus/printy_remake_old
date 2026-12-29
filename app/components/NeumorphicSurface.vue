<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  as?: string
  variant?: 'raised' | 'inset' | 'flat' | 'dark' | 'shell'
  selected?: boolean
  interactive?: boolean
}>(), { as: 'div', variant: 'raised', selected: false, interactive: false })

const classes = computed(() => [
  'neu-surface',
  `neu-surface--${props.variant}`,
  { 'is-selected': props.selected, 'is-interactive': props.interactive },
])
</script>

<template>
  <component :is="as" :class="classes">
    <slot />
  </component>
</template>
