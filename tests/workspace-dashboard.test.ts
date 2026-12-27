import { describe, expect, it } from 'vitest'
import { projectDashboardRow, projectDashboardRows } from '../app/utils/workspaceDashboard'
import { activityItems } from '../app/utils/managerDashboard'

const SHOP = 'Zebrafin Secret Press'
const CLIENT = 'Quillon Privateer'
const CLIENT_TOTAL = '9137.00'
const PRODUCTION_COST = '5261.00'

function source() {
  return {
    id: 7,
    code: 'JOB-0007',
    product_label: 'business_cards',
    manager_name: 'Public Manager',
    shop_name: SHOP,
    assigned_shop_name: SHOP,
    client_name: CLIENT,
    customer_email: 'quillon@example.test',
    client_total: CLIENT_TOTAL,
    production_cost: PRODUCTION_COST,
    shop_payout: '5011.00',
    pricing: { client_total: CLIENT_TOTAL, production_cost: PRODUCTION_COST },
    canonical: {
      quantity: 100,
      spec_summary: { product_type: 'business_card', quantity: 100 },
      notes: `Internal note for ${CLIENT}`,
    },
    ticket: {
      stages: [
        { key: 'production', label: `Production at ${SHOP}`, state: 'current', notes: `Client ${CLIENT}` },
        { key: 'qc', label: 'Quality check', state: 'upcoming' },
      ],
      next_action: { key: 'review', label: `Review ${CLIENT} total ${CLIENT_TOTAL}`, actor: 'manager', target: '/app/manager/jobs/7' },
      owner: { name: CLIENT, label: CLIENT, role: 'manager', is_mine: false },
      server_now: '2026-12-25T00:00:00Z',
    },
    workflow: { completed_at: null, notes: `Private ${SHOP}` },
    next_step: { label: `Call ${CLIENT}`, next_action: { key: 'call', label: `Call ${CLIENT}` } },
    timing: { due_date: '2026-12-30T00:00:00Z', stage_owner: 'printer' },
    notes: `Do not render ${CLIENT} or ${SHOP}`,
  }
}

function text(value: unknown) {
  return JSON.stringify(value)
}

function keys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keys)
  if (!value || typeof value !== 'object') return []
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [key, ...keys(child)])
}

describe('buyer and printer dashboard privacy projections', () => {
  it('removes shop identity and production economics from every buyer field', () => {
    const row = projectDashboardRow('buyer', source())
    expect(text(row)).not.toContain(SHOP)
    expect(text(row)).not.toContain(PRODUCTION_COST)
    expect(text(row)).not.toContain('5011.00')
    expect(keys(row)).not.toEqual(expect.arrayContaining(['shop_name', 'assigned_shop_name', 'production_cost', 'shop_payout', 'pricing', 'notes']))
    expect(row.ticket.stages[0].notes).toBeUndefined()
    expect(row.ticket.owner).toEqual({ role: 'manager', is_mine: false })
    expect(row.canonical.spec_summary).toEqual({ product_type: 'business_card', quantity: 100 })
    expect(row.ticket.next_action.label).toContain(CLIENT)
  })

  it('removes client identity and client/payment totals from printer fields', () => {
    const row = projectDashboardRow('printer', source())
    expect(text(row)).not.toContain(CLIENT)
    expect(text(row)).not.toContain('quillon@example.test')
    expect(text(row)).not.toContain(CLIENT_TOTAL)
    expect(text(row)).not.toContain(PRODUCTION_COST)
    expect(keys(row)).not.toEqual(expect.arrayContaining(['client_name', 'customer_email', 'client_total', 'production_cost', 'shop_payout', 'pricing', 'notes']))
    expect(row.ticket.next_action.label).toContain('[hidden]')
    expect(row.ticket.owner).toEqual({ role: 'manager', is_mine: false })

    const stringOwner = projectDashboardRow('printer', {
      ...source(),
      ticket: { ...source().ticket, owner: CLIENT },
    })
    expect(text(stringOwner)).not.toContain(CLIENT)
    expect(stringOwner.ticket.owner).toBe('[hidden]')
  })

  it('allowlists rows and handles missing or malformed collections', () => {
    expect(projectDashboardRows('buyer', null)).toEqual([])
    expect(projectDashboardRows('printer', [source(), null])).toHaveLength(2)
    expect(projectDashboardRow('buyer', { id: 1, body: 'private', recipient_id: 2 })).toEqual({ id: 1 })
    for (const thread of [{ title: 'not a collection' }, 'private message', 42, null]) {
      expect(projectDashboardRow('printer', { ...source(), thread }).thread).toEqual([])
    }
  })

  it('keeps printer activity to safe fields and redacts embedded identities', () => {
    const thread = [{
      id: 'stage-1',
      type: 'stage',
      at: '2026-12-25T10:00:00Z',
      title: `Production update for ${CLIENT} at ${SHOP}`,
      body: `Private message for ${CLIENT}`,
      actor: { name: CLIENT, role: 'client' },
      metadata: { client_total: CLIENT_TOTAL },
      stage: 'production',
    }]
    const row = projectDashboardRow('printer', { ...source(), thread })
    expect(row.thread).toHaveLength(1)
    expect(row.thread[0].title).toBe('Production update for [hidden] at [hidden]')
    expect(row.thread[0].stage).toBe('production')
    expect(row.thread[0].body).toBeUndefined()
    expect(row.thread[0].actor).toBeUndefined()
    expect(row.thread[0].metadata).toBeUndefined()
    expect(text(row.thread)).not.toContain(CLIENT)
    expect(text(row.thread)).not.toContain(SHOP)
    expect(text(row.thread)).not.toContain(CLIENT_TOTAL)

    const activity = activityItems(row, 'printer')
    expect(activity).toHaveLength(1)
    expect(activity[0]).toMatchObject({
      id: 'stage-1', type: 'stage', at: '2026-12-25T10:00:00Z',
      title: 'Production update for [hidden] at [hidden]', stage: 'production',
    })
    expect(activity[0].body).toBeUndefined()
    expect(activity[0].actor).toBeUndefined()
    expect(activity[0].metadata).toBeUndefined()

    const buyer = projectDashboardRow('buyer', { ...source(), thread })
    expect(buyer.thread).toBeUndefined()
    const admin = projectDashboardRow('admin', { ...source(), thread })
    expect(admin.thread[0].body).toBe(`Private message for ${CLIENT}`)
  })
})
