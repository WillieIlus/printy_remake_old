import { describe, expect, it } from 'vitest'
import { appRoute, handoverCode, initials, jobStage, localUrl, makeHandoverCode, mentions, matchProduct, money, normalisePhone, originOf, PHONE_PATTERN, printerStage, productName, quoteStatus, relativeTime, tone, words } from '../app/utils/format'

describe('money', () => {
  it('keeps cents only when there are any', () => {
    expect(money(1862)).toBe('KES 1,862')
    expect(money('3258.5')).toBe('KES 3,258.50')
  })
  it('shows a dash for a missing amount, not zero', () => {
    expect(money(null)).toBe('—')
    expect(money('')).toBe('—')
    expect(money(0)).toBe('KES 0')
  })
})

describe('quoteStatus', () => {
  it('shows a declined offer even when the request still says responded', () => {
    expect(quoteStatus({ status: 'quoted', status_label: 'Responded', latest_response: { status: 'rejected' } })).toEqual({ status: 'rejected', label: 'Declined' })
  })
  it('shows a withdrawn request as withdrawn when the list still says pending', () => {
    expect(quoteStatus({ status: 'pending', status_label: 'Pending', raw_status: 'cancelled' })).toEqual({ status: 'cancelled', label: 'Withdrawn' })
    expect(quoteStatus({ status: 'pending', status_label: 'Pending', raw_status: 'rejected' }).label).toBe('Declined')
  })
  it('otherwise keeps the server status', () => {
    expect(quoteStatus({ status: 'quoted', status_label: 'Responded', latest_response: { status: 'sent' } })).toEqual({ status: 'quoted', label: 'Responded' })
    expect(tone('rejected')).toBe('status-red')
  })
})

describe('matchProduct', () => {
  const products = [{ key: 'business_card' }, { key: 'flyer' }, { key: 'large_format', available: false }]
  it('matches a listed product to its calculator product', () => {
    expect(matchProduct(products, 'Business Cards Business Cards - Standard')?.key).toBe('business_card')
    expect(matchProduct(products, 'flyer')?.key).toBe('flyer')
  })
  it('finds nothing for an unknown, unavailable or missing product', () => {
    expect(matchProduct(products, 'Mugs')).toBeUndefined()
    expect(matchProduct(products, 'Large Format Banners')).toBeUndefined()
    expect(matchProduct(products, undefined)).toBeUndefined()
  })
})

describe('links and input', () => {
  it('maps backend deep links onto app routes', () => {
    expect(appRoute('/app/buyer/orders/7?type=request')).toBe('/buyer/quotes/7')
    expect(appRoute('/app/buyer/orders/7')).toBe('/buyer/jobs/7')
    expect(appRoute('/app/manager/quotes/3/')).toBe('/manager/quotes/3')
  })
  it('serves backend files through this origin', () => {
    expect(localUrl('http://127.0.0.1:8000/api/job-files/1/download/')).toBe('/api/job-files/1/download/')
  })
  it('points backend files at the API on static hosting', () => {
    const api = originOf('https://api.printy.ke/api/')
    expect(api).toBe('https://api.printy.ke')
    expect(localUrl('http://internal:8000/api/job-files/1/download/', api)).toBe('https://api.printy.ke/api/job-files/1/download/')
    expect(localUrl('/media/photos/a.jpg', api)).toBe('https://api.printy.ke/media/photos/a.jpg')
    expect(localUrl('https://cdn.example.com/a.jpg', api)).toBe('https://cdn.example.com/a.jpg')
    expect(originOf('')).toBe('')
  })
  it('accepts Kenyan numbers', () => {
    expect(normalisePhone('0712 345 678')).toBe('254712345678')
    expect(PHONE_PATTERN.test('+254712345678')).toBe(true)
    expect(PHONE_PATTERN.test('12345')).toBe(false)
  })
  it('never shows a sentence as a product name', () => {
    expect(productName('business_card')).toBe('Business card')
    expect(productName('Send this to the client')).toBe('')
    expect(words('awaiting_payment')).toBe('Awaiting payment')
  })
})

describe('handover code', () => {
  it('reads a code however it is typed', () => {
    expect(handoverCode(' k7m-2qp ')).toBe('K7M2QP')
    expect(handoverCode(undefined)).toBe('')
  })
  it('makes six characters that cannot be misread', () => {
    for (let i = 0; i < 50; i++) expect(handoverCode(makeHandoverCode())).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
  })
})

describe('mentions', () => {
  it('finds a first name as a whole word only', () => {
    expect(mentions('Hi @Amina, ready?', 'Amina Otieno')).toBe(true)
    expect(mentions('mail@aminata.com', 'Amina Otieno')).toBe(false)
    expect(mentions('@Aminata', 'Amina')).toBe(false)
    expect(mentions('@', '')).toBe(false)
  })
  it('has initials for a face without a photo', () => expect(initials('Faith  Wanjiru')).toBe('FW'))
})

describe('stage badges', () => {
  const stages = [{ key: 'production', label: 'Production', state: 'done' }, { key: 'delivery', label: 'Delivery', state: 'current' }]
  it('tells dispatched and completed apart', () => {
    expect(jobStage({ ticket: { stages } }).label).toBe('Delivery')
    expect(jobStage({ ticket: { stages }, handover_code: 'K7M2QP' }).label).toBe('On its way')
    expect(jobStage({ ticket: { stages: stages.map(s => ({ ...s, state: 'done' })) }, handover_code: 'K7M2QP' }).label).toBe('Completed')
  })
  it('folds legacy finishing/qc stages into the Production badge', () => {
    const legacy = [
      { key: 'production', label: 'Production', state: 'done' },
      { key: 'finishing', label: 'Finishing', state: 'current' },
      { key: 'qc', label: 'Quality check', state: 'upcoming' },
    ]
    expect(jobStage({ ticket: { stages: legacy } })).toEqual({ status: 'production', label: 'Production' })
    expect(jobStage({ current_stage_key: 'qc', current_stage: 'Quality check' })).toEqual({ status: 'production', label: 'Production' })
  })
  it('takes dispatch from the job, because the assignment stays ready', () => {
    expect(printerStage({ status: 'ready', managed_job_status: 'delivered' }).label).toBe('Dispatched')
    expect(printerStage({ status: 'ready', production_stage_label: 'Ready' }).label).toBe('Ready')
  })
  it('shows the quality check while the manager decides, not while the printer can still act', () => {
    const job = (action: string) => ({ status: 'finishing', production_stage_label: 'Finishing', printer_action: { stage_key: 'quality_check', action } })
    expect(printerStage(job('none'))).toEqual({ status: 'qc', label: 'Quality check' })
    expect(printerStage(job('completed')).label).toBe('Finishing')
    expect(tone('qc')).toBe('status-amber')
  })
})

describe('relativeTime', () => {
  const now = new Date('2026-12-25T00:01:30Z')
  it('shows the requested seconds age with parentheses', () => {
    expect(relativeTime('2026-12-25T00:01:00Z', now)).toBe('(30 seconds ago)')
    expect(relativeTime('2026-12-25T00:00:30Z', now)).toBe('(1 minute ago)')
  })
  it('handles recent, future and invalid values without inventing a date', () => {
    expect(relativeTime('2026-12-25T00:01:28Z', now)).toBe('(just now)')
    expect(relativeTime('2026-12-25T00:02:00Z', now)).toBe('(in 30 seconds)')
    expect(relativeTime('not-a-date', now)).toBe('')
    expect(relativeTime(null, now)).toBe('')
  })
})
