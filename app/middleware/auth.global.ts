import type { UiRole } from '~/composables/useAuth'

const PRIVATE: UiRole[] = ['buyer', 'manager', 'printer', 'admin']

// The backend enforces every permission. This only keeps people on a screen that belongs to them.
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  const section = to.path.split('/')[1] as UiRole
  const auth = useAuth()
  if (!auth.loaded.value) {
    useState<string>('activeRole', () => '').value = localStorage.getItem('printy-active-role') || ''
    await auth.fetchMe()
  }
  if (!PRIVATE.includes(section)) return
  if (!auth.user.value) return navigateTo({ path: '/auth/sign-in', query: { next: to.fullPath } })
  // A new printer signs up as a client and becomes "production" once their shop exists.
  // Shop setup and shop settings stay reachable for applicants (any signed-in
  // user): the pages handle the no-shop state themselves and the backend
  // enforces every permission. Hiding them here was the onboarding wall.
  if (section === 'printer' && (to.path.startsWith('/printer/shop') || to.path.startsWith('/printer/settings'))) return
  if (!auth.roles.value.includes(section)) return navigateTo(auth.home.value)
  if (auth.role.value !== section) auth.switchRole(section)
})
