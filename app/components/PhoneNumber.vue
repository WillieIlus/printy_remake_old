<script setup lang="ts">
import { PHONE_PATTERN } from '~/utils/format'

// Your own number, confirmed with a code through the backend messaging
// provider. The local stub is explicitly identified as a fake, never as SMS.
const auth = useAuth()
const route = useRoute()
const { busy, run } = useAction()
const toast = useToast()
const verified = computed(() => !!auth.user.value?.is_phone_verified)
const hasPhone = computed(() => !!auth.user.value?.phone)
const editing = ref(false)
const phone = ref('')
const code = ref('')
const sent = ref(false)
const error = ref('')
const localFake = ref(false)
const localCode = ref('')
const codeLabel = computed(() => localFake.value ? 'Local test code' : `Code sent to ${phone.value}`)
const statusDetail = computed(() => {
  if (!hasPhone.value) return 'No phone number is saved. Add one and verify it before receiving payouts.'
  if (!verified.value) return 'A number is saved, but it has not been verified. Verify it to prove ownership.'
  return 'This number has been verified. Payout eligibility still depends on the job and Printy review.'
})

function edit() {
  phone.value = auth.user.value?.phone || ''
  code.value = ''
  sent.value = false
  error.value = ''
  localFake.value = false
  localCode.value = ''
  editing.value = true
}
function cancel() {
  editing.value = false
  sent.value = false
  code.value = ''
  error.value = ''
  localCode.value = ''
}
function validPhone() {
  return PHONE_PATTERN.test(phone.value.replace(/[\s()-]/g, ''))
}
async function sendCode() {
  error.value = ''
  if (!validPhone()) {
    error.value = 'Enter a valid M-Pesa phone number, for example 0712 345 678.'
    return
  }
  const answer = await run(() => api('profiles/me/phone/', { method: 'POST', body: { phone: phone.value } }))
  if (!answer) {
    error.value = 'The verification code was not queued. Your phone has not been verified.'
    return
  }
  sent.value = true
  code.value = ''
  localFake.value = Boolean(answer.local_fake)
  // Only a local fake may expose a test code. A real provider response must
  // never turn a misconfigured debug flag into a public OTP disclosure.
  localCode.value = localFake.value ? (answer.code_debug || answer.code || '') : ''
  if (localCode.value) code.value = localCode.value
  toast.show(answer.detail || 'Verification code requested.')
}
async function confirm() {
  error.value = ''
  if (!code.value.trim()) {
    error.value = 'Enter the verification code.'
    return
  }
  const answer = await run(() => api('profiles/me/phone/verify/', {
    method: 'POST', body: { phone: phone.value, code: code.value.trim() },
  }), 'Phone number confirmed.')
  if (!answer) {
    error.value = 'Phone was not verified. Check the code and try again.'
    return
  }
  editing.value = false
  sent.value = false
  localCode.value = ''
  localFake.value = false
  await auth.fetchMe()
}

// The sign-up -> sign-in transition carries this intent. Open the verifier
// automatically, but do not fight a user who explicitly cancels the form.
watch(
  () => [route.query.verify_phone, auth.loaded.value, auth.user.value?.phone, auth.user.value?.is_phone_verified] as const,
  ([verify, loaded]) => {
    if (!loaded) return
    if (verify === '1' && !editing.value && (!hasPhone.value || !verified.value)) edit()
  },
  { immediate: true },
)
</script>

<template>
  <div>
    <dt class="mini-label">Phone</dt>
    <dd class="text-ink">
      <div v-if="!editing">
        <p v-if="!hasPhone" class="text-sm text-danger">No phone number saved.</p>
        <p v-else class="text-sm">
          {{ auth.user.value?.phone }} · {{ verified ? 'verified' : 'not verified' }}
        </p>
        <p class="mt-1 text-xs text-muted">{{ statusDetail }}</p>
        <button type="button" class="btn btn-secondary mt-2 flex" @click="edit">
          {{ !hasPhone ? 'Add and verify a phone number' : verified ? 'Change number' : 'Verify this number' }}
        </button>
      </div>
      <form v-else-if="!sent" class="mt-1 space-y-2" @submit.prevent="sendCode">
        <label class="sr-only" for="phone-number">Phone number</label>
        <input id="phone-number" v-model="phone" class="field max-w-xs" type="tel" inputmode="tel" autocomplete="tel" placeholder="0712 345 678" required>
        <p class="text-xs text-muted">We save a new number only after the code is confirmed. Your current number stays unchanged meanwhile.</p>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-primary" :disabled="busy">Request code</button>
          <button type="button" class="btn btn-quiet" @click="cancel">Cancel</button>
        </div>
      </form>
      <form v-else class="mt-1 space-y-2" @submit.prevent="confirm">
        <p v-if="localFake" class="text-sm text-amber-700" role="status">
          Local fake: no SMS was sent.<span v-if="localCode"> Use test code <code class="font-bold">{{ localCode }}</code>.</span><span v-else> This local configuration did not return a test code; use your local test harness.</span>
        </p>
        <p v-else class="text-sm text-muted">Enter the code sent to your phone.</p>
        <label class="label" for="phone-code">{{ codeLabel }}</label>
        <input id="phone-code" v-model="code" class="field max-w-40 font-bold tracking-[.18em]" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-primary" :disabled="busy">Confirm</button>
          <button type="button" class="btn btn-quiet" :disabled="busy" @click="sendCode">Send again</button>
          <button type="button" class="btn btn-quiet" @click="sent = false">Other number</button>
        </div>
      </form>
    </dd>
  </div>
</template>
