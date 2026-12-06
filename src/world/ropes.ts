import { state } from '../game/state'
import { sharedState, type EntityId } from '../game/sharedState'
import { getPlayer, type PeerId, type PlayerState } from '../game/playerState'
import { getHonseNeckAnchor } from './honse'
import { getCoyoteNeckAnchor } from './coyote'
import { getBanditNeckAnchor } from './bandit'

export const ROPE_LEASH_LENGTH = 140
export const ROPE_LEASH_SOFT_START = 0.9
export const ROPE_UNTIE_END_SKIP = 3
const ROPE_CLICK_TOLERANCE = 12

export type RopeEnd =
  | { kind: 'player'; peerId: PeerId }
  | { kind: 'post'; x: number; y: number }
  | { kind: 'honse'; id: EntityId }
  | { kind: 'coyote'; id: EntityId }
  | { kind: 'bandit'; id: EntityId }
  | { kind: 'crate'; id: EntityId; offX: number; offY: number }

export interface RopeLaunch {
  tx: number
  ty: number
  transition: boolean
  playerWasEndA: boolean
}

export interface RopeState {
  id: EntityId
  space: string | null
  owner: PeerId
  endA: RopeEnd
  endB: RopeEnd | null
  launch: RopeLaunch | null
  untied: boolean
  points: { x: number; y: number }[]
}

export function playerPos(p: PlayerState): { x: number; y: number } {
  return p.interior ? { x: p.interior.x, y: p.interior.y } : { x: p.playerX, y: p.playerY }
}

export function ropeEndPos(end: RopeEnd): { x: number; y: number } | null {
  switch (end.kind) {
    case 'player': {
      const p = getPlayer(end.peerId)
      return p ? playerPos(p) : null
    }
    case 'post':
      return { x: end.x, y: end.y }
    case 'crate': {
      const c = state.placedCrates.get(end.id)
      return c ? { x: c.x + end.offX, y: c.y + end.offY } : null
    }
    case 'coyote': {
      const cy = state.coyotes.get(end.id)
      return cy ? getCoyoteNeckAnchor(cy) : null
    }
    case 'bandit': {
      const ba = state.bandits.get(end.id)
      return ba ? getBanditNeckAnchor(ba) : null
    }
    case 'honse': {
      const h = state.honses.get(end.id)
      return h ? getHonseNeckAnchor(h) : null
    }
  }
}

export function ropesIn(space: string | null): RopeState[] {
  const out: RopeState[] = []
  for (const r of sharedState.ropes.values()) if (r.space === space) out.push(r)
  return out
}

function isPeerEnd(end: RopeEnd | null, peerId: PeerId): boolean {
  return end !== null && end.kind === 'player' && end.peerId === peerId
}

function findPlayerRope(peerId: PeerId, space: string | null): RopeState | null {
  for (const r of ropesIn(space)) {
    if (isPeerEnd(r.endA, peerId) || isPeerEnd(r.endB, peerId)) return r
  }
  return null
}

function findMountedAnchorRope(peerId: PeerId, space: string | null): RopeState | null {
  const mounted = getPlayer(peerId)?.mounted ?? null
  if (mounted === null) return null
  const isFixed = (e: RopeEnd) => e.kind === 'post' || e.kind === 'crate'
  for (const r of ropesIn(space)) {
    if (!r.endB) continue
    if (r.endA.kind === 'honse' && r.endA.id === mounted && isFixed(r.endB)) return r
    if (r.endB.kind === 'honse' && r.endB.id === mounted && isFixed(r.endA)) return r
  }
  return null
}

export function isRopeAttached(peerId: PeerId, space: string | null): boolean {
  const r = findPlayerRope(peerId, space)
  if (r && r.endB) {
    if (isPeerEnd(r.endA, peerId)) return !isPeerEnd(r.endB, peerId)
    return true
  }
  return findMountedAnchorRope(peerId, space) !== null
}

export function leashAnchor(peerId: PeerId, space: string | null): { x: number; y: number } | null {
  const r = findPlayerRope(peerId, space)
  if (r && r.endB) {
    const other = isPeerEnd(r.endA, peerId) ? r.endB : r.endA
    if (isPeerEnd(other, peerId)) return null
    return ropeEndPos(other)
  }
  const mr = findMountedAnchorRope(peerId, space)
  if (!mr || !mr.endB) return null
  const mounted = getPlayer(peerId)?.mounted ?? null
  const anchor = (mr.endA.kind === 'honse' && mr.endA.id === mounted) ? mr.endB : mr.endA
  return ropeEndPos(anchor)
}

export function dampenLeash(peerId: PeerId, space: string | null, px: number, py: number, dx: number, dy: number): { dx: number; dy: number } {
  if (!isRopeAttached(peerId, space) || (dx === 0 && dy === 0)) return { dx, dy }
  const anchor = leashAnchor(peerId, space)
  if (!anchor) return { dx, dy }
  const rx = px - anchor.x
  const ry = py - anchor.y
  const dist = Math.sqrt(rx * rx + ry * ry)
  if (dist < 0.0001) return { dx, dy }
  const rNormX = rx / dist
  const rNormY = ry / dist
  const radial = dx * rNormX + dy * rNormY
  if (radial <= 0) return { dx, dy }
  const softStart = ROPE_LEASH_LENGTH * ROPE_LEASH_SOFT_START
  const t = Math.max(0, Math.min(1, (dist - softStart) / (ROPE_LEASH_LENGTH - softStart)))
  const scale = 1 - t
  return {
    dx: dx - radial * rNormX + radial * scale * rNormX,
    dy: dy - radial * rNormY + radial * scale * rNormY,
  }
}

export function honseTetherAnchors(honseId: EntityId): { x: number; y: number }[] {
  const anchors: { x: number; y: number }[] = []
  for (const r of ropesIn(null)) {
    if (!r.endB) continue
    let other: RopeEnd | null = null
    if (r.endA.kind === 'honse' && r.endA.id === honseId) other = r.endB
    else if (r.endB.kind === 'honse' && r.endB.id === honseId) other = r.endA
    if (!other) continue
    const pos = ropeEndPos(other)
    if (pos) anchors.push(pos)
  }
  return anchors
}

export function honseLeaderMap(mountedId: EntityId): Map<EntityId, EntityId> {
  const leader = new Map<EntityId, EntityId>()
  const queue: EntityId[] = [mountedId]
  const seen = new Set<EntityId>([mountedId])
  const ropes = ropesIn(null)
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const r of ropes) {
      if (!r.endB) continue
      let other: EntityId | null = null
      if (r.endA.kind === 'honse' && r.endA.id === cur && r.endB.kind === 'honse') other = r.endB.id
      else if (r.endB.kind === 'honse' && r.endB.id === cur && r.endA.kind === 'honse') other = r.endA.id
      if (other === null || seen.has(other)) continue
      seen.add(other)
      leader.set(other, cur)
      queue.push(other)
    }
  }
  return leader
}

export function creatureTetherAnchor(kind: 'coyote' | 'bandit', id: EntityId, space: string | null): { x: number; y: number } | null {
  const matches = (e: RopeEnd) => e.kind === kind && e.id === id
  for (const r of ropesIn(space)) {
    if (!r.endB) continue
    let other: RopeEnd | null = null
    if (matches(r.endA)) other = r.endB
    else if (matches(r.endB)) other = r.endA
    if (!other) continue
    const pos = ropeEndPos(other)
    if (pos) return pos
  }
  return null
}

function nearestTiedRope(space: string | null, x: number, y: number): RopeState | null {
  const tolSq = ROPE_CLICK_TOLERANCE * ROPE_CLICK_TOLERANCE
  let best: { rope: RopeState; distSq: number } | null = null
  for (const rope of ropesIn(space)) {
    if (rope.endB === null || rope.untied) continue
    for (let i = ROPE_UNTIE_END_SKIP; i < rope.points.length - ROPE_UNTIE_END_SKIP; i++) {
      const pt = rope.points[i]
      const dx = pt.x - x
      const dy = pt.y - y
      const d2 = dx * dx + dy * dy
      if (d2 <= tolSq && (best === null || d2 < best.distSq)) best = { rope, distSq: d2 }
    }
  }
  return best ? best.rope : null
}

export function isNearTiedRope(space: string | null, x: number, y: number, playerX: number, playerY: number, maxRange: number): boolean {
  const pdx = x - playerX
  const pdy = y - playerY
  if (pdx * pdx + pdy * pdy > maxRange * maxRange) return false
  return nearestTiedRope(space, x, y) !== null
}

export function consumeRope(peerId: PeerId) {
  const p = getPlayer(peerId)
  if (!p) return
  for (let i = 0; i < p.inventory.length; i++) {
    const s = p.inventory[i]
    if (s && s.type === 'rope') {
      s.count -= 1
      if (s.count <= 0) p.inventory[i] = null
      break
    }
  }
}

export function throwRope(peerId: PeerId, p: PlayerState, tx: number, ty: number): boolean {
  const held = p.inventory[p.selectedInventorySlot]
  if (!held || held.type !== 'rope') return false
  const space = p.interior?.key ?? null
  const existing = findPlayerRope(peerId, space)
  if (existing) {
    if (!existing.endB) return false
    const playerWasEndA = isPeerEnd(existing.endA, peerId)
    const anchorEnd = playerWasEndA ? existing.endB : existing.endA
    const anchorPos = ropeEndPos(anchorEnd)
    if (!anchorPos) return false
    if (Math.hypot(tx - anchorPos.x, ty - anchorPos.y) < 1) return false
    existing.endA = anchorEnd
    existing.endB = null
    existing.owner = peerId
    existing.launch = { tx, ty, transition: true, playerWasEndA }
    return true
  }
  const from = playerPos(p)
  if (Math.hypot(tx - from.x, ty - from.y) < 1) return false
  const id = sharedState.allocateId()
  sharedState.ropes.set(id, {
    id,
    space,
    owner: peerId,
    endA: { kind: 'player', peerId },
    endB: null,
    launch: { tx, ty, transition: false, playerWasEndA: false },
    untied: false,
    points: [],
  })
  return true
}

export function untieRope(p: PlayerState, x: number, y: number, maxRange: number): boolean {
  const space = p.interior?.key ?? null
  const from = playerPos(p)
  if (!isNearTiedRope(space, x, y, from.x, from.y, maxRange)) return false
  const rope = nearestTiedRope(space, x, y)
  if (!rope) return false
  consumeRope(rope.owner)
  rope.untied = true
  return true
}
