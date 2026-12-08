import { getPlayers } from './playerState'
import { steerToward } from '../world/sightline'
import { TOOL_RANGE } from './ItemActionController'


const STEER_PROBE = 40

export function stepBots(dt: number, collidesAt: (x: number, y: number) => boolean): void {
  const step = dt / 1000
  for (const p of getPlayers().values()) {
    if (!p.isBot) continue
    if (!p.sustainedAction) {
      p.vx = 0
      p.vy = 0
      continue
    }
    const { x: tx, y: ty } = p.sustainedAction
    if (p.canReach(tx, ty, TOOL_RANGE)) {
      p.vx = 0
      p.vy = 0
      continue
    }
    const mover = {
      x: p.playerX, y: p.playerY, vx: p.vx, vy: p.vy, steerSide: p.botSteerSide,
      slideDirX: p.botSlideDirX, slideDirY: p.botSlideDirY, slideUntil: p.botSlideUntil, lift: p.lift,
    }
    steerToward(mover, tx, ty, p.moveSpeed(), step, STEER_PROBE, collidesAt, true)
    p.playerX = mover.x
    p.playerY = mover.y
    p.vx = mover.vx
    p.vy = mover.vy
    p.botSteerSide = mover.steerSide
    p.botSlideDirX = mover.slideDirX
    p.botSlideDirY = mover.slideDirY
    p.botSlideUntil = mover.slideUntil
    p.lift = mover.lift
  }
}
