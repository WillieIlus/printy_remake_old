import { describe, expect, it } from 'vitest'
import { managerActionRequest, printerAdvanceRequest } from '../app/utils/jobActions'

describe('role-aware action requests', () => {
  it('keeps manager notes and shop selection on the next-action endpoint', () => {
    expect(managerActionRequest(42, { code: 'reassign_job' }, 'Choose another shop', 8)).toEqual({
      path: 'managed-jobs/42/actions/next/',
      body: { code: 'reassign_job', note: 'Choose another shop', shop_id: 8 },
    })
    expect(managerActionRequest(42, { code: 'manager_approve' }, '').body).toEqual({
      code: 'manager_approve', note: '',
    })
  })

  it('sends the expected printer stage and retry identity', () => {
    expect(printerAdvanceRequest(7, { stage_key: 'quality_check' }, 'retry-123')).toEqual({
      path: 'job-assignments/7/advance/',
      body: { expected_stage: 'quality_check', request_id: 'retry-123' },
    })
  })
})
