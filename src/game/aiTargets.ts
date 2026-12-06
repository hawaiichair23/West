import { getPlayers, type PeerId } from './playerState'
import type { EntityId } from './sharedState'
import { inSafeZone } from '../world/safeZones'

export interface AiTarget {
  peerId: PeerId
  x: number
  y: number
  vx: number
  vy: number
  mounted: boolean
  safe: boolean
}

export function aiTargets(interiorKey: string | undefined): AiTarget[] {
  const out: AiTarget[] = []
  for (const [peerId, p] of getPlayers()) {
    if (interiorKey === undefined) {
      if (!p.playerInWorld || p.interior) continue
      out.push({ peerId, x: p.playerX, y: p.playerY, vx: p.vx, vy: p.vy, mounted: p.mounted !== null, safe: inSafeZone(p.playerX, p.playerY) })
    } else if (p.interior?.key === interiorKey) {
      out.push({ peerId, x: p.interior.x, y: p.interior.y, vx: p.vx, vy: p.vy, mounted: false, safe: false })
    }
  }
  return out
}

export function nearestTarget(targets: readonly AiTarget[], x: number, y: number, accept: (t: AiTarget) => boolean = () => true): AiTarget | null {
  let best: AiTarget | null = null
  let bestSq = Infinity
  for (const t of targets) {
    if (!accept(t)) continue
    const d = (t.x - x) * (t.x - x) + (t.y - y) * (t.y - y)
    if (d < bestSq) {
      best = t
      bestSq = d
    }
  }
  return best
}

export type AiFocus = Omit<AiTarget, 'peerId'>

export function homeFocus(x: number, y: number): AiFocus {
  return { x, y, vx: 0, vy: 0, mounted: false, safe: true }
}

export function mountedHonseIds(): Set<EntityId> {
  const ids = new Set<EntityId>()
  for (const p of getPlayers().values()) if (p.mounted !== null) ids.add(p.mounted)
  return ids
}
