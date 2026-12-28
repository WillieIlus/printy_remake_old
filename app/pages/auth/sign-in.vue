<script setup lang="ts">
import { authTransitionQuery, safeNextPath } from '~/utils/auth'
import { ERROR_COPY } from '~/utils/errors'
import { newestQuoteDraft, readQuoteDraft } from '~/utils/quoteDraft'

const route = useRoute()
const cookies = useCookieAccess()
const auth = useAuth()
const email = ref('')
// Static builds render before the router holds the query, so the prefill follows the route.
watch(() => route.query.email, (value) => { if (value && !email.value) email.value = String(value) }, { immediate: true })
const password = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const resending = ref(false)
const transitionQuery = computed(() => authTransitionQuery(route.query as Record<string, any>, email.value))
async function signIn() {
  busy.value = true
  error.value = ''
  try {
    await auth.login(email.value.trim(), password.value)
    // The password was accepted, so a missing session means the browser dropped the sign-in cookie
    // (usual when the site is embedded in another page).
    if (!auth.user.value) {
      await cookies.check()
      // The probe can pass while sign-in cookies are still dropped; a new tab is then the way in.
      if (cookies.state.value === 'ok') cookies.state.value = 'newtab'
      error.value = "You're signed in, but this browser blocked the session cookie. Open Printy in a new tab to continue."
      return
    }
    // An explicit destination always wins. In particular, a public quote token
    // must return to that token rather than to the calculator.
    const next = safeNextPath(route.query.next)
    if (next) return await navigateTo(next)
    // Sign-up asks for this intent so a newly captured number is verified as
    // part of onboarding. Legacy users can open Settings themselves; an
    // explicit next destination always remains the safer destination.
    if (route.query.verify_phone === '1' && auth.user.value && !auth.user.value.is_phone_verified) {
      return await navigateTo({ path: `${auth.home.value}/settings`, query: { verify_phone: '1' } })
    }
    const isBuyer = auth.roles.value.includes('buyer') || auth.user.value?.role === 'client'
    const localDraft = import.meta.client ? newestQuoteDraft(readQuoteDraft(sessionStorage), readQuoteDraft(localStorage)) : null
    if (isBuyer && localDraft) return await navigateTo('/quote')
    if (isBuyer) {
      // Another device has no browser draft. The account's server draft is the
      // recovery source; never put the guest session key in a URL.
      try {
        const saved = asList(await api('calculator/drafts/')).find((draft: any) => (draft.raw_status || draft.status) === 'draft')
        if (saved?.id) return await navigateTo(`/quote?draft=${saved.id}`)
      } catch { /* an empty/error draft list must not block signing in */ }
    }
    await navigateTo(auth.home.value)
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
async function resend() {
  if (!email.value.trim()) {
    error.value = 'Enter the email address for your account, then request a new verification link.'
    return
  }
  resending.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await api('auth/email/resend/', { method: 'POST', body: { email: email.value.trim() } })
    if (result?.error_code === 'EMAIL_SEND_FAILED') error.value = ERROR_COPY.network
    else notice.value = result?.detail || 'If that account needs verification, a new link is on its way.'
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    resending.value = false
  }
}
</script>
<template>
  <AuthCard title="Welcome back" intro="Sign in to your Printy account.">
    <p v-if="route.query.verify_phone === '1'" class="mb-4 text-sm text-muted" role="status">Sign in, then verify your phone in Settings.</p>
    <form class="space-y-4" @submit.prevent="signIn">
      <div><label class="label" for="email">Email address</label><input id="email" v-model="email" type="email" class="field" autocomplete="username" required></div>
      <div>
        <div class="flex justify-between"><label class="label" for="password">Password</label><NuxtLink to="/auth/forgot-password" class="text-xs text-action underline">Forgot password?</NuxtLink></div>
        <input id="password" v-model="password" type="password" class="field" autocomplete="current-password" required>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <p v-if="notice" class="text-sm text-success" role="status">{{ notice }}</p>
      <button class="btn btn-primary w-full" :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
      <button v-if="/verif|activat/i.test(error)" type="button" class="btn btn-secondary w-full" :disabled="resending" @click="resend">{{ resending ? 'Sending…' : 'Resend verification email' }}</button>
    </form>
    <p class="mt-5 text-center text-xs text-muted">New to Printy? <NuxtLink :to="{ path: '/auth/sign-up', query: transitionQuery }" class="font-semibold text-action underline">Create an account</NuxtLink></p>
  </AuthCard>
</template>
