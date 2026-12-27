export type PaperWeightRule = {
  presets: number[]
  defaultGsm: number | null
  defaultPaperCategory: string | null
  minGsm: number
  maxGsm: number | null
}

/**
 * The standard digital-paper ladder is a fallback for products which do not
 * provide their own presets. Product rules below are product configuration,
 * not pricing rules: the backend still chooses the actual stock and price.
 */
export const STANDARD_GSM_CHOICES = [60, 70, 80, 100, 115, 130, 150, 170, 200, 220, 250, 300, 350, 400]

const PRODUCT_PAPER_WEIGHT_RULES: Record<string, {
  presets: number[]
  defaultGsm: number
  defaultPaperCategory: string
}> = {
  business_card: { presets: [250, 300, 350], defaultGsm: 300, defaultPaperCategory: 'artcard' },
  flyer: { presets: [130, 150, 170], defaultGsm: 150, defaultPaperCategory: 'matt' },
}

function hasOwn(value: any, key: string): boolean {
  return value != null && Object.prototype.hasOwnProperty.call(value, key)
}

function positiveInteger(value: any): number | null {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

function positiveFrom(...values: any[]): number | null {
  for (const value of values) {
    const parsed = positiveInteger(value)
    if (parsed !== null) return parsed
  }
  return null
}

function normalisePresets(values: any): number[] {
  if (!Array.isArray(values)) return []
  const result: number[] = []
  for (const value of values) {
    const option = value && typeof value === 'object' ? value.value : value
    const parsed = positiveInteger(option)
    if (parsed !== null && !result.includes(parsed)) result.push(parsed)
  }
  return result.sort((a, b) => a - b)
}

/**
 * Keep the control short without losing the recommended weight. The preferred
 * value wins; ties prefer the heavier stock, then the result is sorted for
 * scanning. Explicit product presets go through the same algorithm so a
 * backend-supplied longer list still produces at most three pills.
 */
export function choosePaperWeightPresets(values: any, preferred?: any, limit = 3): number[] {
  const choices = normalisePresets(values)
  if (!choices.length) return []
  const count = Math.max(1, Math.floor(limit))
  if (choices.length <= count) return choices
  const target = positiveInteger(preferred) ?? choices[Math.floor((choices.length - 1) / 2)] ?? choices[0]!
  return choices
    .map(value => ({ value, distance: Math.abs(value - target) }))
    .sort((a, b) => a.distance - b.distance || b.value - a.value)
    .slice(0, count)
    .map(row => row.value)
    .sort((a, b) => a - b)
}

function paperWeightField(product: any): any {
  return (product?.fields || []).find((field: any) => field.key === 'requested_gsm')
}

/**
 * Resolve display configuration from the backend when it supplies it, then
 * from the current product defaults, and finally from the local product rule.
 * `paper_weight_rule` accepts `{ presets, defaultGsm, defaultPaperCategory,
 * minGsm, maxGsm }` (snake_case keys are accepted too).
 */
export function getPaperWeightRule(product: any, field?: any, currentValue?: any): PaperWeightRule | null {
  if (!product || product.allow_custom_paper_request === false) return null
  const configured = product.paper_weight_rule || product.paper_weight || {}
  const defaults = product.defaults || {}
  const fallback = PRODUCT_PAPER_WEIGHT_RULES[String(product.key || '')]
  const fieldPresets = normalisePresets(field?.options)
  const configuredPresets = Array.isArray(configured) ? configured : configured.presets ?? configured.gsm_presets
  const rawPresets = normalisePresets(configuredPresets)
  const sourcePresets = rawPresets.length
    ? rawPresets
    : fieldPresets.length
      ? fieldPresets
      : fallback?.presets || STANDARD_GSM_CHOICES

  const defaultGsm = positiveFrom(
    defaults.requested_gsm,
    configured.defaultGsm ?? configured.default_gsm,
    fallback?.defaultGsm,
  )
  const configuredHasCategory = hasOwn(configured, 'defaultPaperCategory') || hasOwn(configured, 'default_paper_category')
  const productHasCategory = hasOwn(defaults, 'requested_paper_category')
  const rawCategory = configuredHasCategory
    ? configured.defaultPaperCategory ?? configured.default_paper_category
    : productHasCategory
      ? defaults.requested_paper_category
      : fallback?.defaultPaperCategory
  const defaultPaperCategory = rawCategory === null || rawCategory === undefined || rawCategory === ''
    ? null
    : String(rawCategory)

  // A configured default must also be selectable as a pill.
  const withDefault = defaultGsm !== null ? [...sourcePresets, defaultGsm] : sourcePresets
  const target = defaultGsm ?? positiveInteger(currentValue)
  const presets = choosePaperWeightPresets(withDefault, target, 3)
  if (!presets.length && !defaultGsm) return null

  const minGsm = positiveFrom(configured.minGsm ?? configured.min_gsm, field?.min) || 1
  const configuredMax = positiveFrom(configured.maxGsm ?? configured.max_gsm, field?.max)
  return {
    presets,
    defaultGsm,
    defaultPaperCategory,
    minGsm,
    maxGsm: configuredMax !== null && configuredMax >= minGsm ? configuredMax : null,
  }
}

/**
 * Apply a default only as a complete GSM + category pair. Supplying GSM alone
 * would suppress the backend's product paper fallback and silently change the
 * category used for matching. Saved drafts and explicit product defaults win.
 */
export function defaultPaperWeightInputs(product: any, saved: Record<string, any> = {}): Record<string, any> {
  const field = paperWeightField(product)
  if (!field) return {}
  const rule = getPaperWeightRule(product, field)
  if (!rule?.defaultGsm || !rule.defaultPaperCategory) return {}
  const defaults = product?.defaults || {}
  if (
    hasOwn(saved, 'requested_gsm') || hasOwn(saved, 'requested_paper_category')
    || hasOwn(defaults, 'requested_gsm') || hasOwn(defaults, 'requested_paper_category')
  ) return {}
  return { requested_gsm: rule.defaultGsm, requested_paper_category: rule.defaultPaperCategory }
}

export function isCustomPaperWeight(value: any, presets: number[] = []): boolean {
  if (value === '' || value === null || value === undefined) return false
  return !presets.includes(Number(value))
}
