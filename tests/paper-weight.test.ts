import { describe, expect, it } from 'vitest'
import {
  STANDARD_GSM_CHOICES, choosePaperWeightPresets, defaultPaperWeightInputs,
  getPaperWeightRule, isCustomPaperWeight,
} from '../app/utils/paperWeight'

const gsmField = { key: 'requested_gsm', label: 'Requested GSM', type: 'number', required: false }
function product(key: string, extra: Record<string, any> = {}) {
  return { key, defaults: { quantity: 100 }, fields: [gsmField], ...extra }
}

describe('paper weight presets', () => {
  it('uses the requested business-card and flyer pills and defaults', () => {
    const cards = getPaperWeightRule(product('business_card'), gsmField)
    const flyers = getPaperWeightRule(product('flyer'), gsmField)
    expect(cards).toMatchObject({ presets: [250, 300, 350], defaultGsm: 300, defaultPaperCategory: 'artcard' })
    expect(flyers).toMatchObject({ presets: [130, 150, 170], defaultGsm: 150, defaultPaperCategory: 'matt' })
  })

  it('chooses at most three useful pills around the recommended weight', () => {
    expect(choosePaperWeightPresets(STANDARD_GSM_CHOICES, 300)).toEqual([250, 300, 350])
    expect(choosePaperWeightPresets(STANDARD_GSM_CHOICES, 150)).toEqual([130, 150, 170])
    expect(choosePaperWeightPresets(STANDARD_GSM_CHOICES, 300)).toHaveLength(3)
  })

  it('uses backend field options and product metadata instead of the local fallback', () => {
    const configured = product('business_card', {
      paper_weight_rule: { presets: [100, 200, 300, 400], defaultGsm: 200, defaultPaperCategory: 'gloss' },
    })
    expect(getPaperWeightRule(configured, gsmField)).toMatchObject({
      presets: [100, 200, 300], defaultGsm: 200, defaultPaperCategory: 'gloss',
    })

    const fromOptions = product('letterhead', { fields: [{ ...gsmField, options: STANDARD_GSM_CHOICES }] })
    expect(getPaperWeightRule(fromOptions, fromOptions.fields[0], 90)?.presets).toEqual([70, 80, 100])
  })

  it('recognises an exact custom GSM without treating a preset as custom', () => {
    expect(isCustomPaperWeight(300, [250, 300, 350])).toBe(false)
    expect(isCustomPaperWeight(275, [250, 300, 350])).toBe(true)
    expect(isCustomPaperWeight('', [250, 300, 350])).toBe(false)
    expect(isCustomPaperWeight(undefined, [250, 300, 350])).toBe(false)
  })
})

describe('paper weight defaults', () => {
  it('adds the complete default pair for a fresh product', () => {
    expect(defaultPaperWeightInputs(product('business_card'))).toEqual({
      requested_gsm: 300, requested_paper_category: 'artcard',
    })
    expect(defaultPaperWeightInputs(product('flyer'))).toEqual({
      requested_gsm: 150, requested_paper_category: 'matt',
    })
  })

  it('does not overwrite a saved custom weight or an explicit category', () => {
    expect(defaultPaperWeightInputs(product('business_card'), { requested_gsm: 275 })).toEqual({})
    expect(defaultPaperWeightInputs(product('business_card'), { requested_paper_category: 'gloss' })).toEqual({})
  })

  it('does not create a GSM-only default that would suppress category fallback', () => {
    const incomplete = product('other', {
      paper_weight_rule: { presets: [100, 200], defaultGsm: 200 },
    })
    expect(defaultPaperWeightInputs(incomplete)).toEqual({})
  })

  it('does not add paper inputs when the product has no GSM field', () => {
    expect(defaultPaperWeightInputs({ key: 'business_card', defaults: {} })).toEqual({})
  })

  it('respects explicit product defaults', () => {
    const configured = product('business_card', {
      defaults: { requested_gsm: 275, requested_paper_category: 'gloss' },
    })
    expect(defaultPaperWeightInputs(configured)).toEqual({})
    expect(getPaperWeightRule(configured, gsmField)).toMatchObject({ defaultGsm: 275, defaultPaperCategory: 'gloss' })
  })
})
