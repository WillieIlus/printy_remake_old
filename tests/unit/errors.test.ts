import { describe, expect, it } from 'vitest'
import { ERROR_COPY, apiErrorMessage, readableErrorText } from '../../app/utils/errors'

describe('readable authentication and error copy', () => {
  it('normalizes credential, password, and expired-link failures', () => {
    expect(readableErrorText('No active account found with the given credentials')).toBe(ERROR_COPY.credentials)
    expect(readableErrorText('Ensure this field has at least 8 characters.')).toBe(ERROR_COPY.passwordLength)
    expect(readableErrorText('Invalid or expired password reset key')).toBe(ERROR_COPY.resetLink)
    expect(readableErrorText('This verification link is invalid or has expired.')).toBe(ERROR_COPY.verificationLink)
  })

  it('keeps registration delivery failure detail visible', () => {
    const detail = "Your account was created, but we couldn't send a verification email."
    expect(apiErrorMessage({ response: { status: 400, data: { detail } } })).toBe(detail)
  })

  it('normalizes a single password field error without losing the message', () => {
    expect(apiErrorMessage({ response: { status: 400, data: { field_errors: { password: ['This password is too short.'] } } } }))
      .toBe(ERROR_COPY.passwordLength)
  })

  it('explains every backend password policy rule in plain words', () => {
    expect(apiErrorMessage({ response: { status: 400, data: { field_errors: { password: ['This password is too common.'] } } } }))
      .toBe(ERROR_COPY.passwordCommon)
    expect(apiErrorMessage({ response: { status: 400, data: { field_errors: { password: ['This password is entirely numeric.'] } } } }))
      .toBe(ERROR_COPY.passwordNumeric)
    expect(apiErrorMessage({ response: { status: 400, data: { field_errors: { password: ['The password is too similar to the email.'] } } } }))
      .toBe(ERROR_COPY.passwordSimilar)
  })

  it('uses a useful fallback for network and authorization failures', () => {
    expect(apiErrorMessage({ response: { status: 500 } })).toBe(ERROR_COPY.network)
    expect(apiErrorMessage({ response: { status: 403 } })).toContain('don\'t have access')
  })
})
