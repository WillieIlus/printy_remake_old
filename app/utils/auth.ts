/** Only a local absolute path is a safe post-login destination. */
export function safeNextPath(value: unknown, fallback = '') {
  const next = String(value || '').trim()
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\r\n\0]/.test(next)) return fallback
  try {
    const decoded = decodeURIComponent(next)
    if (decoded.startsWith('//') || decoded.includes('\\')) return fallback
    const url = new URL(next, 'http://printy.local')
    if (url.origin !== 'http://printy.local') return fallback
    if (url.pathname.startsWith('/auth/')) return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

/** Query shared by the sign-in/sign-up/verification transition pages. */
export function authTransitionQuery(query: Record<string, any>, email?: string) {
  const next = safeNextPath(query.next)
  return {
    ...(email || query.email ? { email: String(email || query.email || '') } : {}),
    ...(next ? { next } : {}),
    ...(query.role ? { role: String(query.role) } : {}),
    ...(query.verify_phone ? { verify_phone: '1' } : {}),
  }
}
