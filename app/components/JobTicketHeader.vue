<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  reference: string
  title?: string
  stageLabel?: string
  statusLabel?: string
  tone?: 'needs' | 'waiting' | 'done' | 'overdue'
  createdAt?: string | null
  dueAt?: string | null
  managerName?: string | null
  legacyReferences?: string[]
  back?: string
}>(), {
  title: 'Job Ticket',
  stageLabel: '',
  statusLabel: '',
  tone: 'waiting',
  createdAt: null,
  dueAt: null,
  managerName: null,
  legacyReferences: () => [],
  back: '',
})

const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined

async function copyReference() {
  if (!props.reference) return
  try {
    await navigator.clipboard.writeText(props.reference)
    copied.value = true
    if (resetTimer) clearTimeout(resetTimer)
    resetTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    copied.value = false
  }
}

onBeforeUnmount(() => { if (resetTimer) clearTimeout(resetTimer) })
</script>

<template>
  <header class="jt-header app-surface p-5" data-testid="job-ticket-header">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0">
        <p class="jt-kicker">Job Ticket</p>
        <div class="mt-1 flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-bold text-ink sm:text-2xl">{{ reference || title }}</h1>
          <button
            v-if="reference"
            type="button"
            class="btn btn-secondary jt-copy"
            :aria-label="copied ? 'Reference copied' : `Copy ${reference}`"
            @click="copyReference"
          >
            <Check v-if="copied" :size="14" aria-hidden="true" />
            <Copy v-else :size="14" aria-hidden="true" />
            <span>{{ copied ? 'Copied' : 'Copy' }}</span>
          </button>
        </div>
        <p v-if="title && title !== reference" class="mt-1 text-sm text-muted">{{ title }}</p>
        <p v-if="legacyReferences.length" class="mt-1 text-xs text-muted">
          Also known as {{ legacyReferences.join(', ') }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span v-if="stageLabel" class="jt-chip" data-testid="ticket-stage">{{ stageLabel }}</span>
        <span :class="['jt-status', `tone-${tone}`]" data-testid="ticket-status">{{ statusLabel || stageLabel }}</span>
      </div>
    </div>
    <dl class="jt-meta mt-4">
      <div v-if="createdAt"><dt>Created</dt><dd>{{ dateTime(createdAt) }}</dd></div>
      <div v-if="dueAt"><dt>Due</dt><dd>{{ dateTime(dueAt) }}</dd></div>
      <div v-if="managerName"><dt>Print manager</dt><dd>{{ managerName }}</dd></div>
    </dl>
    <NuxtLink v-if="back" :to="back" class="jt-back">← Back</NuxtLink>
  </header>
</template>

<style scoped>
.jt-kicker { color: #D64225; font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
.jt-copy { min-height: 30px; padding: 4px 10px; font-size: 11px; gap: 5px; }
.jt-chip { display: inline-flex; align-items: center; min-height: 28px; padding: 5px 10px; border: 1px solid #E8E0D5; border-radius: 999px; background: #F6F4EE; color: #17191D; font-size: 11px; font-weight: 700; }
.jt-status { display: inline-flex; align-items: center; min-height: 28px; padding: 5px 10px; border: 1px solid transparent; border-radius: 999px; font-size: 11px; font-weight: 800; }
.jt-status.tone-needs { border-color: #F2C49F; background: #FFF0E5; color: #B85212; }
.jt-status.tone-overdue { border-color: #EEC5B8; background: #FCE9E7; color: #C94040; }
.jt-status.tone-done { border-color: rgb(39 148 93 / .25); background: #E7F4EC; color: #27945D; }
.jt-status.tone-waiting { border-color: #E8E0D5; background: #EFEBE4; color: #77736C; }
.jt-meta { display: flex; flex-wrap: wrap; gap: 10px 24px; color: #77736C; font-size: 12px; }
.jt-meta div { display: flex; gap: 6px; }
.jt-meta dt { font-weight: 700; }
.jt-meta dd { margin: 0; color: #17191D; }
.jt-back { display: inline-block; margin-top: 12px; font-size: 12px; font-weight: 600; color: #D64225; }
</style>
