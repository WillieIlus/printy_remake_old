// Buyer calculator flow: specs -> choose manager -> choose speed -> continue.
//
// Pure derivations over the two backend payloads the calculator already
// fetches (public preview speed options + recommended-manager tiers). Every
// price and ready label here comes from those payloads — nothing is priced
// or ranked in the browser, and the backend's manager order is preserved.

import { words } from '~/utils/format'

export type SpeedRow = {
  key: string
  /** Backend tier key ('standard' | 'faster' | 'fastest'). */
  label: string
  /** Buyer total for this tier: the selected manager's tier price when a
   *  manager is chosen, otherwise the platform preview total. */
  total: string | number | null
  currency: string
  readyLabel: string
  note: string
  /** False when the selected manager does not offer this tier. */
  available: boolean
  managerPriced: boolean
}

export function managerEntry(tiers: Record<string, any>, tierKey: string, managerId: string | null) {
  if (!managerId) return null
  return (tiers?.[tierKey]?.managers || []).find((m: any) => m.public_id === managerId) || null
}

/**
 * The Step-2 shortlist: managers from the first offered tier in backend
 * speed order (standard by default), so the list does not reshuffle when
 * the buyer later picks a speed. Backend ranking order is kept as-is.
 */
export function shownManagers(tiers: Record<string, any>, speedKeys: string[]) {
  const keys = speedKeys?.length ? speedKeys : ['standard', 'faster', 'fastest']
  for (const key of keys) {
    const managers = tiers?.[key]?.managers || []
    if (managers.length) return { tierKey: key as string | null, managers: managers.slice(0, 3) }
  }
  return { tierKey: null as string | null, managers: [] as any[] }
}

/** The backend flags its top-ranked manager per tier; fall back to first. */
export function recommendedManagerId(managers: any[]): string | null {
  return managers.find(m => m.recommended)?.public_id || managers[0]?.public_id || null
}

/** Tiers (in backend speed order) where this manager is listed with a price. */
export function offeredTierKeys(
  tiers: Record<string, any>,
  speedKeys: string[],
  managerId: string | null,
): string[] {
  if (!managerId) return []
  const keys = speedKeys?.length ? speedKeys : Object.keys(tiers || {})
  return keys.filter(key => Boolean(managerEntry(tiers, key, managerId)?.price))
}

/**
 * Step-3 rows. With a manager selected, each tier shows that manager's own
 * backend price/ready label for the tier, and tiers they are not listed in
 * are unavailable. With no manager selected yet, rows stay the platform
 * preview estimates (which the manager step then replaces).
 */
export function buildSpeedRows(
  speeds: any[],
  tiers: Record<string, any>,
  managerId: string | null,
  currencyFallback = 'KES',
): SpeedRow[] {
  return (speeds || []).map(o => {
    const entry = managerId ? managerEntry(tiers, o.key, managerId) : null
    const managerPriced = Boolean(entry?.price)
    const pct = Number(o.surcharge_percent)
    return {
      key: o.key,
      label: words(o.key),
      total: managerId ? (entry?.price?.total ?? null) : (o.total ?? null),
      currency: entry?.price?.currency || currencyFallback || 'KES',
      readyLabel: entry?.ready_label || tiers?.[o.key]?.managers?.[0]?.ready_label || '',
      note: pct ? `+${pct}% on standard` : 'Standard turnaround',
      available: managerId ? managerPriced : true,
      managerPriced,
    }
  })
}

/**
 * Keep the single selection truthful when tiers refresh (specs changed):
 * a manager no longer listed anywhere is cleared rather than silently
 * keeping a previous manager's price; a manager who no longer offers the
 * chosen speed falls back to their default offered speed (standard first).
 * With no tiers loaded yet the buyer's choice is left untouched.
 */
export function reconcileManagerSpeed(input: {
  tiers: Record<string, any>
  speedKeys: string[]
  managerId: string | null
  speed: string
}): { managerId: string | null; speed: string } {
  const { tiers, speedKeys, managerId, speed } = input
  if (!managerId) return { managerId, speed }
  if (!tiers || !Object.keys(tiers).length) return { managerId, speed }
  const offered = offeredTierKeys(tiers, speedKeys, managerId)
  if (!offered.length) return { managerId: null, speed }
  if (!offered.includes(speed)) {
    return { managerId, speed: offered.includes('standard') ? 'standard' : offered[0]! }
  }
  return { managerId, speed }
}
