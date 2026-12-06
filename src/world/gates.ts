import { state } from '../game/state'
import { type PlayerState } from '../game/playerState'
import { TOOL_RANGE } from '../game/ItemActionController'

import { type WorldBox } from '../game/worldQuery'
import { type PlacedGate } from '../game/sharedState'
import { ITEMS } from '../items/types'
import { ITEM_FENCE_GATE, FENCE_GATE_POST_W, FENCE_GATE_RAIL_ROWS } from '../sprites/data'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import { DIAGONAL_POST_SIZE, fencePlacementBlocked } from './fences'
import { pointToSegmentDist } from './geometry'

export const GATE_GRID = 10
export const GATE_OPEN_ANGLE_RAD = Math.PI / 2
export const GATE_DRAW_SCALE = ITEMS.fence_gate.scale
export const GATE_POST_TEX = 'fence_gate_post'
export const GATE_RAIL_TEX = 'fence_gate_rail'
const GATE_MAX_PANELS = 2
const GATE_HIT_RADIUS = 18


const ART_W = ITEM_FENCE_GATE[0].length
const ART_H = ITEM_FENCE_GATE.length

const GATE_PANEL_PITCH = ART_W * GATE_DRAW_SCALE
const GATE_SPAN = (ART_W - FENCE_GATE_POST_W) * GATE_DRAW_SCALE


const RAIL_DYS: readonly number[] = FENCE_GATE_RAIL_ROWS.map(r => (r + 0.5 - ART_H / 2) * GATE_DRAW_SCALE)

export type GateObstacle = WorldBox & { kind: 'gate'; originX: number; originY: number }

export interface GateRailLine {
  x: number
  y: number
  length: number
  depthY: number
}

export interface GateLayout {
  posts: { x: number; y: number }[]
  rails: GateRailLine[]
  blockers: GateObstacle[]
  body: { x: number; y: number; length: number; thickness: number }
}

export function gateLayout(x: number, y: number, angle: number): GateLayout {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const half = GATE_SPAN / 2
  const first = { x: x - cos * half, y: y - sin * half }
  const last = { x: x + cos * half, y: y + sin * half }
  const posts = [first, last]
  const rails: GateRailLine[] = RAIL_DYS.map(dy => ({
    x,
    y: y + dy,
    length: GATE_SPAN,
    depthY: Math.min(first.y, last.y),
  }))
  const blockers: GateObstacle[] = []
  const steps = Math.ceil(GATE_SPAN / GATE_GRID)
  for (let i = 0; i <= steps; i++) {
    const d = Math.min(i * GATE_GRID, GATE_SPAN)
    const cx = first.x + cos * d
    const cy = first.y + sin * d
    blockers.push({ x: cx - DIAGONAL_POST_SIZE / 2, y: cy - DIAGONAL_POST_SIZE / 2, w: DIAGONAL_POST_SIZE, h: DIAGONAL_POST_SIZE, kind: 'gate', originX: x, originY: y })
  }
  return {
    posts,
    rails,
    blockers,
    body: { x, y, length: GATE_SPAN + FENCE_GATE_POST_W * GATE_DRAW_SCALE, thickness: DIAGONAL_POST_SIZE },
  }
}

export function swungGateCenter(g: PlacedGate): { x: number; y: number; angle: number } {
  if (!g.open) return { x: g.x, y: g.y, angle: g.angle }
  const hingeSign = g.open.hingeEnd === 'first' ? -1 : 1
  const hingeX = g.x + Math.cos(g.angle) * hingeSign * (GATE_SPAN / 2)
  const hingeY = g.y + Math.sin(g.angle) * hingeSign * (GATE_SPAN / 2)
  const restingDir = g.open.hingeEnd === 'first' ? g.angle : g.angle + Math.PI
  const openedDir = restingDir + g.open.side * GATE_OPEN_ANGLE_RAD
  return {
    x: hingeX + Math.cos(openedDir) * (GATE_SPAN / 2),
    y: hingeY + Math.sin(openedDir) * (GATE_SPAN / 2),
    angle: openedDir,
  }
}

export function renderedGateLayout(g: PlacedGate): GateLayout {
  const c = swungGateCenter(g)
  const layout = gateLayout(c.x, c.y, c.angle)
  for (const b of layout.blockers) {
    b.originX = g.x
    b.originY = g.y
  }
  return layout
}

export function gateRow(ax: number, ay: number, tx: number, ty: number): { angle: number; anchors: { x: number; y: number }[] } {
  const dx = tx - ax
  const dy = ty - ay
  const dist = Math.hypot(dx, dy)
  const angle = dist === 0 ? 0 : Math.atan2(dy, dx)
  const count = Math.min(GATE_MAX_PANELS, 1 + Math.floor(dist / GATE_PANEL_PITCH))
  const anchors = Array.from({ length: count }, (_, i) => ({
    x: Math.round(ax + Math.cos(angle) * GATE_PANEL_PITCH * i),
    y: Math.round(ay + Math.sin(angle) * GATE_PANEL_PITCH * i),
  }))
  return { angle, anchors }
}

export function findGateAt(player: PlayerState, wx: number, wy: number): number {
  if (!player.canReach(wx, wy, TOOL_RANGE)) return -1
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < state.placedGates.length; i++) {
    const { posts } = renderedGateLayout(state.placedGates[i])
    const a = posts[0]
    const b = posts[posts.length - 1]
    const d = pointToSegmentDist(wx, wy, a.x, a.y, b.x, b.y)
    if (d <= GATE_HIT_RADIUS && d < bestDist) {
      best = i
      bestDist = d
    }
  }
  return best
}



export function placeGate(player: PlayerState, clickX: number, clickY: number, angle: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || held.type !== 'fence_gate') return false
  if (!Number.isFinite(angle)) return false
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const x = Math.round(clickX)
  const y = Math.round(clickY)
  if (state.placedGates.some(g => g.x === x && g.y === y)) return false
  if (gateLayout(x, y, angle).blockers.some(b => fencePlacementBlocked(b.x + b.w / 2, b.y + b.h / 2, b))) return false
  state.placedGates.push({ x, y, angle })
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function destroyGate(player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  const i = findGateAt(player, clickX, clickY)
  if (i < 0) return false
  const g = state.placedGates[i]
  state.placedGates.splice(i, 1)
  spawnDrop(state.droppedItems, IDENTITY_SPACE, g.x, g.y, { type: 'fence_gate', count: 1 }, undefined, 0)
  player.lastSwingAt = now
  return true
}

function findDoubleGatePartner(g: PlacedGate): PlacedGate | null {
  const posts = gateLayout(g.x, g.y, g.angle).posts
  const tol = GATE_GRID
  for (const other of state.placedGates) {
    if (other === g) continue
    if (Math.abs(other.angle - g.angle) > 1e-3) continue
    const otherPosts = gateLayout(other.x, other.y, other.angle).posts
    for (const a of posts) {
      for (const b of otherPosts) {
        if (Math.hypot(a.x - b.x, a.y - b.y) < tol) return other
      }
    }
  }
  return null
}

function swingSideAwayFromPlayer(g: PlacedGate, px: number, py: number): 1 | -1 {
  const dot = -Math.sin(g.angle) * (px - g.x) + Math.cos(g.angle) * (py - g.y)
  return dot > 0 ? -1 : 1
}

function hingeFartherFromPlayer(g: PlacedGate, px: number, py: number): 'first' | 'last' {
  const { posts } = gateLayout(g.x, g.y, g.angle)
  const d0 = Math.hypot(posts[0].x - px, posts[0].y - py)
  const d1 = Math.hypot(posts[1].x - px, posts[1].y - py)
  return d0 >= d1 ? 'first' : 'last'
}

function outerHingeEnd(g: PlacedGate, partner: PlacedGate): 'first' | 'last' {
  const { posts } = gateLayout(g.x, g.y, g.angle)
  const d0 = Math.hypot(posts[0].x - partner.x, posts[0].y - partner.y)
  const d1 = Math.hypot(posts[1].x - partner.x, posts[1].y - partner.y)
  return d0 >= d1 ? 'first' : 'last'
}

export function toggleGate(player: PlayerState, clickX: number, clickY: number): boolean {
  const idx = findGateAt(player, clickX, clickY)
  if (idx < 0) return false
  const g = state.placedGates[idx]
  const partner = findDoubleGatePartner(g)

  if (g.open) {
    delete g.open
    if (partner && partner.open) delete partner.open
    return true
  }

  const sideAway = swingSideAwayFromPlayer(g, player.playerX, player.playerY)

  if (partner) {
    const hingeG = outerHingeEnd(g, partner)
    const hingeP = outerHingeEnd(partner, g)
    g.open = { hingeEnd: hingeG, side: hingeSide(hingeG, sideAway) }
    partner.open = { hingeEnd: hingeP, side: hingeSide(hingeP, sideAway) }
    return true
  }

  const hinge = hingeFartherFromPlayer(g, player.playerX, player.playerY)
  g.open = { hingeEnd: hinge, side: hingeSide(hinge, sideAway) }
  return true
}

function hingeSide(hingeEnd: 'first' | 'last', sideAway: 1 | -1): 1 | -1 {
  return hingeEnd === 'first' ? sideAway : (-sideAway as 1 | -1)
}
