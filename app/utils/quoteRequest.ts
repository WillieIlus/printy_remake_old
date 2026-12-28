const NEW_QUOTE_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * A new request is one whose first quote has not been sent yet and is either
 * explicitly marked unread by the API or was created within the last 24 hours.
 */
export function isNewQuoteRequest(quote: any, now = Date.now()): boolean {
  const response = quote?.latest_response
  const hasResponse = quote?.has_response === true || !!response
  const responseIsPending = response?.status === 'pending' || response?.client_quote_status === 'pending'
  if (hasResponse && !responseIsPending) return false
  if (quote?.unread === true) return true
  const created = quote?.created_at ? Date.parse(quote.created_at) : NaN
  return Number.isFinite(created) && now - created >= 0 && now - created <= NEW_QUOTE_WINDOW_MS
}

/** Show the latest activity age, falling back to the request creation time. */
export function quoteRequestTime(quote: any): string | null {
  return quote?.updated_at || quote?.created_at || null
}
