export type ActionRequest = {
  path: string
  body: Record<string, unknown>
}

/** Build a manager next-action request from the server-provided action. */
export function managerActionRequest(id: number, next: any, note: string, shopId?: number | null): ActionRequest {
  const code = String(next?.code || next?.key || next?.action || 'none')
  const body: Record<string, unknown> = { code, note }
  if (['dispatch_job', 'reassign_job'].includes(code)) body.shop_id = shopId
  return { path: `managed-jobs/${id}/actions/next/`, body }
}

/** A printer advance is protected against a stage that moved since the card loaded. */
export function printerAdvanceRequest(id: number, action: any, requestId: string): ActionRequest {
  return {
    path: `job-assignments/${id}/advance/`,
    body: { expected_stage: action?.stage_key, request_id: requestId },
  }
}
