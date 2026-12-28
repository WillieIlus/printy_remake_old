/** Where the referral code from a shared Printy link is kept on this device. */
export const REFERRAL_STORAGE_KEY = 'printy-referral'

const CODE_PATTERN = /^[A-Z0-9]{4,16}$/

/** A referral code from a link, upper-cased, or '' when the value is not one. */
export function normaliseReferralCode(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  const code = String(raw ?? '').trim().toUpperCase()
  return CODE_PATTERN.test(code) ? code : ''
}

/** Remembers the latest referral code so a later sign-up or quote still credits the friend who shared the link. */
export function rememberReferralCode(code: string, storage: Pick<Storage, 'setItem'> | null | undefined = globalThis.localStorage) {
  if (!code) return
  try { storage?.setItem(REFERRAL_STORAGE_KEY, code) } catch { /* storage disabled: the link still works in this tab */ }
}

/** The code remembered on this device, or '' when there is none. */
export function storedReferralCode(storage: Pick<Storage, 'getItem'> | null | undefined = globalThis.localStorage): string {
  try { return normaliseReferralCode(storage?.getItem(REFERRAL_STORAGE_KEY)) } catch { return '' }
}
