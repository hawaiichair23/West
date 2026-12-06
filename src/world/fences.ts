import { state } from '../game/state'
import { PLAYER_HALF, type PlacedPost, type PostSpecies } from '../game/sharedState'
import { getPlayers, type PlayerState } from '../game/playerState'
import { TOOL_RANGE } from '../game/ItemActionController'

import { worldObstacles, boxesOverlap, type WorldBox } from '../game/worldQuery'
import { getHonseBodyAABB } from './honse'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import { PLOT_SIZE } from './plotConstants'

export const POST_GRID = 10
export const WALL_GRID = 24
const POST_HIT_RADIUS = 18
const STRUCTURE_KEEPOUT = 18
const POST_OBSTACLE_SLACK = 8
const POST_W = 15
const POST_H = 5
const WALL_W = 48
const WALL_H = 8
const WALL_V_W = 16
const POST_BOTTOM_DY = 4
export const DIAGONAL_POST_SIZE = 12
export const IRON_POST_DRAW_DY = 2
export const POST_UPRIGHT_DX = -5

const POST_SPECIES: readonly string[] = ['post', 'cedar_post', 'iron_post', 'wood_wall']

export function isPostSpecies(type: string): type is PostSpecies {
  return POST_SPECIES.includes(type)
}

export function postGridFor(species: PostSpecies | undefined): number {
  return species === 'wood_wall' ? WALL_GRID : POST_GRID
}

export const WOOD_WALL_DIAGONAL_SPACING = 16
export const WOOD_WALL_TALL_INTERVAL = 5



export function postDiagonalSpacing(species: PostSpecies | undefined): number {
  return species === 'wood_wall' ? WOOD_WALL_DIAGONAL_SPACING : postGridFor(species)
}

export function postKey(x: number, y: number): string {
  return `${x},${y}`
}

export function hasPostAt(x: number, y: number): boolean {
  return state.placedPosts.some(p => p.x === x && p.y === y)
}

export type PostOrientation = 'horizontal' | 'vertical' | 'diagonal'

export interface PostDiagonal {
  angle: number
  railLength: number
}

export function boardAngle(lineAngle: number): number {
  if (lineAngle > Math.PI / 2) return lineAngle - Math.PI
  if (lineAngle < -Math.PI / 2) return lineAngle + Math.PI
  return lineAngle
}

export function canPlaceDiagonal(_species: PostSpecies): boolean {
  return true
}

export function postOrientation(x: number, y: number, species: PostSpecies, diagonal: boolean, has: (x: number, y: number) => boolean): PostOrientation {
  if (diagonal && canPlaceDiagonal(species)) return 'diagonal'
  const g = postGridFor(species)
  return has(x, y - g) || has(x, y + g) ? 'vertical' : 'horizontal'
}

export function postObstacleBox(x: number, y: number, species: PostSpecies, orientation: PostOrientation): WorldBox & { originX: number; originY: number } {
  if (species === 'wood_wall' && orientation === 'vertical') {
    return { x: x - WALL_V_W / 2, y: y - WALL_GRID / 2, w: WALL_V_W, h: WALL_GRID, kind: 'post', originX: x, originY: y }
  }
  if (orientation === 'diagonal') {
    return { x: x + POST_UPRIGHT_DX - DIAGONAL_POST_SIZE / 2, y: y - DIAGONAL_POST_SIZE / 2, w: DIAGONAL_POST_SIZE, h: DIAGONAL_POST_SIZE, kind: 'post', originX: x, originY: y }
  }
  const w = species === 'wood_wall' ? WALL_W : POST_W
  const h = species === 'wood_wall' ? WALL_H : POST_H
  return { x: x - w / 2, y: y + POST_BOTTOM_DY - h, w, h, kind: 'post', originX: x, originY: y }
}

export function addPost(x: number, y: number, species: PostSpecies): boolean {
  if (hasPostAt(x, y)) return false
  state.placedPosts.push({ x, y, species })
  return true
}

export function fencePlacementBlocked(x: number, y: number, box: WorldBox): boolean {
  for (const plot of state.plots.values()) {
    if (Math.abs(x - plot.x) < PLOT_SIZE / 2 && Math.abs(y - plot.y) < PLOT_SIZE / 2) return true
  }
  for (const s of state.worldStructures) {
    if (Math.abs(x - s.x) < STRUCTURE_KEEPOUT && Math.abs(y - s.y) < STRUCTURE_KEEPOUT) return true
  }
  const obstacles = worldObstacles()
  if (!obstacles) return true
  for (const o of obstacles) {
    if (o.kind === 'post' || o.kind === 'gate') continue
    const slack = o.kind === 'trough' ? 0 : POST_OBSTACLE_SLACK
    const inner = { x: o.x + slack, y: o.y + slack, w: Math.max(0, o.w - slack * 2), h: Math.max(0, o.h - slack * 2) }
    if (boxesOverlap(box, inner)) return true
  }
  for (const h of state.honses.values()) {
    if (boxesOverlap(box, getHonseBodyAABB(h))) return true
  }
  for (const p of getPlayers().values()) {
    if (!p.playerInWorld) continue
    if (boxesOverlap(box, { x: p.playerX - PLAYER_HALF, y: p.playerY - PLAYER_HALF, w: PLAYER_HALF * 2, h: PLAYER_HALF * 2 })) return true
  }
  return false
}

export function placePost(player: PlayerState, clickX: number, clickY: number, diagonal: PostDiagonal | null, tall?: boolean): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !isPostSpecies(held.type)) return false
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const species = held.type
  const isDiagonal = diagonal !== null && canPlaceDiagonal(species)
  const g = postGridFor(species)
  const x = isDiagonal ? Math.round(clickX) : Math.round(clickX / g) * g
  const y = isDiagonal ? Math.round(clickY) : Math.round(clickY / g) * g
  const rail = isDiagonal && diagonal !== null && diagonal.railLength > 0 ? { species, angle: diagonal.angle, length: diagonal.railLength } : undefined
  const existing = state.placedPosts.find(p => p.x === x && p.y === y)
  if (existing) {
    if (rail) {
      if (existing.rail) return false
      existing.rail = rail
      return true
    }
    const existingSpecies = existing.species ?? 'post'
    if (existingSpecies === species && (existing.diagonal === true) === isDiagonal) return false
    if (isDiagonal) existing.diagonal = true
    else delete existing.diagonal
    if (existingSpecies !== species) {
      existing.species = species
      held.count -= 1
      if (held.count <= 0) player.inventory[slot] = null
      spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, { type: existingSpecies, count: 1 }, undefined, 0)
    }
    return true
  }
  if (fencePlacementBlocked(x, y, postObstacleBox(x, y, species, postOrientation(x, y, species, isDiagonal, hasPostAt)))) return false
  const post: PlacedPost = { x, y, species }
  if (isDiagonal) post.diagonal = true
  if (rail) post.rail = rail
  if (tall) post.tall = true
  state.placedPosts.push(post)
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function railEnd(post: PlacedPost): { x: number; y: number } {
  if (!post.rail) return { x: post.x, y: post.y }
  return {
    x: Math.round(post.x + Math.cos(post.rail.angle) * post.rail.length),
    y: Math.round(post.y + Math.sin(post.rail.angle) * post.rail.length),
  }
}

export function findDestroyablePost(x: number, y: number): number {
  const hitSq = POST_HIT_RADIUS * POST_HIT_RADIUS
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < state.placedPosts.length; i++) {
    const p = state.placedPosts[i]
    if (p.protected) continue
    const dx = x - p.x
    const dy = y - p.y
    const d = dx * dx + dy * dy
    if (d <= hitSq && d < bestDist) {
      best = i
      bestDist = d
    }
  }
  return best
}

export function destroyPost(player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const i = findDestroyablePost(clickX, clickY)
  if (i < 0) return false
  const post = state.placedPosts[i]
  state.placedPosts.splice(i, 1)
  for (const p of state.placedPosts) {
    if (!p.rail) continue
    const end = railEnd(p)
    if (end.x === post.x && end.y === post.y) delete p.rail
  }
  spawnDrop(state.droppedItems, IDENTITY_SPACE, post.x, post.y, { type: post.species ?? 'post', count: 1 }, undefined, 0)
  player.lastSwingAt = now
  return true
}
