<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  as?: string
  type?: string
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
}>(), { as: 'button', type: 'button', variant: 'secondary' })

const variantClass = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  quiet: 'btn-quiet',
  danger: 'btn-danger',
}

const classes = computed(() => ['btn', variantClass[props.variant], 'neu-button'])
</script>

<template>
  <component :is="as" :class="classes" :type="as === 'button' ? type : undefined">
    <slot />
  </component>
</template>
