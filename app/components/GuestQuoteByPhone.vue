<script setup lang="ts">
// A guest sends the calculator draft as a quote request with a phone number and an SMS code. No password, no account.
// This panel is a plain container, not a <form>: the calculator's own form wraps it, and a nested form would resubmit the calculator.
import { PHONE_PATTERN } from '~/utils/format'
import { storedReferralCode } from '~/utils/referral'

const props = defineProps<{ sessionKey: string; prepare: () => Promise<void> }>()
const emit = defineEmits<{ sent: [result: any] }>()
const route = useRoute()

const name = ref('')
const phone = ref('')
const email = ref('')
const code = ref('')
const step = ref<'details' | 'code' | 'paused'>('details')
const phoneMasked = ref('')
const notice = ref('')
const error = ref('')
const pausedMessage = ref('')
const sending = ref(false)

function cleanPhone() {
  return phone.value.replace(/[\s()-]/g, '')
}

function pausedBy(e: any) {
  if (!e?.data?.otp_paused) return false
  step.value = 'paused'
  pausedMessage.value = e.data.detail || 'Phone verification by SMS is paused. Create an account with your email to send this request.'
  return true
}

async function sendCode() {
  error.value = ''
  notice.value = ''
  if (!name.value.trim()) { error.value = 'Enter your name so the manager knows who to reply to.'; return }
  if (!PHONE_PATTERN.test(cleanPhone())) { error.value = 'Enter a valid Kenyan phone number, for example 0712 345 678.'; return }
  sending.value = true
  try {
    const result = await api<any>('auth/phone/signup-code/', { method: 'POST', body: { phone: cleanPhone() } })
    phoneMasked.value = result?.phone_masked || ''
    notice.value = result?.detail || 'We sent you a code by SMS.'
    step.value = 'code'
  } catch (e: any) {
    if (!pausedBy(e)) error.value = errorMessage(e)
  } finally {
    sending.value = false
  }
}

async function sendRequest() {
  error.value = ''
  if (!/^\d{4,8}$/.test(code.value.trim())) { error.value = 'Enter the code from the SMS.'; return }
  sending.value = true
  try {
    // Saves the latest calculator draft first, so the request is built from what the guest sees.
    await props.prepare()
    const referral = storedReferralCode()
    const result = await api<any>('quote-requests/guest-by-phone/', {
      method: 'POST',
      body: {
        session_key: props.sessionKey,
        phone: cleanPhone(),
        phone_code: code.value.trim(),
        name: name.value.trim(),
        ...(email.value.trim() ? { email: email.value.trim() } : {}),
        ...(referral ? { referral_code: referral } : {}),
      },
    })
    emit('sent', result)
  } catch (e: any) {
    if (!pausedBy(e)) error.value = errorMessage(e)
  } finally {
    sending.value = false
  }
}
</script>
<template>
  <section class="field-card mt-4" aria-labelledby="guest-request-title">
    <div class="field-head"><p class="field-label" id="guest-request-title">Send this request by phone</p><p class="field-hint">No account needed</p></div>
    <p class="micro mt-1">Your manager replies by SMS with a quotation. We text a code to check the number is yours.</p>
    <div v-if="step !== 'paused'" class="mt-3 space-y-3">
      <div>
        <label class="label" for="guest-name">Your name</label>
        <input id="guest-name" v-model="name" class="well-input" autocomplete="name" :disabled="step === 'code'">
      </div>
      <div>
        <label class="label" for="guest-phone">Phone number</label>
        <input id="guest-phone" v-model="phone" class="well-input" type="tel" inputmode="tel" autocomplete="tel" placeholder="07XX XXX XXX" :disabled="step === 'code'">
      </div>
      <div v-if="step === 'details'">
        <label class="label" for="guest-email">Email (optional)</label>
        <input id="guest-email" v-model="email" class="well-input" type="email" autocomplete="email">
      </div>
      <div v-if="step === 'code'">
        <label class="label" for="guest-code">SMS code</label>
        <input id="guest-code" v-model="code" class="well-input" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code">
        <p class="micro mt-1">Sent to {{ phoneMasked }}. <button type="button" class="underline" @click="step = 'details'">Change number</button></p>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <p v-else-if="notice" class="text-sm text-ink" role="status">{{ notice }}</p>
      <button v-if="step === 'details'" type="button" class="btn primary cta" :disabled="sending" @click="sendCode">{{ sending ? 'Sending…' : 'Send me a code' }}</button>
      <button v-else type="button" class="btn primary cta" :disabled="sending" @click="sendRequest">{{ sending ? 'Sending…' : 'Send my request' }}</button>
    </div>
    <div v-else class="mt-3 space-y-3">
      <p class="text-sm text-ink" role="status">{{ pausedMessage }}</p>
      <NuxtLink :to="{ path: '/auth/sign-up', query: { next: route.fullPath } }" class="btn btn-secondary w-full">Create an account with email</NuxtLink>
      <p class="text-center text-xs text-muted">Already registered? <NuxtLink :to="{ path: '/auth/sign-in', query: { next: route.fullPath } }" class="font-semibold text-action underline">Sign in</NuxtLink></p>
    </div>
  </section>
</template>
