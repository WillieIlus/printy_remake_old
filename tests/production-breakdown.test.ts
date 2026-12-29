import { describe, expect, it } from 'vitest'
import {
  productionBreakdownLines,
  productionBreakdownTotal,
} from '../app/utils/productionBreakdown'

// Shapes mirror printy_api's pricing engine (`preview_snapshot`) and its
// manager projections (`cost_lines`, `production_breakdown`) — see
// services/pricing/engine.py and services/pricing/breakdown_projection.py.
const preview = {
  quantity: 100,
  billable_sheets: 10,
  good_sheets: 9,
  totals: {
    subtotal: '1050.00',
    paper_cost: '200.00',
    print_cost: '350.00',
    finishing_total: '500.00',
    stock_printing_total_per_sheet: '55.00',
    stock_printing_total: '550.00',
    grand_total: '1050.00',
  },
  breakdown: {
    paper: {
      label: 'SRA3 300gsm Art Card',
      sheet_size: 'SRA3',
      cost_per_sheet: '20.00',
      total: '200.00',
    },
    printing: {
      machine_name: 'Main Press',
      color_mode: 'COLOR',
      sides: 'SIMPLEX',
      rate_per_sheet: '35.00',
      total: '350.00',
    },
    finishings: [
      {
        name: 'Matt Lamination', slug: 'matt-lamination', billing_basis: 'per_sheet',
        side_mode: 'per_selected_side', selected_side: 'both', side_count: 2,
        quantity: '9', rate: '25.00', total: '450.00',
      },
      {
        name: 'Cutting', slug: 'cutting', billing_basis: 'flat_per_job',
        side_mode: 'ignore_sides', selected_side: 'both', side_count: 1,
        quantity: '1', rate: '50.00', total: '50.00',
      },
    ],
  },
}

const costLines = [
  {
    component: 'stock_printing', label: 'SRA3 300gsm Art Card', spec: 'single side, 10 sheets',
    quantity: 10, unit: 'sheet', unit_price_kes: '55.00', total_kes: '550.00',
    qty: 10, rate: '55.00', total: '550.00',
  },
  {
    component: 'finishing', label: 'Matt Lamination', spec: 'both',
    quantity: 9, unit: 'sheet', unit_price_kes: '25.00', total_kes: '450.00',
    qty: 9, rate: '25.00', total: '450.00',
  },
  {
    component: 'cutting', label: 'Cutting', spec: '',
    quantity: 1, unit: 'job', unit_price_kes: '50.00', total_kes: '50.00',
    qty: 1, rate: '50.00', total: '50.00',
  },
]

describe('production breakdown from the pricing engine preview', () => {
  it('combines paper and printing into one row over the same sheet count', () => {
    const lines = productionBreakdownLines({ preview_snapshot: preview })
    expect(lines.map(l => l.component)).toEqual(['paper_printing', 'lamination', 'cutting'])

    const combined = lines[0]!
    expect(combined.label).toBe('Paper + printing')
    expect(combined.detail).toContain('SRA3 300gsm')
    expect(combined.detail).toContain('Main Press')
    expect(combined.quantity).toBe(10)
    expect(combined.unitPrice).toBe(55)
    expect(combined.total).toBe(550)
    // The backend split rates ride along for display.
    expect(combined.paperUnitPrice).toBe(20)
    expect(combined.printingUnitPrice).toBe(35)
    expect(combined.sideLabel).toBe('Single sided')
  })

  it('keeps paper and printing separate if the backend ever charges different sheet counts', () => {
    const lines = productionBreakdownLines({
      cost_lines: [
        { component: 'paper', label: 'Paper', quantity: 9, unit: 'sheet', unit_price_kes: '20.00', total_kes: '180.00' },
        { component: 'printing', label: 'Printing', quantity: 10, unit: 'sheet', unit_price_kes: '35.00', total_kes: '350.00' },
      ],
    })
    expect(lines.map(l => l.component)).toEqual(['paper', 'printing'])
  })

  it('reads lamination as double sided with its effective per-sheet price, and separates cutting', () => {
    const lines = productionBreakdownLines({ preview_snapshot: preview })
    const lamination = lines.find(l => l.component === 'lamination')!
    expect(lamination.sideLabel).toBe('Double sided')
    expect(lamination.quantity).toBe(9)
    // 450 over 9 sheets: both sides at the single-side rate of 25.
    expect(lamination.unitPrice).toBe(50)
    expect(lamination.total).toBe(450)

    const cutting = lines.find(l => l.component === 'cutting')!
    expect(cutting.quantity).toBe(1)
    expect(cutting.unitPrice).toBe(50)
    expect(cutting.sideLabel).toBeUndefined()
  })

  it('marks front-only lamination as single sided', () => {
    const single = {
      ...preview,
      breakdown: {
        ...preview.breakdown,
        finishings: [{
          name: 'Gloss Lamination', slug: 'gloss-lamination', billing_basis: 'per_sheet',
          side_mode: 'per_selected_side', selected_side: 'front', side_count: 1,
          quantity: '9', rate: '25.00', total: '225.00',
        }],
      },
    }
    const lines = productionBreakdownLines(single)
    expect(lines.find(l => l.component === 'lamination')?.sideLabel).toBe('Single sided')
  })

  it('sums exactly to the backend production total', () => {
    expect(productionBreakdownTotal(productionBreakdownLines({ preview_snapshot: preview }))).toBe(1050)
  })
})

describe('production breakdown from manager cost lines', () => {
  it('keeps the merged stock + printing line and classifies lamination by label', () => {
    const lines = productionBreakdownLines({ cost_lines: costLines })
    expect(lines.map(l => l.component)).toEqual(['paper_printing', 'lamination', 'cutting'])
    expect(lines[0]!.label).toBe('Paper + printing')
    expect(lines[0]!.quantity).toBe(10)
    expect(lines[0]!.unitPrice).toBe(55)
    expect(lines[0]!.detail).toContain('SRA3 300gsm')

    const lamination = lines[1]!
    expect(lamination.sideLabel).toBe('Double sided')
    expect(lamination.unitPrice).toBe(50)
    expect(productionBreakdownTotal(lines)).toBe(1050)
  })

  it('reads production_breakdown line items', () => {
    const lines = productionBreakdownLines({
      production_breakdown: { line_items: costLines, production_cost: '1050.00', breakdown_total_kes: '1050.00' },
    })
    expect(lines).toHaveLength(3)
    expect(productionBreakdownTotal(lines)).toBe(1050)
  })

  it('prefers the preview split when a shop option carries both shapes', () => {
    const lines = productionBreakdownLines({ preview_snapshot: preview, cost_lines: costLines })
    expect(lines.map(l => l.component)).toEqual(['paper_printing', 'lamination', 'cutting'])
    expect(lines[0]!.paperUnitPrice).toBe(20)
  })

  it('classifies round corners from the finishing label', () => {
    const lines = productionBreakdownLines({
      cost_lines: [
        { component: 'finishing', label: 'Round Cornering Piece', spec: '', quantity: 100, unit: 'piece', unit_price_kes: '1.00', total_kes: '100.00' },
      ],
    })
    expect(lines[0]).toMatchObject({ component: 'round_corners', quantity: 100, unitPrice: 1, unitLabel: 'pcs', total: 100 })
  })
})

describe('production breakdown fallbacks', () => {
  it('reads a saved quantity_pricing_snapshot', () => {
    const lines = productionBreakdownLines({
      quantity_pricing_snapshot: {
        billable_sheets: 10, material_cost: '200.00', click_cost: '350.00',
        finishing_cost: '500.00', setup_cost: '25.00', production_cost: '1075.00',
      },
    })
    expect(lines.map(l => l.component)).toEqual(['paper_printing', 'finishing', 'setup'])
    expect(lines[0]).toMatchObject({ quantity: 10, unitPrice: 55, total: 550, paperUnitPrice: 20, printingUnitPrice: 35 })
    expect(productionBreakdownTotal(lines)).toBe(1075)
  })

  it('reads a pricing_snapshot selected shop preview', () => {
    const lines = productionBreakdownLines({
      pricing_snapshot: { selected_shops: [{ id: 3, preview }] },
    })
    expect(lines.map(l => l.component)).toContain('paper_printing')
  })

  it('returns no lines (never KES 0 rows) when the backend sent no breakdown', () => {
    expect(productionBreakdownLines(null, undefined, {}, { preview_snapshot: { totals: {}, breakdown: {} } })).toEqual([])
    expect(productionBreakdownLines({ cost_lines: [{ component: 'finishing', label: 'Cutting', quantity: 1, unit_price_kes: '0.00', total_kes: '0.00' }] })).toEqual([])
  })

  it('tries later sources when the first has no breakdown', () => {
    const lines = productionBreakdownLines({ preview_snapshot: null }, { cost_lines: costLines })
    expect(lines).toHaveLength(3)
  })
})
