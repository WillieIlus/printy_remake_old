<script setup lang="ts">
import { authTransitionQuery } from '~/utils/auth'
import { PHONE_PATTERN } from '~/utils/format'
import { newestQuoteDraft, quoteRegistrationFields, readQuoteDraft, writeQuoteDraft } from '~/utils/quoteDraft'
import { normaliseReferralCode, storedReferralCode } from '~/utils/referral'

const route = useRoute()
// Invite links preselect the account type and carry the email already typed. Static builds render before the router holds the query, so these follow the route.
const form = reactive({ name: '', email: '', phone: '', password: '' })
const kind = ref<'client' | 'partner' | 'production'>('client')
watch(() => route.query.email, (value) => { if (value && !form.email) form.email = String(value) }, { immediate: true })
watch(() => route.query.role, (role) => {
  const preset = ({ manager: 'partner', printer: 'production' } as const)[String(role) as 'manager' | 'printer']
  if (preset) kind.value = preset
}, { immediate: true })
const done = ref<any>(null)
const error = ref('')
const { busy, run } = useAction()
const localDraft = import.meta.client ? newestQuoteDraft(readQuoteDraft(sessionStorage), readQuoteDraft(localStorage)) : null
async function create() {
  error.value = ''
  // Capture the number now, but never describe it as verified until the
  // authenticated OTP flow in Settings has succeeded.
  if (!PHONE_PATTERN.test(form.phone.replace(/[\s()-]/g, ''))) {
    error.value = 'Enter a valid M-Pesa phone number, for example 0712 345 678.'
    return
  }
  // The friend who shared the link is credited at sign-up; the backend ignores unknown or self codes.
  const referralCode = normaliseReferralCode(route.query.ref) || storedReferralCode()
  done.value = await run(() => api(`auth/register/${kind.value}/`, {
    method: 'POST',
    body: { ...form, ...quoteRegistrationFields(localDraft), ...(referralCode ? { referral_code: referralCode } : {}) },
  }))
  // Registration claims the guest draft before the user verifies their email.
  // Remember its id so the calculator can update that row instead of making a
  // second draft on the next visit.
  if (done.value?.claimed_guest_draft_id && localDraft) {
    const claimed = { ...localDraft, draftId: Number(done.value.claimed_guest_draft_id), updatedAt: new Date().toISOString() }
    writeQuoteDraft(sessionStorage, claimed)
    writeQuoteDraft(localStorage, claimed)
  }
}
const transitionQuery = computed(() => ({
  ...authTransitionQuery(route.query as Record<string, any>, form.email),
  verify_phone: '1',
}))
const registrationMessage = computed(() => {
  if (!done.value) return ''
  if (!done.value.verification_required) return 'Your account is ready.'
  if (done.value.activation_email_sent === false) {
    return "Your account was created, but we couldn't send a verification email. You can request another link from the sign-in page if you have an email address."
  }
  return `We sent a verification link to ${done.value.email}. Open it to activate your account.`
})
</script>
<template>
  <AuthCard title="Create your account">
    <div v-if="done" class="space-y-4" role="status">
      <p class="text-sm leading-6 text-ink">{{ registrationMessage }}</p>
      <p class="text-sm leading-6 text-ink">{{ done.phone_next_action || 'Sign in, then verify your phone in Settings.' }}</p>
      <p v-if="kind === 'production'" class="text-sm text-muted">After signing in, open “Set up my print shop” in Settings.</p>
      <NuxtLink :to="{ path: '/auth/sign-in', query: transitionQuery }" class="btn btn-primary w-full">Go to sign in</NuxtLink>
    </div>
    <form v-else class="space-y-4" @submit.prevent="create">
      <div>
        <label class="label" for="kind">I want to</label>
        <select id="kind" v-model="kind" class="field"><option value="client">Order printing</option><option value="partner">Manage print jobs for clients</option><option value="production">Print jobs in my shop</option></select>
      </div>
      <div><label class="label" for="name">Your name</label><input id="name" v-model="form.name" class="field" autocomplete="name" required></div>
      <div><label class="label" for="email">Email</label><input id="email" v-model="form.email" type="email" class="field" autocomplete="email" required></div>
      <div>
        <label class="label" for="phone">M-Pesa phone number</label>
        <input id="phone" v-model="form.phone" class="field" type="tel" inputmode="tel" autocomplete="tel" placeholder="07XX XXX XXX" required>
        <p class="mt-1 text-xs text-muted">We save this number as unverified. After signing in, verify it in Settings.</p>
      </div>
      <div>
        <label class="label" for="password">Password</label>
        <input id="password" v-model="form.password" type="password" class="field" minlength="8" autocomplete="new-password" aria-describedby="password-hint" required>
        <p id="password-hint" class="mt-1 text-xs text-muted">At least 8 characters. Don't use only numbers, a common password, or your email address or name.</p>
      </div>
      <p class="text-center text-xs text-muted">By creating an account you agree to the <NuxtLink to="/terms" target="_blank" class="underline">Terms</NuxtLink> and <NuxtLink to="/privacy" target="_blank" class="underline">Privacy notice</NuxtLink>.</p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <button class="btn btn-primary w-full" :disabled="busy">{{ busy ? 'Creating…' : 'Create account' }}</button>
      <p class="text-center text-xs text-muted">Already registered? <NuxtLink :to="{ path: '/auth/sign-in', query: transitionQuery }" class="font-semibold text-action underline">Sign in</NuxtLink></p>
    </form>
  </AuthCard>
</template>
