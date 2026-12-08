import { sharedState } from '../game/sharedState'
import { slopeStep, type Lifted } from './elevation'


const LINE_SAMPLES = 14
const STEER_COMMIT_MS = 600
const STEER_FAN_STEP = Math.PI / 8
const STEER_FAN_STEPS = 8

export type SteerSide = 1 | -1

export interface Steerer extends Lifted {
  steerSide: SteerSide
}

export interface Mover extends Steerer {
  vx: number
  vy: number
  slideDirX: number
  slideDirY: number
  slideUntil: number
}

export function steerStep(
  steerer: Steerer,
  tx: number, ty: number,
  maxStep: number,
  probe: number,
  collidesAt: (px: number, py: number) => boolean,
  onSlopes: boolean,
  avoidAt?: (px: number, py: number) => boolean,
): { dirX: number; dirY: number; moved: boolean; turned: boolean } | null {
  const dist = Math.sqrt((tx - steerer.x) * (tx - steerer.x) + (ty - steerer.y) * (ty - steerer.y))
  if (dist === 0) return null
  const steerAvoiding = avoidAt
    ? steerAround(steerer.x, steerer.y, tx, ty, probe, steerer.steerSide, (px, py) => collidesAt(px, py) || avoidAt(px, py))
    : null
  const steer = steerAvoiding ?? steerAround(steerer.x, steerer.y, tx, ty, probe, steerer.steerSide, collidesAt)
  if (!steer) return null
  steerer.steerSide = steer.side
  const reach = Math.min(maxStep, dist)
  const moved = !slideMove(steerer, steer.dirX * reach, steer.dirY * reach, collidesAt, onSlopes, true)
  return { dirX: steer.dirX, dirY: steer.dirY, moved, turned: steer.turned }
}

export function slideMove(
  m: Lifted,
  dx: number, dy: number,
  collidesAt: (px: number, py: number) => boolean,
  onSlopes: boolean,
  blockedOnlyIfStuck = false,
): boolean {
  let blockedCount = 0
  let tried = 0
  for (const [sx, sy] of [[dx, 0], [0, dy]]) {
    if (sx === 0 && sy === 0) continue
    tried++
    const p = onSlopes ? slopeStep(m, sx, sy) : { x: m.x + sx, y: m.y + sy, lift: m.lift }
    if (collidesAt(p.x, p.y)) { blockedCount++; continue }
    m.x = p.x
    m.y = p.y
    m.lift = p.lift
  }
  return blockedOnlyIfStuck ? blockedCount === tried : blockedCount > 0
}

export function steerToward(
  mover: Mover,
  tx: number, ty: number,
  speed: number,
  step: number,
  probe: number,
  collidesAt: (px: number, py: number) => boolean,
  onSlopes: boolean,
): boolean {
  const maxStep = speed * step
  const now = sharedState.gameTime
  if (now < mover.slideUntil) {
    const lookahead = Math.max(probe, maxStep)
    tx = mover.x + mover.slideDirX * lookahead
    ty = mover.y + mover.slideDirY * lookahead
  }
  const result = steerStep(mover, tx, ty, maxStep, probe, collidesAt, onSlopes)
  if (!result) {
    mover.vx = 0
    mover.vy = 0
    return false
  }
  if (result.turned) {
    mover.slideDirX = result.dirX
    mover.slideDirY = result.dirY
    mover.slideUntil = now + STEER_COMMIT_MS
  }
  mover.vx = result.dirX * speed
  mover.vy = result.dirY * speed
  return result.moved
}

export function blockedPointOnLine(
  ax: number, ay: number,
  bx: number, by: number,
  collidesAt: (px: number, py: number) => boolean,
): { x: number; y: number } | null {
  for (let i = 1; i < LINE_SAMPLES; i++) {
    const t = i / LINE_SAMPLES
    const x = ax + (bx - ax) * t
    const y = ay + (by - ay) * t
    if (collidesAt(x, y)) return { x, y }
  }
  return null
}

export function steerAround(
  x: number, y: number,
  tx: number, ty: number,
  probe: number,
  side: SteerSide,
  collidesAt: (px: number, py: number) => boolean,
): { dirX: number; dirY: number; side: SteerSide; turned: boolean } | null {
  const dx = tx - x
  const dy = ty - y
  const dist = Math.sqrt(dx * dx + dy * dy)
  if (dist === 0) return null
  const reach = Math.min(probe, dist)
  const straightX = dx / dist
  const straightY = dy / dist
  if (pathClear(x, y, x + straightX * reach, y + straightY * reach, collidesAt)) {
    return { dirX: straightX, dirY: straightY, side, turned: false }
  }
  const base = Math.atan2(dy, dx)
  const otherSide: SteerSide = side === 1 ? -1 : 1
  for (let i = 1; i <= STEER_FAN_STEPS; i++) {
    for (const s of [side, otherSide]) {
      const a = base + s * i * STEER_FAN_STEP
      const dirX = Math.cos(a)
      const dirY = Math.sin(a)
      if (pathClear(x, y, x + dirX * probe, y + dirY * probe, collidesAt)) return { dirX, dirY, side: s, turned: true }
    }
  }
  return null
}

function pathClear(
  ax: number, ay: number,
  bx: number, by: number,
  collidesAt: (px: number, py: number) => boolean,
): boolean {
  return blockedPointOnLine(ax, ay, bx, by, collidesAt) === null && !collidesAt(bx, by)
}
