import { normaliseReferralCode, rememberReferralCode } from '~/utils/referral'

// Runs on every navigation, so a `?ref=` link is remembered even on static hosting, where page setup can run before the router has the query.
export default defineNuxtRouteMiddleware((to) => {
  if (!import.meta.client) return
  rememberReferralCode(normaliseReferralCode(to.query.ref))
})
