export const ERROR_COPY = {
  credentials: "We couldn't sign you in. Check your email and password, or create an account.",
  passwordLength: 'Use at least 8 characters for your password.',
  passwordCommon: 'That password is too common. Choose something less guessable.',
  passwordNumeric: "Your password can't be only numbers.",
  passwordSimilar: 'Your password is too similar to your name or email. Choose a different password.',
  network: "We couldn't reach Printy. Check your connection and try again.",
  sessionCookie: "You're signed in, but this browser blocked the session cookie. Open Printy in a new tab to continue.",
  sessionExpired: 'Your session has expired. Sign in again to continue.',
  verificationLink: 'This verification link is invalid or has expired. Request a new link to continue.',
  resetLink: 'This password reset link is invalid or has expired. Request a new link to continue.',
  genericAction: "We couldn't complete that action. Try again, or contact Printy support if the problem continues.",
  artworkConfirmation: 'The buyer must confirm the artwork before dispatch. Ask the buyer to review it in Printy.',
  artworkChanges: 'The buyer requested artwork changes. Review the requested changes before dispatching.',
  deliveryAlready: 'This job is already marked as delivered. Refresh the page to see the handover code.',
  noShop: 'A production shop has not been assigned. Ask your print manager to assign one before dispatch.',
  paymentConfirmation: 'The client payment is not confirmed yet. Wait for payment confirmation before dispatching.',
  dispute: 'A dispute is open on this job. Wait for Printy to resolve it before continuing.',
  noArtwork: 'There is no uploaded artwork to review. Upload the latest file, then try again.',
} as const

/** Normalize the few DRF/Django messages that are shown verbatim today. */
export function readableErrorText(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const lower = text.toLowerCase()
  if (lower.includes('no active account found with the given credentials')) return ERROR_COPY.credentials
  if (
    lower.includes('ensure this field has at least 8 characters')
    || lower.includes('this password is too short')
    || lower.includes('must contain at least 8 characters')
    || lower.includes('at least 8 characters')
  ) return ERROR_COPY.passwordLength
  if (lower.includes('too common')) return ERROR_COPY.passwordCommon
  if (lower.includes('entirely numeric')) return ERROR_COPY.passwordNumeric
  if (lower.includes('too similar')) return ERROR_COPY.passwordSimilar
  if (lower.includes('printy could not be reached') || lower.includes('network error') || lower.includes('failed to fetch') || lower.includes('fetch failed')) return ERROR_COPY.network
  if (lower.includes('your password was accepted') || lower.includes('browser did not keep you signed in')) return ERROR_COPY.sessionCookie
  if (
    lower.includes('authentication credentials were not provided')
    || lower.includes('not authenticated')
    || lower.includes('invalid token')
  ) return ERROR_COPY.sessionExpired
  if (lower.includes('this verification link is invalid') || lower.includes('this verification link has expired')) return ERROR_COPY.verificationLink
  if (lower.includes('invalid or expired password reset key') || lower.includes('invalid password reset key')) return ERROR_COPY.resetLink
  if (lower.includes('your account exists but needs email verification')) return 'Verify your email before signing in. Open the link in your verification email, or request a new one.'
  if (lower.includes('provide an email or a verified phone number')) return 'Enter your email address or verified phone number to sign in.'
  if (lower.includes('client artwork confirmation is required before dispatch')) return ERROR_COPY.artworkConfirmation
  if (lower.includes('client requested artwork changes before dispatch')) return ERROR_COPY.artworkChanges
  if (lower.includes('this job has already been dispatched')) return ERROR_COPY.deliveryAlready
  if (lower.includes('cannot mark delivery from')) return ERROR_COPY.deliveryAlready
  if (lower.includes('no shop assigned for dispatch')) return ERROR_COPY.noShop
  if (lower.includes('client payment must be confirmed before dispatch')) return ERROR_COPY.paymentConfirmation
  if (lower.includes('a dispute is open on this job')) return ERROR_COPY.dispute
  if (lower.includes('there is no uploaded artwork to review')) return ERROR_COPY.noArtwork
  return text
}

function fieldName(key: string) {
  const name = key.replace(/_/g, ' ').trim()
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : ''
}

function valuesText(value: unknown) {
  return [value].flat().filter((entry) => typeof entry === 'string' && entry.trim()).join(' ')
}

function dataErrorMessage(data: any): string {
  if (typeof data === 'string') return readableErrorText(data)
  if (!data || typeof data !== 'object') return ''
  for (const key of ['detail', 'message', 'error', 'reason']) {
    if (typeof data[key] === 'string' && data[key].trim()) return readableErrorText(data[key])
  }
  const fields = data.field_errors && typeof data.field_errors === 'object' ? data.field_errors : null
  if (fields) {
    const entries = Object.entries(fields).filter(([, value]) => valuesText(value))
    const onlyEntry = entries.length === 1 ? entries[0] : null
    if (onlyEntry?.[0] === 'password') return readableErrorText(valuesText(onlyEntry[1]))
    if (entries.length) return entries.map(([key, value]) => `${fieldName(key)}: ${readableErrorText(valuesText(value))}`).join(' · ')
  }
  const parts = Object.entries(data).filter(([, value]) => Array.isArray(value) || typeof value === 'string')
  const onlyPart = parts.length === 1 ? parts[0] : null
  if (onlyPart?.[0] === 'password') return readableErrorText(valuesText(onlyPart[1]))
  if (parts.length) {
    return parts.map(([key, value]) => {
      const message = readableErrorText(valuesText(value))
      return key === 'non_field_errors' ? message : `${fieldName(key)}: ${message}`
    }).join(' · ')
  }
  return ''
}

/** Turn any API failure into a readable explanation and a next step. */
export function apiErrorMessage(error: any): string {
  const status = Number(error?.response?.status ?? error?.status ?? 0) || 0
  const fromData = dataErrorMessage(error?.data ?? error?.response?.data)
  if (fromData) return fromData
  if (status === 429) return 'Too many attempts. Wait a moment and try again.'
  if (status === 401) return ERROR_COPY.sessionExpired
  if (status === 403) return "You don't have access to this action. Contact Printy support if you expected to do it."
  if (!status || status >= 500) return ERROR_COPY.network
  return ERROR_COPY.genericAction
}
