// @vitest-environment jsdom
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StageList from '../app/components/StageList.vue'

const keys = ['quote', 'artwork', 'payment', 'production', 'finishing', 'qc', 'delivery']
const labels = ['Quote', 'Artwork', 'Payment', 'Production', 'Finishing', 'Quality check', 'Delivery']

function makeJob(active = 'production') {
  const activeIndex = keys.indexOf(active)
  const ticket = {
    current_stage_key: active,
    stages: keys.map((key, index) => ({
      key,
      label: labels[index],
      state: index < activeIndex ? 'done' : index === activeIndex ? 'current' : 'upcoming',
      entered_at: index <= activeIndex ? '2026-12-25T08:00:00Z' : null,
      exited_at: index < activeIndex ? '2026-12-25T09:00:00Z' : null,
      duration_seconds: index < activeIndex ? 3600 : null,
    })),
    started_at: '2026-12-25T08:00:00Z',
    due_at: '2026-12-25T12:00:00Z',
    server_now: '2026-12-25T10:00:00Z',
    overdue_level: 'on_track',
    progress: { mode: 'time', percent: 50, elapsed_seconds: 7200, remaining_seconds: 7200, overdue_seconds: 0, paused: false },
    next_action: { code: 'none', label: 'No action needed', actor: 'none' },
    attention: { needs_you: false },
  }
  return { status: 'in_production', ticket }
}

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.useRealTimers()
})

describe('StageList live tracker', () => {
  it('renders the active position and advances real elapsed/remaining clocks', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live' },
    })
    expect(wrapper.text()).toContain('Stage 4 of 7')
    expect(wrapper.get('[data-testid="elapsed-time"]').text()).toBe('02:00:00')
    expect(wrapper.get('[data-testid="remaining-time"]').text()).toBe('02:00:00')

    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.get('[data-testid="elapsed-time"]').text()).toBe('02:00:01')
    expect(wrapper.get('[data-testid="remaining-time"]').text()).toBe('01:59:59')
  })

  it('updates the rail, status, and action from a new server projection', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live' },
    })
    const updated = makeJob('qc')
    updated.ticket.server_now = '2026-12-25T11:00:00Z'
    updated.ticket.progress = { mode: 'time', percent: 75, elapsed_seconds: 10800, remaining_seconds: 3600, overdue_seconds: 0, paused: false }
    updated.ticket.attention = { needs_you: true }
    updated.ticket.next_action = { code: 'confirm_artwork', label: 'Confirm artwork', actor: 'buyer' }
    await wrapper.setProps({ job: updated, ticket: updated.ticket, stages: updated.ticket.stages })

    expect(wrapper.text()).toContain('Stage 6 of 7')
    expect(wrapper.text()).toContain('Needs You')
    expect(wrapper.text()).toContain('Confirm artwork')
    expect(wrapper.get('[aria-current="step"]').text()).toContain('Quality check')
  })

  it('keeps the last projection visible while disconnected and refreshes on reconnection', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    const refresh = vi.fn()
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live', refresh },
    })
    await wrapper.setProps({ connection: 'offline' })
    expect(wrapper.text()).toContain('Live updates are offline. Showing the last synced progress.')
    expect(wrapper.text()).toContain('Stage 4 of 7')
    await wrapper.setProps({ connection: 'reconnecting' })
    expect(wrapper.text()).toContain('polling is active')
    await wrapper.setProps({ connection: 'live' })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('Live updates are offline')
  })

  it('does not show a stale Needs you badge for another role’s action', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    job.ticket.attention = { needs_you: true }
    job.ticket.next_action = { code: 'approve', label: 'Approve production', actor: 'manager' }
    wrapper = mount(StageList, {
      props: {
        job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live',
        status: { label: 'Needs you', tone: 'needs' },
      },
    })
    expect(wrapper.get('.tracker-status').text()).toBe('Production')
    expect(wrapper.get('.tracker-status').classes()).not.toContain('tone-needs')
  })

  it('shows a server waiting pause without calling it overdue', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    job.ticket.due_at = '2026-12-25T09:00:00Z'
    job.ticket.overdue_level = 'waiting_on_buyer'
    job.ticket.progress = { mode: 'time', percent: 100, elapsed_seconds: 7200, remaining_seconds: 0, overdue_seconds: 0, paused: true }
    job.ticket.next_action = { code: 'none', label: 'Waiting for you to pay', actor: 'buyer' }
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live' },
    })
    expect(wrapper.get('.tracker-status').text()).toBe('Waiting')
    expect(wrapper.get('[data-testid="remaining-time"]').text()).toBe('Waiting on you')
    expect(wrapper.find('.tracker-status.tone-overdue').exists()).toBe(false)
  })

  it('does not invent a percentage or estimate when only stage position is known', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob()
    job.ticket.started_at = null
    job.ticket.due_at = null
    job.ticket.stages = job.ticket.stages.map(stage => ({ ...stage, entered_at: null }))
    job.ticket.progress = { mode: 'stage', percent: 43, elapsed_seconds: null, remaining_seconds: null, overdue_seconds: 0, paused: false }
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live' },
    })
    expect(wrapper.get('[data-testid="stage-position"]').text()).toBe('Stage 4 of 7')
    expect(wrapper.get('[data-testid="elapsed-time"]').text()).toBe('Not available')
    expect(wrapper.get('[data-testid="remaining-time"]').text()).toBe('Not available')
    expect(wrapper.find('.time-window').exists()).toBe(false)
  })

  it('shows a completed state without a countdown or an action', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const job = makeJob('delivery')
    job.ticket.stages = job.ticket.stages.map(stage => ({ ...stage, state: 'done' }))
    job.ticket.overdue_level = 'done'
    job.ticket.progress = { mode: 'stage', percent: 100, elapsed_seconds: 7200, remaining_seconds: 0, overdue_seconds: 0, paused: false }
    wrapper = mount(StageList, {
      props: { job, ticket: job.ticket, stages: job.ticket.stages, role: 'buyer', connection: 'live' },
    })
    expect(wrapper.text()).toContain('All 7 stages complete')
    expect(wrapper.text()).toContain('Completed')
    expect(wrapper.text()).toContain('No action needed')
    expect(wrapper.get('[data-testid="remaining-time"]').text()).toBe('Completed')
  })
})
