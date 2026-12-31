import { describe, expect, it } from 'vitest'
import {
  stageSummary,
  trackerAction,
  trackerNeedsAction,
  trackerStageDuration,
  trackerTiming,
} from '../app/utils/jobTracker'

const keys = ['quote', 'payment', 'artwork', 'production', 'delivery']
const labels = ['Quote', 'Payment', 'Artwork', 'Production', 'Delivery']

function stages(active = 'production', state = 'current') {
  return keys.map((key, index) => ({
    key,
    label: labels[index],
    state: index < keys.indexOf(active) ? 'done' : index === keys.indexOf(active) ? state : 'upcoming',
    entered_at: index < keys.indexOf(active)
      ? `2026-12-25T0${index}:00:00Z`
      : index === keys.indexOf(active) ? '2026-12-25T08:00:00Z' : null,
    exited_at: index < keys.indexOf(active) ? `2026-12-25T0${index + 1}:00:00Z` : null,
    duration_seconds: index < keys.indexOf(active) ? 3600 : null,
  }))
}

function ticket(active = 'production', overrides: Record<string, any> = {}) {
  return {
    current_stage_key: active,
    stages: stages(active),
    started_at: '2026-12-25T08:00:00Z',
    due_at: '2026-12-25T12:00:00Z',
    server_now: '2026-12-25T10:00:00Z',
    overdue_level: 'on_track',
    progress: {
      mode: 'time', percent: 50, elapsed_seconds: 7200, remaining_seconds: 7200,
      overdue_seconds: 0, paused: false,
    },
    next_action: { code: 'none', label: 'No action needed', actor: 'none' },
    attention: { needs_you: false },
    ...overrides,
  }
}

function at(value: string, synced = '2026-12-25T10:00:00Z') {
  return {
    nowMs: Date.parse(value),
    syncedServerMs: Date.parse(synced),
    syncedLocalMs: Date.parse(synced) - 1000,
  }
}

describe('live job tracker projections', () => {
  it.each([
    ['quote', 'Stage 1 of 5'],
    ['production', 'Stage 4 of 5'],
    ['delivery', 'Stage 5 of 5'],
  ])('shows the real position for the %s stage', (active, position) => {
    const summary = stageSummary(stages(active), ticket(active))
    expect(summary.positionLabel).toBe(position)
    expect(summary.current?.key).toBe(active)
    expect(summary.stageCount).toBe(5)
    expect(summary.stages.map(stage => stage.key)).toEqual(keys)
  })

  it('marks all stages complete without inventing a stage or a partial percentage', () => {
    const allDone = keys.map((key, index) => ({
      key, label: labels[index], state: 'done', entered_at: '2026-12-25T08:00:00Z',
      exited_at: '2026-12-25T09:00:00Z', duration_seconds: 3600,
    }))
    const summary = stageSummary(allDone, ticket('delivery', { stages: allDone, overdue_level: 'done' }))
    expect(summary.completed).toBe(true)
    expect(summary.positionLabel).toBe('All 5 stages complete')
    expect(summary.doneCount).toBe(5)
    expect(summary).not.toHaveProperty('percent')
  })

  it('folds legacy Finishing and QC into Production overlays and uses recorded stage durations', () => {
    const legacy = [
      { key: 'quote', label: 'Quote', state: 'done', entered_at: '2026-12-25T00:00:00Z', exited_at: '2026-12-25T01:00:00Z', duration_seconds: 3600 },
      { key: 'artwork', label: 'Artwork', state: 'done', entered_at: '2026-12-25T01:00:00Z', exited_at: '2026-12-25T02:00:00Z', duration_seconds: 3600 },
      { key: 'payment', label: 'Payment', state: 'done', entered_at: '2026-12-25T02:00:00Z', exited_at: '2026-12-25T03:00:00Z', duration_seconds: 3600 },
      { key: 'production', label: 'Production', state: 'done', entered_at: '2026-12-25T08:00:00Z', exited_at: '2026-12-25T09:00:00Z', duration_seconds: 3600 },
      { key: 'finishing', label: 'Finishing', state: 'current', entered_at: '2026-12-25T09:00:00Z', exited_at: null, duration_seconds: null },
      { key: 'qc', label: 'Quality check', state: 'upcoming', entered_at: null, exited_at: null, duration_seconds: null },
      { key: 'delivery', label: 'Delivery', state: 'upcoming', entered_at: null, exited_at: null, duration_seconds: null },
    ]
    const summary = stageSummary(legacy)
    expect(summary.stages.map(stage => stage.key)).toEqual(keys)
    const production = summary.stages.find(stage => stage.key === 'production')
    expect(production?.state).toBe('current')
    expect(production?.overlays?.finishing?.label).toBe('Finishing')
    expect(production?.overlays?.qc?.label).toBe('Quality check')
    const done = trackerStageDuration(summary.stages[0], at('2026-12-25T10:00:00Z'))
    const current = trackerStageDuration(production!, at('2026-12-25T10:00:00Z'))
    expect(done).toMatchObject({ seconds: 3600 })
    expect(current).toMatchObject({ seconds: 7200 })
  })

  it('advances real elapsed and remaining time without restarting on a reload', () => {
    const projection = ticket()
    const first = trackerTiming(projection, null, projection, at('2026-12-25T10:00:01Z'))
    expect(first.elapsedSeconds).toBe(7201)
    expect(first.remainingSeconds).toBe(7199)
    expect(first.timeWindowPercent).toBe(50)

    const reloaded = ticket('production', {
      server_now: '2026-12-25T11:00:00Z',
      progress: { mode: 'time', percent: 75, elapsed_seconds: 10800, remaining_seconds: 3600, overdue_seconds: 0, paused: false },
    })
    const second = trackerTiming(reloaded, null, reloaded, at('2026-12-25T11:00:01Z', '2026-12-25T11:00:00Z'))
    expect(second.elapsedSeconds).toBe(10801)
    expect(second.remainingSeconds).toBe(3599)
  })

  it('shows overdue duration from the real deadline and removes the remaining countdown', () => {
    const projection = ticket('production', {
      server_now: '2026-12-25T12:00:01Z',
      overdue_level: 'overdue',
      progress: { mode: 'time', percent: 100, elapsed_seconds: 14401, remaining_seconds: 0, overdue_seconds: 1, paused: false },
    })
    const timing = trackerTiming(projection, null, projection, at('2026-12-25T12:00:01Z', '2026-12-25T12:00:01Z'))
    expect(timing.overdue).toBe(true)
    expect(timing.overdueSeconds).toBe(1)
    expect(timing.remainingSeconds).toBeNull()
  })

  it('crosses a real deadline locally without overriding a waiting pause', () => {
    const projection = ticket('production', {
      server_now: '2026-12-25T11:59:59Z',
      progress: { mode: 'time', percent: 99, elapsed_seconds: 14399, remaining_seconds: 1, overdue_seconds: 0, paused: false },
    })
    const timing = trackerTiming(projection, null, projection, at('2026-12-25T12:00:01Z', '2026-12-25T11:59:59Z'))
    expect(timing.overdue).toBe(true)
    expect(timing.overdueSeconds).toBe(1)

    const waiting = ticket('production', {
      server_now: '2026-12-25T12:00:01Z', overdue_level: 'waiting_on_buyer',
      progress: { mode: 'time', percent: 100, elapsed_seconds: 14401, remaining_seconds: 0, overdue_seconds: 0, paused: true },
    })
    const paused = trackerTiming(waiting, null, waiting, at('2026-12-25T12:00:01Z', '2026-12-25T12:00:01Z'))
    expect(paused.paused).toBe(true)
    expect(paused.overdue).toBe(false)
    expect(paused.remainingSeconds).toBeNull()
  })

  it('leaves missing estimates unavailable and uses only a real current-stage timestamp for elapsed', () => {
    const projection = ticket('production', {
      started_at: null, due_at: null,
      progress: { mode: 'stage', percent: 43, elapsed_seconds: null, remaining_seconds: null, overdue_seconds: 0, paused: false },
    })
    const timing = trackerTiming(projection, null, projection, at('2026-12-25T10:00:00Z'))
    expect(timing.remainingSeconds).toBeNull()
    expect(timing.timeWindowPercent).toBeNull()
    expect(timing.elapsedSource).toBe('stage')
    expect(timing.elapsedSeconds).toBe(7200)

    const noTimestamp = { ...projection, stages: stages('production').map(stage => ({ ...stage, entered_at: null })) }
    const missing = trackerTiming(noTimestamp, null, noTimestamp, at('2026-12-25T10:00:00Z'))
    expect(missing.elapsedSeconds).toBeNull()
    expect(missing.remainingSeconds).toBeNull()

    const dueOnly = { ...projection, due_at: '2026-12-25T09:00:00Z' }
    const afterDue = trackerTiming(dueOnly, null, dueOnly, at('2026-12-25T11:00:00Z'))
    expect(afterDue.overdue).toBe(false)
    expect(afterDue.remainingSeconds).toBeNull()

    const stageWithStaleTimes = { ...dueOnly, started_at: '2026-12-25T08:00:00Z' }
    const stageAfterDue = trackerTiming(stageWithStaleTimes, null, stageWithStaleTimes, at('2026-12-25T11:00:00Z'))
    expect(stageAfterDue.overdue).toBe(false)
    expect(stageAfterDue.remainingSeconds).toBeNull()
    expect(stageAfterDue.timeWindowPercent).toBeNull()
  })

  it('does not expose another role’s action as Needs you', () => {
    const projection = ticket('production', {
      next_action: { code: 'approve', label: 'Approve production', actor: 'manager' },
      attention: { needs_you: true },
    })
    expect(trackerNeedsAction(projection, null, projection, 'buyer')).toBe(false)
    expect(trackerNeedsAction(projection, null, projection, 'manager')).toBe(true)
    expect(trackerAction(projection, null, 'manager')).toMatchObject({ code: 'approve', actor: 'manager' })
  })

  it('uses the viewer attention reason when an older next action is empty', () => {
    const projection = ticket('delivery', {
      next_action: { code: 'none', label: 'Waiting for the next update', actor: 'none' },
      attention: {
        needs_you: true,
        primary_code: 'confirm_delivery',
        reasons: [{ code: 'confirm_delivery', label: 'I received it', target: '/buyer/jobs/5' }],
      },
    })
    expect(trackerAction(projection, null, 'buyer')).toMatchObject({ code: 'confirm_delivery', label: 'I received it', actor: 'buyer' })
    expect(trackerNeedsAction(projection, null, projection, 'buyer')).toBe(true)
  })

  it('uses the printer action fallback without changing the workflow', () => {
    const assignment = { printer_action: { action: 'advance', label: 'Start production', stage_key: 'production' } }
    expect(trackerAction(null, assignment, 'printer')).toMatchObject({ code: 'advance', actor: 'printer' })
  })
})
