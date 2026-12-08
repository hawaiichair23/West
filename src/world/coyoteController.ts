import Phaser from 'phaser'
import { state } from '../game/state'
import { sharedState, type EntityId, type Carcass } from '../game/sharedState'
import { damageEnemy, knockbackHop, BULLET_DAMAGE, BULLET_HIT_RADIUS } from '../game/combat'
import { worldRoll } from '../game/rng'
import { aiTargets, type AiTarget } from '../game/aiTargets'
import type { PeerId } from '../game/playerState'

import {
  createCoyote,
  updateCoyotes,
  getCoyoteBodyAABB,
  getCoyoteMouthAnchor,
  COYOTE_BITE_RADIUS,
  COYOTE_BITE_COOLDOWN_MS,
  COYOTE_BITE_DAMAGE,
  type Coyote,
} from './coyote'

const COYOTE_SPRITE = 'coyote'
const COYOTE_HURT_SPRITE = 'coyote_hurt'
const CARCASS_SPRITE = 'coyote_dead'
const COYOTE_SPRITE_SCALE = 2
const COYOTE_DEPTH_DY = 8
const COYOTE_HIT_CENTER_DY = 8
const COYOTE_HIT_MARGIN = 14

export interface CoyoteControllerDeps {
  scene: Phaser.Scene
  collidesAt: (px: number, py: number) => boolean
  getTetherAnchor: (coyoteId: EntityId) => { x: number; y: number } | null
  damagePlayer: (peerId: PeerId, amount: number) => boolean
}

function coyoteUnder(c: Coyote, clickX: number, clickY: number): boolean {
  const b = getCoyoteBodyAABB(c)
  return clickX >= b.x - COYOTE_HIT_MARGIN && clickX <= b.x + b.w + COYOTE_HIT_MARGIN
    && clickY >= b.y - COYOTE_HIT_MARGIN && clickY <= b.y + b.h + COYOTE_HIT_MARGIN
}

export function coyoteHitAt(clickX: number, clickY: number): boolean {
  for (const c of state.coyotes.values()) if (!c.dying && coyoteUnder(c, clickX, clickY)) return true
  return false
}

export function meleeCoyoteAt(clickX: number, clickY: number, damage: number, fromX: number, fromY: number): boolean {
  for (const c of state.coyotes.values()) {
    if (c.dying || !coyoteUnder(c, clickX, clickY)) continue
    if (damageEnemy({ enemy: c, kind: 'coyote', body: getCoyoteBodyAABB(c) }, damage, fromX, fromY, false, true)) return true
  }
  return false
}

export class CoyoteController {
  private coyoteSprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private carcassSprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private deps: CoyoteControllerDeps

  constructor(deps: CoyoteControllerDeps) {
    this.deps = deps
  }

  spawn(x: number, y: number): Coyote {
    const c = createCoyote(sharedState.allocateId(), x, y)
    state.coyotes.set(c.id, c)
    return c
  }

  simulate(dt: number): void {
    const targets = aiTargets(undefined)
    updateCoyotes(
      state.coyotes.values(),
      dt,
      state.gameTime,
      this.deps.collidesAt,
      targets,
      (c) => this.deps.getTetherAnchor(c.id),
      worldRoll,
    )
    this.bite(targets)
    for (const c of Array.from(state.coyotes.values())) {
      if (c.dying && state.gameTime >= c.hurtUntil) this.killCoyote(c)
    }
  }

  pushOutPlayer(px: number, py: number, half: number): { x: number; y: number } {
    let x = px
    let y = py
    for (const c of state.coyotes.values()) {
      const b = getCoyoteBodyAABB(c)
      if (x + half <= b.x || x - half >= b.x + b.w || y + half <= b.y || y - half >= b.y + b.h) continue
      const overlapLeft = (x + half) - b.x
      const overlapRight = (b.x + b.w) - (x - half)
      const overlapTop = (y + half) - b.y
      const overlapBottom = (b.y + b.h) - (y - half)
      const minX = Math.min(overlapLeft, overlapRight)
      const minY = Math.min(overlapTop, overlapBottom)
      if (minX < minY) x += overlapLeft < overlapRight ? -minX : minX
      else y += overlapTop < overlapBottom ? -minY : minY
    }
    return { x, y }
  }

  bulletHit(bullet: { x: number; y: number; vx: number; vy: number }): boolean {
    const hitSq = BULLET_HIT_RADIUS * BULLET_HIT_RADIUS
    for (const c of state.coyotes.values()) {
      if (c.dying) continue
      const dx = bullet.x - c.x
      const dy = bullet.y - (c.y - COYOTE_HIT_CENTER_DY)
      if (dx * dx + dy * dy > hitSq) continue
      this.damage(c, BULLET_DAMAGE, bullet.x - bullet.vx, bullet.y - bullet.vy, true, false)
      return true
    }
    return false
  }

  rehydrateSprites(): void {
    this.destroy()
    for (const c of state.coyotes.values()) this.coyoteSprites.set(c.id, this.makeCoyoteSprite(c))
    for (const k of state.carcasses.values()) this.carcassSprites.set(k.id, this.makeCarcassSprite(k))
  }

  destroy(): void {
    for (const s of this.coyoteSprites.values()) s.destroy()
    for (const s of this.carcassSprites.values()) s.destroy()
    this.coyoteSprites.clear()
    this.carcassSprites.clear()
  }

  private bite(targets: readonly AiTarget[]): void {
    const biteSq = COYOTE_BITE_RADIUS * COYOTE_BITE_RADIUS
    for (const c of state.coyotes.values()) {
      if (c.dying) continue
      if (this.deps.getTetherAnchor(c.id)) continue
      if (state.gameTime - c.lastBiteAt < COYOTE_BITE_COOLDOWN_MS) continue
      const m = getCoyoteMouthAnchor(c)
      for (const t of targets) {
        if ((t.x - m.x) ** 2 + (t.y - m.y) ** 2 > biteSq) continue
        if (this.deps.damagePlayer(t.peerId, COYOTE_BITE_DAMAGE)) {
          c.lastBiteAt = state.gameTime
          break
        }
      }
    }
  }

  sync(): void {
    for (const [id, s] of this.coyoteSprites) {
      if (state.coyotes.has(id)) continue
      s.destroy()
      this.coyoteSprites.delete(id)
    }
    for (const c of state.coyotes.values()) {
      let s = this.coyoteSprites.get(c.id)
      if (!s) {
        s = this.makeCoyoteSprite(c)
        this.coyoteSprites.set(c.id, s)
      }
      s.setPosition(c.x, c.y - knockbackHop(c.knockbackUntil))
        .setDepth(c.y - COYOTE_DEPTH_DY)
        .setFlipX(!c.facingRight)
        .setTexture(state.gameTime < c.hurtUntil ? COYOTE_HURT_SPRITE : COYOTE_SPRITE)
    }
    for (const [id, s] of this.carcassSprites) {
      if (state.carcasses.has(id)) continue
      s.destroy()
      this.carcassSprites.delete(id)
    }
    for (const k of state.carcasses.values()) {
      if (!this.carcassSprites.has(k.id)) this.carcassSprites.set(k.id, this.makeCarcassSprite(k))
    }
  }

  private killCoyote(c: Coyote): void {
    this.coyoteSprites.get(c.id)?.destroy()
    this.coyoteSprites.delete(c.id)
    state.coyotes.delete(c.id)
    const carcass: Carcass = { id: sharedState.allocateId(), x: c.x, y: c.y }
    state.carcasses.set(carcass.id, carcass)
  }

  private damage(c: Coyote, dmg: number, fromX: number, fromY: number, ignoreInvuln: boolean, melee: boolean): boolean {
    return damageEnemy({ enemy: c, kind: 'coyote', body: getCoyoteBodyAABB(c) }, dmg, fromX, fromY, ignoreInvuln, melee)
  }

  private makeCoyoteSprite(c: Coyote): Phaser.GameObjects.Sprite {
    return this.deps.scene.add.sprite(c.x, c.y, COYOTE_SPRITE).setScale(COYOTE_SPRITE_SCALE).setDepth(c.y - COYOTE_DEPTH_DY)
  }

  private makeCarcassSprite(k: Carcass): Phaser.GameObjects.Sprite {
    return this.deps.scene.add.sprite(k.x, k.y, CARCASS_SPRITE).setScale(COYOTE_SPRITE_SCALE).setDepth(k.y - COYOTE_DEPTH_DY)
  }
}
