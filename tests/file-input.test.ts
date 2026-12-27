// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FileInput from '../app/components/FileInput.vue'

describe('file input action styling', () => {
  it('uses the black needs-you action style only when requested', () => {
    const required = mount(FileInput, { props: { needsYou: true } })
    expect(required.classes()).toContain('btn-needs-you')
    expect(required.classes()).not.toContain('btn-secondary')

    const ordinary = mount(FileInput)
    expect(ordinary.classes()).toContain('btn-secondary')
    expect(ordinary.classes()).not.toContain('btn-needs-you')
  })
})
