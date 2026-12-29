import { describe, expect, it } from 'vitest'
import { buildLiveSummary, missingAddons, summaryReconciles } from '~/utils/quotePricing'
import { productionBreakdownLines, productionBreakdownTotal } from '~/utils/productionBreakdown'

describe('buildLiveSummary', () => {
  it('takes the live preview figures when present', () => {
    const summary = buildLiveSummary({
      preview: { printer_payout: 611, printer_total: 570, manager_payout: 86, printy_fee: 57, client_total: 754, manager_total_to_client: 754 },
    })
    expect(summary).toEqual({ production: 611, earnings: 86, fee: 57, clientPays: 754, speedLabel: null })
    expect(summaryReconciles(summary)).toBe(true)
  })

  it('reads the broker fields the preview endpoint also sends', () => {
    const summary = buildLiveSummary({
      preview: { printer_payout: 1200, broker_payout: 300, platform_fee: 100, broker_client_price: 1600 },
    })
    expect(summary).toEqual({ production: 1200, earnings: 300, fee: 100, clientPays: 1600, speedLabel: null })
  })

  it('falls back to the prepared quote before the preview lands', () => {
    const summary = buildLiveSummary({
      prepared: { printer_payout: 611, markup_amount: 86, printy_fee: 57, manager_total_to_client: 754 },
    })
    expect(summary.clientPays).toBe(754)
    expect(summaryReconciles(summary)).toBe(true)
  })

  it('uses the faster speed option prices for that turnaround only', () => {
    const summary = buildLiveSummary({
      preview: { printer_total: 570, manager_payout: 86, printy_fee: 57, client_total: 754 },
      speedOption: { key: 'fast', label: 'Fast', price: 850, client_price: 1071 },
      speed: 'fast',
    })
    expect(summary.production).toBe(850)
    expect(summary.clientPays).toBe(1071)
    expect(summary.speedLabel).toBe('Fast')
    expect(summary.earnings).toBe(86)
    expect(summary.fee).toBe(57)
  })

  it('keeps the standard split for the standard speed', () => {
    const summary = buildLiveSummary({
      preview: { printer_payout: 611, manager_payout: 86, printy_fee: 57, client_total: 754 },
      speedOption: { key: 'standard', label: 'Standard', price: 611, client_price: 754 },
      speed: 'standard',
    })
    expect(summary.production).toBe(611)
    expect(summary.speedLabel).toBeNull()
  })

  it('never invents a figure', () => {
    const summary = buildLiveSummary({})
    expect(summary).toEqual({ production: null, earnings: null, fee: null, clientPays: null, speedLabel: null })
    expect(summaryReconciles(summary)).toBe(false)
  })
})

describe('unified pricing scenario (quantity 100, markup 100%, Matt lamination)', () => {
  // Mirrors the reported bug: with lamination on the breakdown gains a Matt
  // lamination line and Production/You earn/Printy fee/Client pays all move
  // together; with it off the lamination cost is removed everywhere.
  const basePreview = {
    printer_total: '670', printer_payout: '704', markup_amount: '134', manager_payout: '134',
    printy_fee: '86', client_total: '924', manager_total_to_client: '924',
  }
  const laminatedPreview = {
    printer_total: '1030', printer_payout: '1082', markup_amount: '206', manager_payout: '206',
    printy_fee: '132', client_total: '1420', manager_total_to_client: '1420',
  }
  // The engine preview shape (billing_basis / side fields included), quantity
  // 100: paper + printing KES 620 combined, cutting 50, Matt lamination 360.
  const laminatedBreakdown = {
    preview_snapshot: {
      quantity: 100,
      billable_sheets: 100,
      good_sheets: 100,
      totals: {
        subtotal: '1030.00',
        paper_cost: '320.00',
        print_cost: '300.00',
        finishing_total: '410.00',
        stock_printing_total_per_sheet: '6.20',
        stock_printing_total: '620.00',
        grand_total: '1030.00',
      },
      breakdown: {
        paper: { label: 'A4 300gsm Art Card', sheet_size: 'A4', cost_per_sheet: '3.20', total: '320.00' },
        printing: { machine_name: 'Main Press', color_mode: 'COLOR', sides: 'SIMPLEX', rate_per_sheet: '3.00', total: '300.00' },
        finishings: [
          {
            name: 'Cutting', slug: 'cutting', billing_basis: 'flat_per_job',
            side_mode: 'ignore_sides', selected_side: 'both', side_count: 1,
            quantity: '1', rate: '50.00', total: '50.00',
          },
          {
            name: 'Matt Lamination', slug: 'matt-lamination', billing_basis: 'per_sheet',
            side_mode: 'per_selected_side', selected_side: 'both', side_count: 2,
            quantity: '100', rate: '1.80', total: '360.00',
          },
        ],
      },
    },
  }
  const laminatedLines = productionBreakdownLines(laminatedBreakdown)

  it('every summary figure follows the lamination-inclusive state', () => {
    const noLam = buildLiveSummary({ preview: basePreview })
    const lam = buildLiveSummary({ preview: laminatedPreview })
    expect(noLam.clientPays).toBe(924)
    expect(lam.clientPays).toBe(1420)
    expect(lam.production).toBe(1082)
    expect(lam.earnings).toBe(206)
    expect(lam.fee).toBe(132)
    expect(lam.clientPays! - noLam.clientPays!).toBe(496)
    expect(summaryReconciles(lam)).toBe(true)
  })

  it('the breakdown sums to the production total, lamination included', () => {
    const lines = productionBreakdownLines(laminatedBreakdown)
    expect(lines.find(line => line.component === 'lamination')?.total).toBe(360)
    expect(productionBreakdownTotal(lines)).toBe(1030)
  })

  it('flags a requested finishing the backend returned no line for', () => {
    expect(missingAddons(laminatedLines, { lamination: true, roundCorners: true })).toEqual(['round corners'])
    expect(missingAddons(laminatedLines, { lamination: true, roundCorners: false })).toEqual([])
  })
})
