// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import JobTicketDispatchPanel from '../../app/components/JobTicketDispatchPanel.vue'
import JobTicketProductionPanel from '../../app/components/JobTicketProductionPanel.vue'
import JobTicketQualityControl from '../../app/components/JobTicketQualityControl.vue'

const ticket = {
  stages: [
    { key: 'quote', label: 'Quote', state: 'done' },
    { key: 'payment', label: 'Payment', state: 'done' },
    { key: 'artwork', label: 'Artwork', state: 'done' },
    { key: 'production', label: 'Production', state: 'current' },
    { key: 'delivery', label: 'Delivery', state: 'upcoming' },
  ],
  overlays: {
    finishing: { key: 'finishing', label: 'Finishing', state: 'current' },
    qc: { key: 'qc', label: 'Quality check', state: 'upcoming' },
  },
}

describe('manager QC gate', () => {
  it('offers approval only when the server says the manager owns the action', () => {
    const yes = mount(JobTicketQualityControl, { props: { qc: { state: 'waiting_for_manager' }, canApprove: true } })
    expect(yes.find('[data-testid="approve-qc"]').exists()).toBe(true)
    const no = mount(JobTicketQualityControl, { props: { qc: { state: 'waiting_for_manager' }, canApprove: false } })
    expect(no.find('[data-testid="approve-qc"]').exists()).toBe(false)
  })

  it('emits approve from the button', async () => {
    const wrapper = mount(JobTicketQualityControl, { props: { qc: { state: 'waiting_for_manager' }, canApprove: true } })
    await wrapper.get('[data-testid="approve-qc"]').trigger('click')
    expect(wrapper.emitted('approve')).toHaveLength(1)
  })
})

describe('dispatch panel', () => {
  it('ties dispatch to QC approval and never offers a dispatch or delivery button', () => {
    const passed = mount(JobTicketDispatchPanel, { props: { role: 'printer', qcPassed: true } })
    expect(passed.text()).toContain('Dispatch is authorised')
    expect(passed.text()).toContain('Dispatch does not mark the order delivered')
    expect(passed.find('button').exists()).toBe(false)
    const waiting = mount(JobTicketDispatchPanel, { props: { role: 'manager', qcPassed: false } })
    expect(waiting.text()).toContain('Dispatch opens after the manager approves the quality check')
    expect(waiting.find('button').exists()).toBe(false)
  })
})

describe('production panel', () => {
  it('shows Production with its Finishing and QC overlays, and no action for a blocked code', () => {
    const wrapper = mount(JobTicketProductionPanel, {
      props: { ticket, role: 'printer', actionCode: 'mark_dispatched', actionMine: true },
    })
    const text = wrapper.text()
    expect(text).toContain('Production')
    expect(text).toContain('Finishing')
    expect(text).toContain('Quality check')
    expect(wrapper.find('[data-testid="production-action"]').exists()).toBe(false)
  })

  it('offers the printer action only when it is the printer\'s own current action', () => {
    const mine = mount(JobTicketProductionPanel, {
      props: { ticket, role: 'printer', actionCode: 'start_printing', actionMine: true, actionLabel: 'Start printing' },
    })
    expect(mine.find('[data-testid="production-action"]').exists()).toBe(true)
    const notMine = mount(JobTicketProductionPanel, {
      props: { ticket, role: 'printer', actionCode: 'start_printing', actionMine: false },
    })
    expect(notMine.find('[data-testid="production-action"]').exists()).toBe(false)
  })
})
