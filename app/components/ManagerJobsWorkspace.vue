<script setup lang="ts">
import { ArrowRight, CircleAlert, Clock3, Package, Search } from 'lucide-vue-next'
import {
  dateLabel, managerJobListItem, timeLabel, uniqueJobRows,
} from '~/utils/managerDashboard'

const { changed } = useLive()
const { formatRelative } = useRelativeTime()
const jobsResource = useResource(() => api('dashboard/partner/jobs/'))
watchLiveChanges(changed, () => { void jobsResource.reload() })

const rows = computed(() => asList(jobsResource.data.value))
const items = computed(() => uniqueJobRows(rows.value).map((row) => managerJobListItem(row)))
const query = ref('')
const section = ref('all')
const selectedId = ref<number | null>(null)

const sectionOptions = [
  ['all', 'All jobs'],
  ['new', 'New'],
  ['paid', 'Paid'],
  ['in_progress', 'In progress'],
  ['finished', 'Finished'],
  ['completed', 'Completed'],
] as const

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (section.value === 'needs' && !item.needs) return false
    if (section.value !== 'all' && section.value !== 'needs' && item.section && item.section !== section.value) return false
    if (!needle) return true
    return [item.code, item.description, item.client, item.stageLabel, item.nextAction?.label, item.owner]
      .filter(Boolean).join(' ').toLowerCase().includes(needle)
  })
})

watch(filtered, (list) => {
  if (list.some((item) => Number(item.id) === Number(selectedId.value))) return
  const preferred = list.find((item) => item.needs) || list[0]
  selectedId.value = preferred ? Number(preferred.id) : null
}, { immediate: true })

const selected = computed(() => filtered.value.find((item) => Number(item.id) === Number(selectedId.value)) || filtered.value[0] || null)
const selectedProgressStyle = computed(() => ({ width: `${selected.value?.progress ?? 0}%` }))
const canOpenAction = computed(() => Boolean(selected.value && selected.value.nextAction?.code !== 'none' && selected.value.nextAction?.actor === 'manager'))

function selectJob(id: number) {
  selectedId.value = Number(id)
}

function badgeTone(item: any): 'orange' | 'red' | 'green' | 'charcoal' | 'neutral' {
  if (item.needs) return 'orange'
  if (item.overdue) return 'red'
  if (item.status?.tone === 'completed') return 'green'
  if (item.section === 'in_progress') return 'charcoal'
  return 'neutral'
}
</script>

<template>
  <NeumorphicSurface as="section" variant="shell" class="jobs-workspace" aria-label="Managed jobs">
    <div class="jobs-workspace-rail neu-rail">
      <div class="jobs-workspace-tools">
        <label class="neu-input" style="display:flex;align-items:center;gap:10px;">
          <Search :size="17" aria-hidden="true" />
          <span class="sr-only">Search jobs</span>
          <input
            v-model="query"
            type="search"
            placeholder="Search jobs, clients…"
            autocomplete="off"
            style="width:100%;min-width:0;border:0;outline:0;background:transparent;color:inherit;"
          >
        </label>
        <label class="sr-only" for="manager-jobs-section">Filter jobs by stage</label>
        <select id="manager-jobs-section" v-model="section" class="field neu-input jobs-workspace-select">
          <option v-for="[value, label] in sectionOptions" :key="value" :value="value">{{ label }}</option>
          <option value="needs">Needs you</option>
        </select>
      </div>

      <DataState
        :loading="jobsResource.loading.value && !items.length"
        :error="jobsResource.error.value"
        :empty="!items.length"
        empty-text="No jobs yet. A job starts once a quote has been paid."
        @retry="jobsResource.reload"
      >
        <ul v-if="filtered.length" class="jobs-list" aria-label="Jobs">
          <li v-for="item in filtered" :key="item.id">
            <NeumorphicListItem
              :selected="Number(item.id) === Number(selected?.id)"
              :aria-pressed="Number(item.id) === Number(selected?.id)"
              :aria-current="Number(item.id) === Number(selected?.id) || undefined"
              @click="selectJob(item.id)"
            >
              <NeumorphicIconContainer tone="neutral">
                <Package :size="23" aria-hidden="true" />
              </NeumorphicIconContainer>
              <span class="jobs-item-copy">
                <span class="jobs-item-title">
                  <b>{{ item.code }}</b>
                  <NeumorphicBadge :tone="badgeTone(item)">{{ item.status.label }}</NeumorphicBadge>
                </span>
                <span class="jobs-item-desc">{{ item.description }}<template v-if="item.client"> · {{ item.client }}</template></span>
                <span class="jobs-item-meta">{{ item.stageLabel }} · {{ item.nextAction.label }}</span>
                <span v-if="item.progress !== null" class="neu-progress" role="img" :aria-label="`Job progress ${item.progress}%`">
                  <span class="neu-progress-fill" :style="{ width: `${item.progress}%` }" />
                </span>
              </span>
              <span class="jobs-item-side">
                <span v-if="item.overdue" class="inline-flex items-center gap-1 font-bold text-danger"><CircleAlert :size="13" />Overdue</span>
                <time v-if="item.at" :datetime="item.at" :title="timeLabel(item.at)">{{ formatRelative(item.at) }}</time>
                <span class="inline-flex items-center gap-1"><Clock3 :size="13" />{{ item.remaining }}</span>
              </span>
            </NeumorphicListItem>
          </li>
        </ul>
        <p v-else class="jobs-item-meta" style="padding:16px 4px;">No jobs match the current filter.</p>
      </DataState>
    </div>

    <NeumorphicSurface as="section" variant="flat" class="jobs-workspace-detail neu-pane" aria-label="Selected job">
      <template v-if="selected">
        <div class="jobs-detail-head">
          <div>
            <h2 class="jobs-detail-title">{{ selected.code }}</h2>
            <p class="jobs-detail-sub">{{ selected.description }}<template v-if="selected.client"> · {{ selected.client }}</template></p>
          </div>
          <NeumorphicBadge :tone="badgeTone(selected)">{{ selected.status.label }}</NeumorphicBadge>
        </div>

        <dl class="jobs-detail-grid">
          <NeumorphicInset as="div" class="jobs-detail-cell">
            <dt>Current stage</dt>
            <dd>{{ selected.stageLabel }}</dd>
          </NeumorphicInset>
          <NeumorphicInset as="div" class="jobs-detail-cell">
            <dt>Next action</dt>
            <dd>{{ selected.nextAction.label }}</dd>
          </NeumorphicInset>
          <NeumorphicInset as="div" class="jobs-detail-cell">
            <dt>Waiting on</dt>
            <dd>{{ selected.owner }}</dd>
          </NeumorphicInset>
          <NeumorphicInset as="div" class="jobs-detail-cell">
            <dt>Due</dt>
            <dd>{{ selected.due ? dateLabel(selected.due) : selected.remaining }}</dd>
          </NeumorphicInset>
        </dl>

        <div v-if="selected.progress !== null" style="margin-top:18px;">
          <p class="jobs-item-meta" style="margin:0 0 8px;">Progress · {{ selected.progress }}%</p>
          <span class="neu-progress" role="img" :aria-label="`Job progress ${selected.progress}%`">
            <span class="neu-progress-fill" :style="selectedProgressStyle" />
          </span>
        </div>

        <div class="jobs-detail-actions">
          <NuxtLink :to="`/manager/jobs/${selected.id}`" class="btn btn-primary">
            {{ canOpenAction ? selected.nextAction.label : 'Open job' }} <ArrowRight :size="16" aria-hidden="true" />
          </NuxtLink>
        </div>
      </template>
      <p v-else class="jobs-item-meta" style="padding:20px 0;">Select a job to see its stage and next action.</p>
    </NeumorphicSurface>
  </NeumorphicSurface>
</template>
