<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  as?: string
  type?: string
  selected?: boolean
}>(), { as: 'button', type: 'button', selected: false })

const classes = computed(() => ['neu-list-item', { 'is-selected': props.selected }])
</script>

<template>
  <component :is="as" :class="classes" :type="as === 'button' ? type : undefined">
    <slot />
  </component>
</template>
