import { describe, expect, it } from 'vitest'
import { appRoute } from '../../app/utils/format'
import {
  legacyTicketKind,
  legacyTicketReference,
  legacyTicketSource,
  mergeTicketRows,
  TICKET_BLOCKED_ACTION_CODES,
  ticketActionAllowed,
  ticketListEntries,
  ticketMatchesFilter,
  ticketRouteFor,
  TICKET_LIST_SOURCES,
} from '../../app/utils/jobTicket'

const JT = 'JT-20261230-0007'
const QR = 'QR-20261230-0007'

describe('ticket action authority (UI guard; the backend re-checks)', () => {
  it('lets each role request only its own owned actions', () => {
    expect(ticketActionAllowed('buyer', 'confirm_delivery', true)).toBe(true)
    expect(ticketActionAllowed('manager', 'pass_qc', true)).toBe(true)
    expect(ticketActionAllowed('printer', 'accept_job', true)).toBe(true)
  })

  it('never offers an action the server does not say the viewer owns', () => {
    expect(ticketActionAllowed('manager', 'pass_qc', false)).toBe(false)
    expect(ticketActionAllowed('buyer', 'confirm_delivery', false)).toBe(false)
    expect(ticketActionAllowed('manager', 'none', true)).toBe(false)
  })

  it('keeps QC approval manager-only: a printer cannot self-approve', () => {
    expect(ticketActionAllowed('printer', 'pass_qc', true)).toBe(false)
    expect(ticketActionAllowed('buyer', 'pass_qc', true)).toBe(false)
  })

  it('never offers a dispatch or delivery-recording action from any ticket page', () => {
    for (const code of TICKET_BLOCKED_ACTION_CODES) {
      for (const role of ['buyer', 'manager', 'printer'] as const) {
        expect(ticketActionAllowed(role, code, true)).toBe(false)
      }
    }
    expect(TICKET_BLOCKED_ACTION_CODES).toContain('mark_dispatched')
  })
})

describe('ticket list filters and route helpers', () => {
  it('filters are view-only and "attention" excludes completed tickets', () => {
    const open = { needsAction: true, completed: false }
    const done = { needsAction: false, completed: true }
    expect(ticketMatchesFilter('all', done)).toBe(true)
    expect(ticketMatchesFilter('attention', open)).toBe(true)
    expect(ticketMatchesFilter('attention', done)).toBe(false)
    expect(ticketMatchesFilter('progress', open)).toBe(true)
    expect(ticketMatchesFilter('progress', done)).toBe(false)
    expect(ticketMatchesFilter('completed', done)).toBe(true)
  })

  it('builds canonical ticket paths from JT or legacy QR references only', () => {
    expect(ticketRouteFor('manager', { ticket_reference: JT })).toBe(`/manager/tickets/${JT}`)
    expect(ticketRouteFor('printer', { quote_request_reference: QR })).toBe(`/printer/tickets/${QR}`)
    expect(ticketRouteFor('buyer', { code: 'MJ-5' })).toBe('')
    expect(ticketRouteFor('buyer', { code: 'MJ-5', reference: 12 })).toBe('')
  })

  it('merges job and quote rows into one ticket per reference, preferring the job', () => {
    const job = { code: QR, ticket: { stages: [] } }
    const quote = { code: QR, quote: { is_new: true } }
    const other = { code: 'QR-20261230-0008' }
    const orphan = { code: 'MJ-9' }
    const merged = mergeTicketRows([job, orphan], [quote, other])
    expect(merged).toEqual([job, other])
    expect(merged[0]).toBe(job)
  })
})

describe('legacy per-record routes resolve to their ticket without breaking', () => {
  it('detects the retired detail routes and ignores everything else', () => {
    expect(legacyTicketKind('/buyer/jobs/5')).toBe('buyer-job')
    expect(legacyTicketKind('/buyer/quotes/7/')).toBe('buyer-quote')
    expect(legacyTicketKind('/manager/jobs/3')).toBe('manager-job')
    expect(legacyTicketKind('/printer/jobs/4')).toBe('printer-job')
    expect(legacyTicketKind('/buyer/tickets/QR-20261230-0007')).toBeNull()
    expect(legacyTicketKind('/printer/jobs/abc')).toBeNull()
  })

  it('reads the reference from the page endpoint and never invents one', () => {
    const job = legacyTicketSource('buyer-job', 5)
    expect(job.endpoint).toBe('dashboard/client/tracked-jobs/5/')
    expect(job.pick({ job: { code: QR } })).toEqual({ code: QR })
    expect(legacyTicketReference({ ticket_reference: JT, code: QR })).toBe(JT)
    expect(legacyTicketReference({ code: QR })).toBe(QR)
    expect(legacyTicketReference({ code: 'MJ-5' })).toBe('')
    expect(legacyTicketReference(null)).toBe('')
  })
})

describe('app deep links point to the canonical ticket', () => {
  it('maps role ticket links, JT or QR, and keeps legacy job links unchanged', () => {
    expect(appRoute(`/app/manager/tickets/${JT}`)).toBe(`/manager/tickets/${JT}`)
    expect(appRoute(`/app/printer/tickets/${QR}`)).toBe(`/printer/tickets/${QR}`)
    expect(appRoute('/app/printer/jobs/9')).toBe('/printer/jobs?assignment=9')
    expect(appRoute('/app/buyer/jobs/5')).toBe('/buyer/jobs/5')
  })
})

describe('ticket lists per role', () => {
  it('builds the manager list from jobs and quotes, one ticket per reference, opening manager pages', () => {
    const job = { ticket_reference: JT, code: QR, ticket: { stages: [] } }
    const sameTicketQuote = { code: QR }
    const quoteOnly = { code: 'QR-20261230-0009' }
    const entries = ticketListEntries('manager', [[job], [sameTicketQuote, quoteOnly]], 'all')
    expect(entries.map(e => e.to)).toEqual([`/manager/tickets/${JT}`, '/manager/tickets/QR-20261230-0009'])
  })

  it('builds the printer list from assignments and applies the attention filter', () => {
    const assignments = [
      { quote_request_reference: QR, ticket: { attention: { needs_you: true }, next_action: { code: 'accept_job' } } },
      { quote_request_reference: 'QR-20261230-0010', ticket: { attention: { needs_you: false } } },
    ]
    const attention = ticketListEntries('printer', [assignments], 'attention')
    expect(attention.map(e => e.to)).toEqual([`/printer/tickets/${QR}`])
    expect(ticketListEntries('printer', [assignments], 'all')).toHaveLength(2)
  })

  it('exposes the same sources the list components fetch for each role', () => {
    expect(TICKET_LIST_SOURCES.buyer).toEqual(['dashboard/client/jobs/', 'dashboard/client/quotes/'])
    expect(TICKET_LIST_SOURCES.printer).toEqual(['shop/assignments/'])
  })
})
