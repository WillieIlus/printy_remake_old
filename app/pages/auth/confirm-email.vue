<script setup lang="ts">
import { authTransitionQuery } from '~/utils/auth'
import { ERROR_COPY } from '~/utils/errors'

const route = useRoute()
// Static builds render this page before the router holds the real query, so the key and email are read after mount.
const key = ref('')
const email = ref('')
const data = ref<any>(null)
const state = ref<'verifying' | 'verified' | 'error'>('verifying')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const resending = ref(false)
const signInQuery = computed(() => authTransitionQuery(route.query as Record<string, any>, data.value?.email || email.value || route.query.email))

async function verify() {
  if (!key.value) {
    state.value = 'error'
    error.value = 'This verification link is missing its confirmation key. Request a new verification email.'
    return
  }
  state.value = 'verifying'
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    data.value = await api('auth/email/verify/', { method: 'POST', body: { key: key.value } })
    state.value = 'verified'
  } catch (e) {
    state.value = 'error'
    error.value = errorMessage(e) || ERROR_COPY.verificationLink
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
    if (result?.error_code === 'EMAIL_SEND_FAILED') {
      error.value = ERROR_COPY.network
    } else {
      notice.value = result?.detail || 'If that account needs verification, a new link is on its way.'
    }
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    resending.value = false
  }
}

onMounted(async () => {
  await useRouter().isReady()
  key.value = String(route.query.key || '')
  email.value = String(route.query.email || '')
  await verify()
})
</script>

<template>
  <AuthCard title="Email verification">
    <div v-if="state === 'verifying'" class="text-sm text-ink" role="status">
      <p>Verifying your email…</p>
      <p class="mt-2 text-muted">You can keep this page open.</p>
    </div>
    <div v-else-if="state === 'verified'" class="space-y-4">
      <p class="text-sm text-ink" role="status">{{ data?.detail || 'Your email is verified. You can sign in.' }}</p>
      <NuxtLink :to="{ path: '/auth/sign-in', query: signInQuery }" class="btn btn-primary w-full">Sign in</NuxtLink>
    </div>
    <div v-else class="space-y-4">
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <p v-if="notice" class="text-sm text-success" role="status">{{ notice }}</p>
      <button type="button" class="btn btn-secondary w-full" :disabled="busy" @click="verify">{{ busy ? 'Trying again…' : 'Try again' }}</button>
      <form class="space-y-3 border-t border-line pt-4" @submit.prevent="resend">
        <div>
          <label class="label" for="verification-email">Email address</label>
          <input id="verification-email" v-model="email" type="email" class="field" autocomplete="email" required>
        </div>
        <button class="btn btn-primary w-full" :disabled="resending">{{ resending ? 'Sending…' : 'Resend verification email' }}</button>
      </form>
    </div>
  </AuthCard>
</template>
