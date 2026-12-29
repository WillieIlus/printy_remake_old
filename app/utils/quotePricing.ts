// The one live-summary calculation for the manager quote workspace.
//
// Every figure comes from printy_api — this module never invents a price, it
// only decides which backend figure fills each summary row, in one place:
// - `preview-pricing` (manager_breakdown) is the live calculation for the
//   current quantity / printer / markup / finishing specs.
// - the `prepare` response is the same calculation frozen at prepare time.
// - a non-standard speed option (pricing/speed-options, priced with the
//   manager's markup) carries the production and client prices for that
//   turnaround; the send endpoint re-validates them server-side.
//
// Rows reconcile with the backend split rules: the printer payout
// (shop_payout), manager payout and the residual Printy fee always add up
// to the client total. The breakdown lines sum to the production subtotal
// (printer_total), which can differ from the payout by the printer-side fee
// component (shop floor multiple) — that existing rule is preserved.

export type LiveQuoteSummary = {
  production: number | null
  earnings: number | null
  fee: number | null
  clientPays: number | null
  speedLabel: string | null
}

function num(value: any): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function firstNum(...values: any[]): number | null {
  for (const value of values) {
    const n = num(value)
    if (n !== null) return n
  }
  return null
}

export function buildLiveSummary(input: {
  preview?: any
  prepared?: any
  speedOption?: any
  speed?: string | null
}): LiveQuoteSummary {
  const preview = input?.preview || {}
  const prepared = input?.prepared || {}
  const speedOption = input?.speedOption || null
  const fasterSpeed = Boolean(speedOption) && input?.speed !== 'standard' && input?.speed != null

  return {
    // A faster turnaround is priced as a higher production cost by the
    // backend; the standard split stands otherwise.
    production: fasterSpeed
      ? firstNum(speedOption.price, preview.printer_payout, preview.printer_total)
      : firstNum(preview.printer_payout, preview.printer_total, prepared.printer_payout, prepared.printer_total),
    earnings: firstNum(preview.manager_payout, preview.broker_payout, prepared.manager_payout, prepared.markup_amount),
    fee: firstNum(preview.printy_fee, preview.platform_fee, prepared.printy_fee),
    clientPays: fasterSpeed
      ? firstNum(speedOption.client_price, preview.client_total, preview.manager_total_to_client, preview.broker_client_price)
      : firstNum(preview.client_total, preview.manager_total_to_client, preview.broker_client_price, prepared.manager_total_to_client, prepared.client_total),
    speedLabel: fasterSpeed ? String(speedOption.label || '') || null : null,
  }
}

/** Whole-KES backend amounts reconcile exactly; allow a shilling of rounding. */
export function summaryReconciles(summary: LiveQuoteSummary): boolean {
  if (summary.production === null || summary.earnings === null || summary.fee === null || summary.clientPays === null) return false
  return Math.abs(summary.production + summary.earnings + summary.fee - summary.clientPays) <= 1
}

/** Optional finishing the manager switched on but the backend did not price. */
export function missingAddons(
  lines: { component: string }[],
  requested: { lamination: boolean; roundCorners: boolean },
): string[] {
  const missing: string[] = []
  if (requested.lamination && !lines.some(line => line.component === 'lamination')) missing.push('lamination')
  if (requested.roundCorners && !lines.some(line => line.component === 'round_corners')) missing.push('round corners')
  return missing
}
