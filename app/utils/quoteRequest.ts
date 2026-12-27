/** A new request is unread until its first quote has been sent. */
export function isNewQuoteRequest(quote: any): boolean {
  const response = quote?.latest_response
  const hasResponse = quote?.has_response === true || !!response
  const responseIsPending = response?.status === 'pending' || response?.client_quote_status === 'pending'
  return quote?.unread === true && (!hasResponse || responseIsPending)
}

/** Show the latest activity age, falling back to the request creation time. */
export function quoteRequestTime(quote: any): string | null {
  return quote?.updated_at || quote?.created_at || null
}
