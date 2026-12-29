// Normalize the backend's production-cost breakdown into Money-card lines.
//
// The numbers always come from printy_api — never derived here:
// - `shop-options` rows carry `preview_snapshot` (the pricing engine result:
//   `breakdown.paper` / `breakdown.printing` / `breakdown.finishings` and
//   `totals.paper_cost` / `print_cost` / `finishing_total`), `cost_lines` and
//   `production_breakdown.line_items` (the same lines, with paper+printing
//   merged into one stock-printing line).
// - Saved quotes may carry `quantity_pricing_snapshot` (billable sheets,
//   material / click / finishing / setup costs) instead.
//
// The page feeds whichever of those shapes it actually received, in order;
// the first shape that yields lines wins. Quantities stay editable in the UI
// (the manager adjusts numbers, not prices), so each line's unit price is
// normalized to the backend's effective rate (`total / quantity`) — an
// untouched line therefore always re-adds to the backend total.

export type ProductionBreakdownLine = {
  key: string
  component: string
  label: string
  detail?: string
  sideLabel?: string
  unitLabel: string
  quantity: number
  unitPrice: number
  total: number
  editable: boolean
  /** Set only on the combined paper+printing line: the backend's split rates. */
  paperUnitPrice?: number
  printingUnitPrice?: number
}

type Rec = Record<string, any>

const asRec = (value: any): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

function finite(value: any): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(String(value).replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(n) ? n : null
}

function firstNum(...values: any[]): number | null {
  for (const value of values) {
    const n = finite(value)
    if (n !== null) return n
  }
  return null
}

/** Backend rate for a line, normalized so quantity × unit price re-adds to the backend total. */
function effectiveUnit(total: number | null, quantity: number, backendUnit: number | null): number {
  if (total !== null && quantity > 0) return total / quantity
  return backendUnit ?? 0
}

function sideLabelFrom(...values: any[]): string | undefined {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue
    if (typeof value === 'number') {
      if (value >= 2) return 'Double sided'
      if (value === 1) return 'Single sided'
      continue
    }
    const text = String(value).trim().toLowerCase()
    if (/(both|double|duplex|2\s*sides)/.test(text) && !/(single|one side|1 side)/.test(text)) return 'Double sided'
    if (/(front|back|single|simplex|one side|1\s*side)/.test(text)) return 'Single sided'
  }
  return undefined
}

function isLamination(label: string, slugLike: string) {
  return /laminat/.test(`${label} ${slugLike}`.toLowerCase())
}

function isCutting(label: string, slugLike: string) {
  return /cut/.test(`${label} ${slugLike}`.toLowerCase())
}

function isCorner(label: string, slugLike: string) {
  return /corner/.test(`${label} ${slugLike}`.toLowerCase())
}

function unitLabelFor(unit: any, component: string): string {
  const text = String(unit || '').trim().toLowerCase()
  if (['sheet', 'sheets', 'per_sheet'].includes(text)) return 'sheets'
  if (['piece', 'pieces', 'per_piece', 'pcs'].includes(text)) return 'pcs'
  if (text === 'job' || text === 'flat_per_job') return 'job'
  if (['flat_per_group', 'groups'].includes(text)) return 'groups'
  if (['flat_per_line', 'lines'].includes(text)) return 'lines'
  if (['sqm', 'per_sqm', 'area'].includes(text)) return 'sqm'
  if (text) return text
  if (component === 'cutting') return 'cuts'
  if (['paper', 'printing', 'stock_printing', 'paper_printing', 'lamination'].includes(component)) return 'sheets'
  return 'pcs'
}

function line(partial: Omit<ProductionBreakdownLine, 'key'>, index: number): ProductionBreakdownLine {
  return { ...partial, key: `${partial.component}-${partial.label}-${index}` }
}

/**
 * Paper and printing are always charged over the same sheet count, so they
 * read as ONE row (the backend's own stock+printing figure for digital
 * prints). The split rates stay on the line so the card can still show what
 * the paper and the printing each cost per sheet. Quantities that somehow
 * differ are kept separate rather than silently merged.
 */
function combinePaperAndPrinting(lines: ProductionBreakdownLine[]): ProductionBreakdownLine[] {
  const paperIndex = lines.findIndex(item => item.component === 'paper')
  const printingIndex = lines.findIndex(item => item.component === 'printing')
  if (paperIndex === -1 || printingIndex === -1) {
    return lines.map(item => (item.component === 'stock_printing'
      ? {
        ...item,
        component: 'paper_printing',
        label: 'Paper + printing',
        detail: item.label.toLowerCase().includes('paper') && item.label.toLowerCase().includes('printing')
          ? item.detail
          : [item.label, item.detail].filter(Boolean).join(' · ') || undefined,
      }
      : item))
  }
  const paper = lines[paperIndex]!
  const printing = lines[printingIndex]!
  if (paper.quantity !== printing.quantity) return lines
  const merged: ProductionBreakdownLine = {
    ...paper,
    key: `paper_printing-${paper.key}`,
    component: 'paper_printing',
    label: 'Paper + printing',
    detail: [paper.detail, printing.detail].filter(Boolean).join(' · ') || undefined,
    sideLabel: printing.sideLabel || paper.sideLabel,
    quantity: paper.quantity,
    unitPrice: paper.unitPrice + printing.unitPrice,
    total: paper.total + printing.total,
    editable: true,
    paperUnitPrice: paper.unitPrice,
    printingUnitPrice: printing.unitPrice,
  }
  return lines
    .map((item, index) => (index === paperIndex ? merged : item))
    .filter((_, index) => index !== printingIndex)
}

function linesFromPreview(preview: any): ProductionBreakdownLine[] {
  const root = asRec(preview)
  const breakdown = asRec(root.breakdown)
  const totals = asRec(root.totals)
  const imposition = asRec(breakdown.imposition)
  const paper = asRec(breakdown.paper)
  const printing = asRec(breakdown.printing || breakdown.print)
  const perSheet = asRec(breakdown.per_sheet_pricing)
  const sheets = firstNum(root.billable_sheets, imposition.billable_sheets, root.good_sheets, imposition.good_sheets, root.parent_sheets_required) ?? 0
  const lines: ProductionBreakdownLine[] = []
  let index = 0

  const paperTotal = firstNum(totals.paper_cost, paper.total)
  const paperUnit = firstNum(paper.cost_per_sheet, paper.paper_price_per_sheet, paper.paper_price, perSheet.paper_price, printing.paper_price)
  if ((paperTotal !== null && paperTotal > 0) || (paperUnit !== null && paperUnit > 0 && sheets > 0)) {
    lines.push(line({
      component: 'paper',
      label: 'Paper',
      detail: String(paper.label || paper.name || paper.sheet_size || '') || undefined,
      unitLabel: 'sheets',
      quantity: sheets,
      unitPrice: effectiveUnit(paperTotal, sheets, paperUnit),
      total: paperTotal ?? sheets * (paperUnit ?? 0),
      editable: true,
    }, index++))
  }

  const printTotal = firstNum(totals.print_cost, printing.total)
  const printUnit = firstNum(printing.rate_per_sheet, printing.total_per_sheet, printing.print_total_per_sheet, perSheet.print_total_per_sheet)
  if ((printTotal !== null && printTotal > 0) || (printUnit !== null && printUnit > 0 && sheets > 0)) {
    const detail = [printing.machine_name, printing.color_mode].filter(Boolean).join(' · ') || undefined
    lines.push(line({
      component: 'printing',
      label: 'Printing',
      detail,
      sideLabel: sideLabelFrom(printing.sides),
      unitLabel: 'sheets',
      quantity: sheets,
      unitPrice: effectiveUnit(printTotal, sheets, printUnit),
      total: printTotal ?? sheets * (printUnit ?? 0),
      editable: true,
    }, index++))
  }

  const finishings = Array.isArray(breakdown.finishings) ? breakdown.finishings : []
  for (const raw of finishings) {
    const f = asRec(raw)
    const total = firstNum(f.total)
    const qty = firstNum(f.quantity, f.qty, f.units_count, f.units) ?? 0
    if (total === null || total <= 0) continue
    const name = String(f.label || f.name || '')
    const slug = String(f.slug || '')
    const component = isLamination(name, slug) ? 'lamination'
      : isCorner(name, slug) ? 'round_corners'
        : isCutting(name, slug) ? 'cutting' : 'finishing'
    const perSide = String(f.side_mode || '').toLowerCase() === 'per_selected_side'
    lines.push(line({
      component,
      label: name || (component === 'lamination' ? 'Lamination' : component === 'round_corners' ? 'Round corners' : component === 'cutting' ? 'Cutting' : 'Finishing'),
      sideLabel: component === 'lamination' || perSide ? sideLabelFrom(f.selected_side, f.side_count) : undefined,
      unitLabel: unitLabelFor(f.unit || f.billing_basis, component),
      quantity: qty,
      unitPrice: effectiveUnit(total, qty, firstNum(f.unit_price, f.rate)),
      total,
      editable: true,
    }, index++))
  }
  return combinePaperAndPrinting(lines)
}

const UNEDITABLE = new Set(['setup', 'waste', 'quantity_tier', 'misc'])

function linesFromCostLines(rawLines: any): ProductionBreakdownLine[] {
  if (!Array.isArray(rawLines)) return []
  const lines: ProductionBreakdownLine[] = []
  rawLines.forEach((raw, index) => {
    const item = asRec(raw)
    const rawComponent = String(item.component || '').toLowerCase()
    const label = String(item.label || item.name || rawComponent.replace(/_/g, ' ') || '')
    const qty = firstNum(item.quantity, item.qty) ?? 0
    const backendUnit = firstNum(item.unit_price_kes, item.unit_price, item.rate)
    let total = firstNum(item.total_kes, item.total)
    if (total === null && backendUnit !== null) total = qty * backendUnit
    if (total === null || total <= 0) return
    const component = isLamination(label, rawComponent) ? 'lamination'
      : isCorner(label, rawComponent) ? 'round_corners'
        : rawComponent === 'cutting' || isCutting(label, rawComponent) ? 'cutting'
          : rawComponent || 'finishing'
    const spec = String(item.spec || '')
    const sideLabel = ['lamination', 'printing', 'stock_printing'].includes(component)
      ? sideLabelFrom(item.selected_side, item.side_count, spec)
      : undefined
    const detail = ['stock_printing', 'paper', 'printing'].includes(component) && spec && spec !== sideLabel?.toLowerCase()
      ? spec
      : undefined
    lines.push(line({
      component,
      label: label || component,
      detail,
      sideLabel,
      unitLabel: unitLabelFor(item.unit, component),
      quantity: qty,
      unitPrice: effectiveUnit(total, qty, backendUnit),
      total,
      editable: !UNEDITABLE.has(rawComponent),
    }, index))
  })
  return combinePaperAndPrinting(lines)
}

function linesFromQuantityPricing(raw: any): ProductionBreakdownLine[] {
  const qp = asRec(raw)
  const sheets = firstNum(qp.billable_sheets) ?? 0
  const lines: ProductionBreakdownLine[] = []
  let index = 0
  const push = (component: string, label: string, quantity: number, total: number | null, unitLabel: string, editable = true) => {
    if (total === null || total <= 0) return
    lines.push(line({
      component, label, unitLabel, quantity,
      unitPrice: effectiveUnit(total, quantity, null),
      total, editable,
    }, index++))
  }
  push('paper', 'Paper', sheets, firstNum(qp.material_cost), 'sheets')
  push('printing', 'Printing', sheets, firstNum(qp.click_cost), 'sheets')
  push('finishing', 'Finishing', 1, firstNum(qp.finishing_cost), 'job')
  push('setup', 'Setup', 1, firstNum(qp.setup_cost), 'job', false)
  return combinePaperAndPrinting(lines)
}

function isPreviewShape(source: Rec): boolean {
  const breakdown = asRec(source.breakdown)
  const totals = asRec(source.totals)
  return Boolean(breakdown.paper || breakdown.printing || breakdown.print || Array.isArray(breakdown.finishings)
    || totals.paper_cost !== undefined || totals.print_cost !== undefined || totals.stock_printing_total !== undefined)
}

function linesFromSource(source: any, depth = 0): ProductionBreakdownLine[] {
  if (!source || depth > 4) return []
  if (Array.isArray(source)) return linesFromCostLines(source)
  const rec = asRec(source)

  // A priced shop option: the engine preview splits paper from printing;
  // its cost lines merge the two. Prefer the preview when it has amounts.
  const preview = rec.preview_snapshot || rec.preview
  if (preview) {
    const fromPreview = linesFromPreview(preview)
    if (fromPreview.length) return fromPreview
  }
  if (isPreviewShape(rec)) {
    const fromPreview = linesFromPreview(rec)
    if (fromPreview.length) return fromPreview
  }
  if (rec.production_breakdown) {
    const lines = linesFromSource(rec.production_breakdown, depth + 1)
    if (lines.length) return lines
  }
  const lineArrays = [rec.cost_lines, rec.line_items, Array.isArray(rec.breakdown) ? rec.breakdown : null]
  for (const candidate of lineArrays) {
    const lines = linesFromCostLines(candidate)
    if (lines.length) return lines
  }
  for (const key of ['quantity_pricing_snapshot', 'quantity_pricing']) {
    const lines = linesFromQuantityPricing(rec[key])
    if (lines.length) return lines
  }
  const selected = Array.isArray(rec.selected_shops) ? rec.selected_shops[0] : null
  if (selected) {
    const lines = linesFromSource(selected, depth + 1)
    if (lines.length) return lines
  }
  if (rec.breakdown && typeof rec.breakdown === 'object' && !Array.isArray(rec.breakdown)) {
    const lines = linesFromSource(rec.breakdown, depth + 1)
    if (lines.length) return lines
  }
  if (Array.isArray(rec.eligible_shops)) {
    for (const shop of rec.eligible_shops) {
      const lines = linesFromSource(shop, depth + 1)
      if (lines.length) return lines
    }
  }
  for (const key of ['pricing_snapshot', 'response_snapshot']) {
    if (rec[key]) {
      const lines = linesFromSource(rec[key], depth + 1)
      if (lines.length) return lines
    }
  }
  return []
}

/**
 * First backend breakdown found across the given sources, in order.
 * Pass live pricing first (selected shop option), then any saved snapshot.
 */
export function productionBreakdownLines(...sources: any[]): ProductionBreakdownLine[] {
  for (const source of sources) {
    const lines = linesFromSource(source)
    if (lines.length) return lines
  }
  return []
}

export function productionBreakdownTotal(lines: ProductionBreakdownLine[]): number {
  return Math.round(lines.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100) / 100
}
