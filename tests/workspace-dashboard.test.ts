import { describe, expect, it } from 'vitest'
import { projectDashboardRow, projectDashboardRows } from '../app/utils/workspaceDashboard'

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
  })
})
