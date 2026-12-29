<script setup lang="ts">
import NeumorphicSurface from './NeumorphicSurface.vue'

withDefaults(defineProps<{ as?: string }>(), { as: 'div' })
</script>

<template>
  <NeumorphicSurface :as="as" variant="inset">
    <slot />
  </NeumorphicSurface>
</template>
