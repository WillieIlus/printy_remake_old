import { describe, expect, it } from 'vitest'
import {
  buildSpeedRows, managerEntry, offeredTierKeys, recommendedManagerId,
  reconcileManagerSpeed, shownManagers,
} from '~/utils/calculatorFlow'

// Mirrors the backend payloads: public-preview speed_options (platform
// tiers) and recommended-manager tiers (ranked managers per tier, each with
// their tier price + ready label; backend flags managers[0].recommended).
const speeds = [
  { key: 'standard', label: 'Standard', total: '1000.00', surcharge_percent: 0 },
  { key: 'faster', label: 'Faster +40%', total: '1400.00', surcharge_percent: 40 },
  { key: 'fastest', label: 'Fastest +80%', total: '1800.00', surcharge_percent: 80 },
]
const speedKeys = speeds.map(o => o.key)

const manager = (id: string, extra: Record<string, any> = {}) => ({
  public_id: id,
  display_name: id === 'brian' ? 'Brian Otieno' : 'Alex Mwangi',
  verified: true,
  recommended: false,
  ready_label: '',
  price: null as any,
  ...extra,
})
const priced = (total: string, ready: string) => ({ total, per_piece: '10.00', currency: 'KES', ready_label: ready })

const tiers = {
  standard: {
    key: 'standard', label: 'Standard',
    managers: [
      manager('brian', { recommended: true, price: priced('1000.00', 'Ready by Mon 5 Jan'), ready_label: 'Ready by Mon 5 Jan' }),
      manager('alex', { price: priced('1000.00', 'Ready by Tue 6 Jan'), ready_label: 'Ready by Tue 6 Jan' }),
    ],
  },
  faster: {
    key: 'faster', label: 'Faster +40%',
    managers: [
      manager('brian', { recommended: true, price: priced('1400.00', 'Ready by today'), ready_label: 'Ready by today' }),
    ],
  },
  fastest: { key: 'fastest', label: 'Fastest +80%', not_offered: true, managers: [] },
}

describe('shownManagers (Step 2 shortlist)', () => {
  it('takes the standard tier first and keeps backend ranking order', () => {
    const shown = shownManagers(tiers, speedKeys)
    expect(shown.tierKey).toBe('standard')
    expect(shown.managers.map(m => m.public_id)).toEqual(['brian', 'alex'])
  })

  it('falls back to the next offered tier when standard is empty', () => {
    const shown = shownManagers({ ...tiers, standard: { key: 'standard', managers: [] } }, speedKeys)
    expect(shown.tierKey).toBe('faster')
    expect(shown.managers.map(m => m.public_id)).toEqual(['brian'])
  })

  it('returns nothing when no tier offers a manager', () => {
    expect(shownManagers({}, speedKeys)).toEqual({ tierKey: null, managers: [] })
  })
})

describe('recommendedManagerId', () => {
  it('honours the backend recommended flag', () => {
    expect(recommendedManagerId(tiers.standard.managers)).toBe('brian')
  })

  it('falls back to the first manager when none is flagged', () => {
    expect(recommendedManagerId([manager('alex'), manager('brian')])).toBe('alex')
  })

  it('is null for an empty list', () => {
    expect(recommendedManagerId([])).toBeNull()
  })
})

describe('buildSpeedRows (Step 3)', () => {
  it('shows platform estimates before a manager is chosen', () => {
    const rows = buildSpeedRows(speeds, tiers, null, 'KES')
    expect(rows.map(r => r.available)).toEqual([true, true, true])
    expect(rows.map(r => r.total)).toEqual(['1000.00', '1400.00', '1800.00'])
    expect(rows[0].readyLabel).toBe('Ready by Mon 5 Jan')
    expect(rows[1].note).toBe('+40% on standard')
  })

  it('prices every tier from the selected manager once Brian is chosen', () => {
    const rows = buildSpeedRows(speeds, tiers, 'brian', 'KES')
    expect(rows[0]).toMatchObject({ available: true, managerPriced: true, total: '1000.00', readyLabel: 'Ready by Mon 5 Jan' })
    expect(rows[1]).toMatchObject({ available: true, managerPriced: true, total: '1400.00', readyLabel: 'Ready by today' })
    expect(rows[2].available).toBe(false)
    expect(rows[2].total).toBeNull()
  })

  it('marks tiers the selected manager does not offer as unavailable', () => {
    const rows = buildSpeedRows(speeds, tiers, 'alex', 'KES')
    expect(rows.map(r => r.available)).toEqual([true, false, false])
    // Alex's prices, never Brian's.
    expect(rows[0].readyLabel).toBe('Ready by Tue 6 Jan')
  })

  it('changing the manager replaces the rows — no mixing of two managers', () => {
    const brianRows = buildSpeedRows(speeds, tiers, 'brian', 'KES')
    const alexRows = buildSpeedRows(speeds, tiers, 'alex', 'KES')
    expect(brianRows[1].available).toBe(true)
    expect(alexRows[1].available).toBe(false)
    expect(brianRows[0].readyLabel).not.toBe(alexRows[0].readyLabel)
  })
})

describe('reconcileManagerSpeed (single authoritative selection)', () => {
  it('keeps a valid manager + speed untouched', () => {
    expect(reconcileManagerSpeed({ tiers, speedKeys, managerId: 'brian', speed: 'faster' }))
      .toEqual({ managerId: 'brian', speed: 'faster' })
  })

  it('falls back to standard when the manager does not offer the chosen speed', () => {
    expect(reconcileManagerSpeed({ tiers, speedKeys, managerId: 'alex', speed: 'faster' }))
      .toEqual({ managerId: 'alex', speed: 'standard' })
  })

  it('falls back to the first offered tier when standard is not offered', () => {
    const noStandard = {
      ...tiers,
      standard: { key: 'standard', managers: [] },
    }
    expect(reconcileManagerSpeed({ tiers: noStandard, speedKeys, managerId: 'brian', speed: 'standard' }))
      .toEqual({ managerId: 'brian', speed: 'faster' })
  })

  it('clears a manager who vanished from every tier instead of keeping their price', () => {
    expect(reconcileManagerSpeed({ tiers, speedKeys, managerId: 'ghost', speed: 'standard' }))
      .toEqual({ managerId: null, speed: 'standard' })
  })

  it('leaves the choice alone before tiers load or when none is selected', () => {
    expect(reconcileManagerSpeed({ tiers: {}, speedKeys, managerId: 'brian', speed: 'fastest' }))
      .toEqual({ managerId: 'brian', speed: 'fastest' })
    expect(reconcileManagerSpeed({ tiers, speedKeys, managerId: null, speed: 'fastest' }))
      .toEqual({ managerId: null, speed: 'fastest' })
  })

  it('transferring selection to another manager never resurrects the old one', () => {
    const first = reconcileManagerSpeed({ tiers, speedKeys, managerId: 'brian', speed: 'faster' })
    const second = reconcileManagerSpeed({ tiers, speedKeys, managerId: 'alex', speed: first.speed })
    expect(second).toEqual({ managerId: 'alex', speed: 'standard' })
    expect(managerEntry(tiers, 'faster', second.managerId)).toBeNull()
    expect(offeredTierKeys(tiers, speedKeys, second.managerId)).toEqual(['standard'])
  })
})
