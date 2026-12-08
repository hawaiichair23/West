import Phaser from 'phaser'
import { state } from '../game/state'
import { sharedState, type EntityId, type BanditBody } from '../game/sharedState'
import { outlineIcon } from '../ui/iconOutline'
import { damageEnemy, knockbackHop, BULLET_SPEED, BULLET_DAMAGE, BULLET_HIT_RADIUS } from '../game/combat'
import type { CarriedBandit } from '../game/playerState'
import { aiTargets } from '../game/aiTargets'
import { worldRoll } from '../game/rng'

import {
  createBandit,
  updateBandits,
  generateBanditName,
  generateBanditLoot,
  getBanditBodyAABB,
  BANDIT_MUZZLE_DY,
  BANDIT_MANACLE_ICON_DY,
  BODY_LOOT_RANGE,
  MANACLED_INTERACT_RANGE,
  type Bandit,
} from './bandit'
import { submitIntent } from '../game/intents'
import { banditAt, banditHitAt, placeCaptive } from './captives'

const DEFAULT_BANDIT_SPRITE = 'player'
const DEFAULT_DEAD_SPRITE = 'bandit_dead'
const MANACLE_SPRITE = 'item_manacles'
const BANDIT_HIT_CENTER_DY = 8
const BANDIT_DEPTH_DY = 8
const MANACLE_DEPTH_DY = 7
const HURT_TINT = 0xFF3030
const NO_TINT = 0xFFFFFF

export interface BanditMenuOption {
  label: string
  act: () => void
}

export interface BanditControllerDeps {
  scene: Phaser.Scene
  interiorKey: string | undefined
  collidesAt: (px: number, py: number) => boolean
  blocksLineOfSight: (px: number, py: number) => boolean
  fireHostile: (bx: number, by: number, dirX: number, dirY: number) => void
  getPlayerBullets: () => Array<{ x: number; y: number; vx: number; vy: number }>
  getTetherAnchor: (banditId: EntityId) => { x: number; y: number } | null
  banditSpriteScale: number
  manacleOutlineColor: number
  banditSpriteKey?: string
  banditOutlineColor?: number
  manacleIconScale?: number
  manacleIconDY?: number
  deadSpriteKey?: string
  onBanditKilled?: (body: BanditBody, wasManacled: boolean) => void
  ignoreRange?: boolean
}

export function banditHitIn(interiorKey: string | undefined, clickX: number, clickY: number): boolean {
  for (const ba of state.bandits.values()) {
    if (ba.interiorKey === interiorKey && !ba.dying && banditHitAt(ba, clickX, clickY)) return true
  }
  return false
}

export function meleeBanditAt(interiorKey: string | undefined, clickX: number, clickY: number, damage: number, fromX: number, fromY: number): boolean {
  for (const ba of state.bandits.values()) {
    if (ba.interiorKey !== interiorKey) continue
    if (ba.dying || !banditHitAt(ba, clickX, clickY)) continue
    if (damageEnemy({ enemy: ba, kind: 'bandit', body: getBanditBodyAABB(ba) }, damage, fromX, fromY, false, true)) return true
  }
  return false
}

export class BanditController {
  private banditSprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private manacleSprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private bodySprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private deps: BanditControllerDeps

  constructor(deps: BanditControllerDeps) {
    this.deps = deps
  }

  spawnBandit(x: number, y: number): Bandit {
    const identity = generateBanditName(worldRoll)
    const ba = createBandit(sharedState.allocateId(), x, y, identity.name, identity.bounty, this.deps.interiorKey)
    state.bandits.set(ba.id, ba)
    return ba
  }

  simulate(dt: number): void {
    updateBandits(
      this.scopedBandits(),
      dt,
      state.gameTime,
      this.deps.collidesAt,
      this.deps.blocksLineOfSight,
      aiTargets(this.deps.interiorKey),
      BULLET_SPEED,
      (ba, dx, dy) => this.deps.fireHostile(ba.x, ba.y + BANDIT_MUZZLE_DY, dx, dy),
      this.deps.getPlayerBullets(),
      worldRoll,
      (ba) => this.deps.getTetherAnchor(ba.id),
      this.deps.ignoreRange ?? false,
    )
    for (const ba of this.scopedBandits()) {
      if (ba.dying && state.gameTime >= ba.hurtUntil) this.killBandit(ba)
    }
  }

  manacledAt(clickX: number, clickY: number): Bandit | null {
    return banditAt(clickX, clickY, this.deps.interiorKey, b => b.manacled && !b.dying)
  }

  bulletHit(bullet: { x: number; y: number; vx: number; vy: number }): boolean {
    const hitSq = BULLET_HIT_RADIUS * BULLET_HIT_RADIUS
    for (const ba of this.scopedBandits()) {
      if (ba.dying) continue
      const dx = bullet.x - ba.x
      const dy = bullet.y - (ba.y - BANDIT_HIT_CENTER_DY)
      if (dx * dx + dy * dy > hitSq) continue
      this.damage(ba, BULLET_DAMAGE, bullet.x - bullet.vx, bullet.y - bullet.vy, true, false)
      return true
    }
    return false
  }

  nearestLootableBody(px: number, py: number): BanditBody | null {
    const bodies: BanditBody[] = []
    for (const b of state.banditBodies.values()) {
      if (b.interiorKey === this.deps.interiorKey) bodies.push(b)
    }
    return nearestWithin(bodies, px, py, BODY_LOOT_RANGE)
  }

  nearestManacled(px: number, py: number): Bandit | null {
    return nearestWithin(this.scopedBandits().filter(b => b.manacled && !b.dying), px, py, MANACLED_INTERACT_RANGE)
  }

  openNearestBody(px: number, py: number): boolean {
    const body = this.nearestLootableBody(px, py)
    if (!body) return false
    this.deps.scene.registry.events.emit('open-body', body.id)
    return true
  }

  manacledMenuOptions(id: EntityId): BanditMenuOption[] {
    return [
      { label: 'Inspect', act: () => {
        this.deps.scene.registry.events.emit('open-captive', id)
      }},
      { label: 'Pick Up', act: () => {
        submitIntent({ kind: 'pick-up-bandit', banditId: id })
      }},
      { label: 'Remove Manacles', act: () => {
        submitIntent({ kind: 'unmanacle', banditId: id })
      }},
    ]
  }

  placeManacled(cb: CarriedBandit, x: number, y: number): void {
    placeCaptive(cb, x, y, this.deps.interiorKey)
  }

  scopedBandits(): Bandit[] {
    const out: Bandit[] = []
    for (const ba of state.bandits.values()) {
      if (ba.interiorKey === this.deps.interiorKey) out.push(ba)
    }
    return out
  }

  rehydrateSprites(): void {
    this.destroy()
    for (const ba of this.scopedBandits()) {
      this.banditSprites.set(ba.id, this.makeBanditSprite(ba))
      if (ba.manacled) this.manacleSprites.set(ba.id, this.makeManacleSprite(ba))
    }
    for (const body of state.banditBodies.values()) {
      if (body.interiorKey === this.deps.interiorKey) this.bodySprites.set(body.id, this.makeBodySprite(body))
    }
  }

  destroy(): void {
    for (const s of this.banditSprites.values()) s.destroy()
    for (const s of this.manacleSprites.values()) s.destroy()
    for (const s of this.bodySprites.values()) s.destroy()
    this.banditSprites.clear()
    this.manacleSprites.clear()
    this.bodySprites.clear()
  }

  sync(): void {
    for (const [id, sprite] of this.banditSprites) {
      const ba = state.bandits.get(id)
      if (ba && ba.interiorKey === this.deps.interiorKey) continue
      sprite.destroy()
      this.banditSprites.delete(id)
      this.manacleSprites.get(id)?.destroy()
      this.manacleSprites.delete(id)
    }
    for (const ba of this.scopedBandits()) {
      let s = this.banditSprites.get(ba.id)
      if (!s) {
        s = this.makeBanditSprite(ba)
        this.banditSprites.set(ba.id, s)
      }
      const manacle = this.manacleSprites.get(ba.id)
      if (ba.manacled && !manacle) this.manacleSprites.set(ba.id, this.makeManacleSprite(ba))
      else if (!ba.manacled && manacle) {
        manacle.destroy()
        this.manacleSprites.delete(ba.id)
      }
      const hop = knockbackHop(ba.knockbackUntil)
      s.setPosition(ba.x, ba.y - hop)
        .setDepth(ba.y - BANDIT_DEPTH_DY)
        .setFlipX(!ba.facingRight)
        .setTint(state.gameTime < ba.hurtUntil ? HURT_TINT : NO_TINT)
      this.manacleSprites.get(ba.id)
        ?.setPosition(ba.x, ba.y + this.manacleDY() - hop)
        .setDepth(ba.y - MANACLE_DEPTH_DY)
        .setFlipX(!ba.facingRight)
    }
    for (const [id, sprite] of this.bodySprites) {
      const body = state.banditBodies.get(id)
      if (body && body.interiorKey === this.deps.interiorKey) continue
      sprite.destroy()
      this.bodySprites.delete(id)
    }
    for (const body of state.banditBodies.values()) {
      if (body.interiorKey !== this.deps.interiorKey || this.bodySprites.has(body.id)) continue
      this.bodySprites.set(body.id, this.makeBodySprite(body))
    }
  }

  private killBandit(ba: Bandit): void {
    const wasManacled = ba.manacled
    this.removeBandit(ba.id)
    const body: BanditBody = {
      id: sharedState.allocateId(),
      x: ba.x,
      y: ba.y,
      contents: ba.contents ?? generateBanditLoot(worldRoll),
      name: ba.name,
      bounty: ba.bounty,
      interiorKey: this.deps.interiorKey,
    }
    state.banditBodies.set(body.id, body)
    this.deps.onBanditKilled?.(body, wasManacled)
  }

  private removeBandit(id: EntityId): void {
    this.banditSprites.get(id)?.destroy()
    this.banditSprites.delete(id)
    this.manacleSprites.get(id)?.destroy()
    this.manacleSprites.delete(id)
    state.bandits.delete(id)
  }

  private damage(ba: Bandit, dmg: number, fromX: number, fromY: number, ignoreInvuln: boolean, melee: boolean): boolean {
    return damageEnemy({ enemy: ba, kind: 'bandit', body: getBanditBodyAABB(ba) }, dmg, fromX, fromY, ignoreInvuln, melee)
  }

  private manacleDY(): number {
    return this.deps.manacleIconDY ?? BANDIT_MANACLE_ICON_DY
  }

  private makeBanditSprite(ba: Bandit): Phaser.GameObjects.Sprite {
    const spr = this.deps.scene.add.sprite(ba.x, ba.y, this.deps.banditSpriteKey ?? DEFAULT_BANDIT_SPRITE)
      .setScale(this.deps.banditSpriteScale)
      .setDepth(ba.y - BANDIT_DEPTH_DY)
    if (this.deps.banditOutlineColor != null) outlineIcon(spr, this.deps.banditOutlineColor)
    return spr
  }

  private makeManacleSprite(ba: Bandit): Phaser.GameObjects.Sprite {
    const spr = this.deps.scene.add.sprite(ba.x, ba.y + this.manacleDY(), MANACLE_SPRITE)
      .setScale(this.deps.manacleIconScale ?? 1)
      .setDepth(ba.y - MANACLE_DEPTH_DY)
    return outlineIcon(spr, this.deps.manacleOutlineColor)
  }

  private makeBodySprite(body: BanditBody): Phaser.GameObjects.Sprite {
    const spr = this.deps.scene.add.sprite(body.x, body.y, this.deps.deadSpriteKey ?? DEFAULT_DEAD_SPRITE)
      .setScale(this.deps.banditSpriteScale)
      .setDepth(body.y - BANDIT_DEPTH_DY)
    if (this.deps.banditOutlineColor != null) outlineIcon(spr, this.deps.banditOutlineColor)
    return spr
  }
}

function nearestWithin<T extends { x: number; y: number }>(items: readonly T[], px: number, py: number, range: number): T | null {
  let best: T | null = null
  let bestSq = range * range
  for (const item of items) {
    const dx = item.x - px
    const dy = item.y - py
    const d = dx * dx + dy * dy
    if (d <= bestSq) {
      bestSq = d
      best = item
    }
  }
  return best
}
