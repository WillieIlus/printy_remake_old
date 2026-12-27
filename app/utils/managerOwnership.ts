export type ManagerOwnershipNextStep = {
  key: string
  label: string
  description: string
}

export type ManagerOwnership = {
  state: string
  has_manager: boolean
  manager_name: string
  response_by: string | null
  response_by_enforced: boolean
  is_overdue: boolean
  first_response_seconds: number | null
  next_step: ManagerOwnershipNextStep
}

function fallbackNextStep(state: string, name: string): ManagerOwnershipNextStep {
  if (state === 'unmatched') {
    return {
      key: 'find_manager',
      label: 'No manager is available yet',
      description: 'No manager is assigned right now. Your request is saved; Printy support can help with the next step.',
    }
  }
  if (state === 'pending') {
    return name ? {
      key: 'prepare_quote',
      label: `Prepare the quote with ${name}`,
      description: 'The manager is assigned; no response deadline starts until the request is submitted.',
    } : {
      key: 'awaiting_assignment',
      label: 'Request received',
      description: 'Waiting for a manager to be assigned.',
    }
  }
  if (state === 'overdue') {
    return {
      key: 'overdue',
      label: name ? `${name} has not responded yet` : 'The manager response is overdue',
      description: 'The response deadline has passed. Printy operations can see the overdue request.',
    }
  }
  if (state === 'declined') {
    return {
      key: 'start_new_request',
      label: name ? `${name} declined this request` : 'This manager declined the request',
      description: 'Start a new request to choose another manager.',
    }
  }
  if (['accepted', 'quoted', 'responded'].includes(state)) {
    return {
      key: 'review_response',
      label: name ? `${name} responded` : 'The manager responded',
      description: 'Review the response and choose the next step.',
    }
  }
  if (state === 'closed') {
    return { key: 'closed', label: 'This request is closed', description: 'No further manager action is needed.' }
  }
  return {
    key: 'wait_for_response',
    label: name ? `${name} is reviewing your request` : 'Your request is waiting for a response',
    description: 'No response-by time is recorded for this request.',
  }
}

/**
 * Use the server's ownership projection when available. The fallback is only
 * for older API responses and deliberately never turns the Printy queue into a
 * person or invents a response-by timestamp.
 */
export function managerOwnershipForQuote(quote: any): ManagerOwnership {
  const assigned = quote?.assigned_manager
  const assignedPerson = Boolean(assigned && !assigned.is_printy_fallback)
  const raw = quote?.manager_ownership && typeof quote.manager_ownership === 'object'
    ? quote.manager_ownership
    : null
  const state = String(raw?.state || (quote?.status === 'draft'
    ? 'pending'
    : assignedPerson ? (quote?.status === 'rejected' ? 'declined' : 'awaiting_response') : 'unmatched'))
  const hasManager = Boolean(raw ? raw.has_manager : assignedPerson) && state !== 'unmatched'
  const managerName = hasManager
    ? String(raw?.manager_name || (assignedPerson ? assigned.display_name : '') || '')
    : ''
  const nextStep = raw?.next_step && typeof raw.next_step === 'object'
    ? {
        key: String(raw.next_step.key || 'next'),
        label: String(raw.next_step.label || ''),
        description: String(raw.next_step.description || ''),
      }
    : fallbackNextStep(state, managerName)
  const responseBy = hasManager && ['awaiting_response', 'overdue'].includes(state)
    ? String(raw?.response_by || quote?.manager_response_by || '') || null
    : null
  return {
    state,
    has_manager: hasManager,
    manager_name: managerName,
    response_by: responseBy,
    response_by_enforced: Boolean(responseBy),
    is_overdue: state === 'overdue',
    first_response_seconds: typeof raw?.first_response_seconds === 'number' ? raw.first_response_seconds : null,
    next_step: nextStep.label && nextStep.description ? nextStep : fallbackNextStep(state, managerName),
  }
}
