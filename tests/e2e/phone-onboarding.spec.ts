import { expect, test } from '@playwright/test'

const account = {
  id: 1,
  name: 'Amina Otieno',
  email: 'amina@example.com',
  role: 'client',
  roles: ['client'],
  phone: '0712345678',
  is_phone_verified: false,
}

test('sign-up requires and captures a phone without marking it verified', async ({ page }) => {
  const requests: any[] = []
  await page.route('**/api/**', route => {
    const request = route.request()
    if (request.url().includes('/api/auth/register/')) {
      requests.push(request.postDataJSON())
      return route.fulfill({ json: {
        email: 'amina@example.com',
        verification_required: true,
        phone_next_action: 'Sign in, then verify your phone in Settings.',
        is_phone_verified: false,
      } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto('/auth/sign-up')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Your name').fill('Amina Otieno')
  await page.getByLabel('Email', { exact: true }).fill('amina@example.com')
  await page.getByLabel('Password', { exact: true }).fill('password123')

  // The native required constraint stops an account being created without a
  // number; no OTP is requested before registration.
  await page.getByRole('button', { name: 'Create account' }).click()
  expect(await page.getByLabel('M-Pesa phone number').evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true)
  expect(requests).toHaveLength(0)

  await page.getByLabel('M-Pesa phone number').fill('0712 345 678')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Sign in, then verify your phone in Settings.')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0].phone).toBe('0712 345 678')
  expect(requests[0].is_phone_verified).toBeUndefined()

  await page.getByRole('link', { name: 'Go to sign in' }).click()
  await expect(page).toHaveURL(/\/auth\/sign-in\?.*verify_phone=1/)
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Password', { exact: true }).fill('password123')
})

test('sign-in sends an unverified new account to Settings verification', async ({ page }) => {
  const requests: any[] = []
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/api/auth/login/')) {
      requests.push(request.postDataJSON())
      return route.fulfill({ json: {} })
    }
    if (path.endsWith('/api/auth/me/')) return route.fulfill({ json: account })
    return route.fulfill({ json: {} })
  })
  await page.goto('/auth/sign-in?email=amina%40example.com&verify_phone=1')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Password', { exact: true }).fill('password123')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/buyer\/settings\?.*verify_phone=1/)
  await expect(page.getByRole('button', { name: 'Request code' })).toBeVisible()
  expect(requests[0]).toEqual({ email: 'amina@example.com', password: 'password123' })
})
