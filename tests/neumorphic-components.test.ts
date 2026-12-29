// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import NeumorphicBadge from '../app/components/NeumorphicBadge.vue'
import NeumorphicButton from '../app/components/NeumorphicButton.vue'
import NeumorphicIconContainer from '../app/components/NeumorphicIconContainer.vue'
import NeumorphicListItem from '../app/components/NeumorphicListItem.vue'
import NeumorphicSurface from '../app/components/NeumorphicSurface.vue'
import NeumorphicInset from '../app/components/NeumorphicInset.vue'

const read = (relativePath: string) => readFileSync(`${process.cwd()}/${relativePath}`, 'utf8')

describe('shared neumorphic components', () => {
  it('renders raised, inset, dark and shell surfaces from the shared classes', () => {
    expect(mount(NeumorphicSurface, { slots: { default: 'Raised' } }).classes()).toContain('neu-surface--raised')
    expect(mount(NeumorphicSurface, { props: { variant: 'inset' } }).classes()).toContain('neu-surface--inset')
    expect(mount(NeumorphicSurface, { props: { variant: 'dark' } }).classes()).toContain('neu-surface--dark')
    expect(mount(NeumorphicSurface, { props: { as: 'section', variant: 'shell' } }).element.tagName).toBe('SECTION')
    expect(mount(NeumorphicSurface, { props: { variant: 'shell' } }).classes()).toContain('neu-surface--shell')
    expect(mount(NeumorphicInset, { props: { as: 'ul' } }).element.tagName).toBe('UL')
    expect(mount(NeumorphicInset).classes()).toContain('neu-surface--inset')
  })

  it('marks only the selected list item as selected', () => {
    const selected = mount(NeumorphicListItem, { props: { selected: true }, attrs: { 'aria-pressed': 'true' } })
    expect(selected.classes()).toContain('neu-list-item')
    expect(selected.classes()).toContain('is-selected')
    expect(selected.attributes('aria-pressed')).toBe('true')
    expect(selected.attributes('type')).toBe('button')

    const plain = mount(NeumorphicListItem)
    expect(plain.classes()).not.toContain('is-selected')
  })

  it('maps button variants onto the single shared button styles', () => {
    const primary = mount(NeumorphicButton, { props: { variant: 'primary', type: 'submit' }, slots: { default: 'Save' } })
    expect(primary.classes()).toEqual(expect.arrayContaining(['btn', 'btn-primary', 'neu-button']))
    expect(primary.attributes('type')).toBe('submit')
    expect(mount(NeumorphicButton).classes()).toContain('btn-secondary')
    expect(mount(NeumorphicButton, { props: { variant: 'quiet' } }).classes()).toContain('btn-quiet')
    expect(mount(NeumorphicButton, { props: { variant: 'danger' } }).classes()).toContain('btn-danger')
  })

  it('renders semantic icon containers and badges', () => {
    expect(mount(NeumorphicIconContainer, { props: { tone: 'orange' } }).classes()).toContain('neu-icon--orange')
    expect(mount(NeumorphicIconContainer, { props: { tone: 'charcoal' } }).classes()).toContain('neu-icon--charcoal')
    expect(mount(NeumorphicBadge, { props: { tone: 'purple' }, slots: { default: '3' } }).classes()).toContain('neu-badge--purple')
    expect(mount(NeumorphicBadge).classes()).toContain('neu-badge--neutral')
  })

  it('keeps Messages, My Jobs and job detail on the shared primitives', () => {
    const messages = read('app/components/MessagesPage.vue')
    expect(messages).toContain('NeumorphicListItem')
    expect(messages).toContain('NeumorphicBadge')
    expect(messages).toContain('chat-item')
    expect(messages).toContain('neu-surface--shell')

    const workspace = read('app/components/ManagerJobsWorkspace.vue')
    expect(workspace).toContain('NeumorphicListItem')
    expect(workspace).toContain('NeumorphicSurface')
    expect(workspace).toContain('NeumorphicInset')
    expect(workspace).toContain('jobs-workspace')

    const detail = read('app/pages/manager/jobs/[id].vue')
    expect(detail).toContain('NeumorphicSurface')
    expect(detail).toContain('NeumorphicInset')
    expect(detail).toContain('NeumorphicButton')
  })

  it('lays the manager summary out as two rows of three on desktop', () => {
    const css = read('app/assets/css/manager-dashboard.css')
    expect(css).toMatch(/\.manager-summary--3x2\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/)
    expect(css).toMatch(/\.manager-summary--3x2[^{]*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
    expect(css).toContain('.manager-summary--3x2 .manager-summary-card')
  })

  it('centralises the neumorphic tokens used by every surface', () => {
    const css = read('app/assets/css/main.css')
    for (const token of ['--neu-raised', '--neu-inset', '--neu-shadow-raised', '--neu-shadow-inset', '--neu-radius-card', '--neu-accent']) {
      expect(css).toContain(token)
    }
    expect(css).toContain('.neu-list-item.is-selected')
    expect(css).toContain('.jobs-workspace')
  })
})
