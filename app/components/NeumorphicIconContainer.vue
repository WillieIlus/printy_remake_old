<script setup lang="ts">
withDefaults(defineProps<{
  as?: string
  tone?: 'neutral' | 'orange' | 'charcoal' | 'blue' | 'green' | 'red' | 'purple'
}>(), { as: 'span', tone: 'neutral' })
</script>

<template>
  <component :is="as" :class="['neu-icon', `neu-icon--${tone}`]">
    <slot />
  </component>
</template>
