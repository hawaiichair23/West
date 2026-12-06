import Phaser from 'phaser'
import { state } from './state'
import { ITEMS, GUN_AMMO_ITEM, type ItemDef, type ItemStack, type ItemType } from '../items/types'
import { localRoll, worldRoll } from './rng'
import { outlineIcon } from '../ui/iconOutline'
import type { EnemyRef } from '../world/enemy'
import { startBanditRetreat, BANDIT_KNOCKBACK, BANDIT_KNOCKBACK_MS, BANDIT_SPREAD } from '../world/bandit'
import type { Bandit } from '../world/bandit'
import { type PeerId, type PlayerState } from './playerState'
import { sharedState, type EntityId } from './sharedState'
import { aiTargets, mountedHonseIds } from './aiTargets'
import { spookHonsesFromShot } from '../world/honse'
import { formatGameTime } from './worldSim'
import { HOURGLASS_SPRITE, HOURGLASS_SCALE } from '../ui/hourglass'

export function spawnCrumbWave(scene: Phaser.Scene, x: number, y: number, color: number) {
  const COUNT = 6
  for (let i = 0; i < COUNT; i++) {
    const angle = (Math.PI / 6) + localRoll() * (Math.PI * 2 / 3)
    const speed = 8 + localRoll() * 8
    const dx = Math.cos(angle) * speed
    const dy = -Math.sin(angle) * speed
    const p = scene.add.rectangle(x, y - 2, 2, 2, color).setDepth(1001)
    const landX = Math.floor(x + dx)
    const landY = Math.floor(y + dy + 10)
    scene.tweens.add({
      targets: p,
      x: landX,
      y: landY,
      duration: 300 + localRoll() * 80,
      ease: 'Quad.easeOut',
      onComplete: () => {
        p.setPosition(landX, landY)
        scene.time.delayedCall(200, () => p.destroy())
      },
    })
  }
}

export function spawnCrumbs(scene: Phaser.Scene, x: number, y: number, color: number) {
  spawnCrumbWave(scene, x, y, color)
  scene.time.delayedCall(150, () => spawnCrumbWave(scene, x, y, color))
  scene.time.delayedCall(300, () => spawnCrumbWave(scene, x, y, color))
  scene.time.delayedCall(450, () => spawnCrumbWave(scene, x, y, color))
}

export function spawnParticles(scene: Phaser.Scene, x: number, y: number, colors: number[], wave = 0) {
  const PARTICLE_COUNT = 12
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const angle = (Math.PI / 6) + localRoll() * (Math.PI * 2 / 3)
    const speed = 12 + localRoll() * 10 + wave * 3
    const dx = Math.cos(angle) * speed
    const dy = -Math.sin(angle) * speed
    const color = colors[Math.floor(localRoll() * colors.length)]
    const p = scene.add.rectangle(x, y - 4, 3, 3, color).setDepth(4)
    const landX = Math.floor(x + dx)
    const landY = Math.floor(y + dy + 12)
    scene.tweens.add({
      targets: p,
      x: landX,
      y: landY,
      duration: 400 + localRoll() * 100,
      ease: 'Quad.easeOut',
      onComplete: () => {
        p.setPosition(landX, landY)
        scene.time.delayedCall(300, () => p.destroy())
      },
    })
  }
}

export const BULLET_SPEED = 720
const BULLET_DEPTH = 50000

export const BULLET_DAMAGE = 5
export const BULLET_HIT_RADIUS = 24

export const BULLET_RANGE = 900
export const PLAYER_IFRAME_MS = 1000
export const OVERWORLD_BULLET_W = 8
export const OVERWORLD_BULLET_H = 3
export const INTERIOR_BULLET_W = 9
export const INTERIOR_BULLET_H = 4

export interface Bullet {
  id: EntityId
  x: number
  y: number
  vx: number
  vy: number
  owner: PeerId | null
  space: string | null
  travelled: number
}

export const ENEMY_KNOCKBACK = 250
export const ENEMY_KNOCKBACK_MS = 200
export const ENEMY_HURT_MS = 400
export const ENEMY_DEATH_MS = 200
export const ENEMY_HOP_H = 8
export const CHOP_COOLDOWN_MS = 400
const AXE_MELEE_DAMAGE = 3
const PICK_MELEE_DAMAGE = 1

export function damageEnemy(ref: EnemyRef, amount: number, fromX: number, fromY: number, ignoreInvuln = false, melee = false): boolean {
  const e = ref.enemy
  if (e.dying) return false
  if (!ignoreInvuln && state.gameTime < e.hurtUntil) return false
  e.health -= amount
  e.hurtUntil = state.gameTime + ENEMY_HURT_MS
  let kx = e.x - fromX
  let ky = e.y - fromY
  const len = Math.sqrt(kx * kx + ky * ky) || 1
  kx /= len; ky /= len
  const kb = ref.kind === 'bandit' ? BANDIT_KNOCKBACK : ENEMY_KNOCKBACK
  const kbMs = ref.kind === 'bandit' ? BANDIT_KNOCKBACK_MS : ENEMY_KNOCKBACK_MS
  if (ref.kind === 'bandit') {
    const bandit = e as Bandit
    bandit.active = true
    bandit.returningHome = false
  }
  e.vx = kx * kb
  e.vy = ky * kb
  e.knockbackUntil = state.gameTime + kbMs
  if (e.health <= 0) {
    e.dying = true
    e.hurtUntil = state.gameTime + ENEMY_DEATH_MS
  } else if (melee && ref.kind === 'bandit') {
    startBanditRetreat(e as Bandit, fromX, fromY, state.gameTime)
  }
  return true
}

export function knockbackHop(knockbackUntil: number): number {
  if (state.gameTime >= knockbackUntil) return 0
  const t = 1 - (knockbackUntil - state.gameTime) / ENEMY_KNOCKBACK_MS
  return Math.sin(t * Math.PI) * ENEMY_HOP_H
}

export function meleeDamage(def: ItemDef | null | undefined): number {
  if (def?.combat == null) return 0
  if (def.chopping != null) return AXE_MELEE_DAMAGE
  if (def.mining != null) return PICK_MELEE_DAMAGE
  return 0
}

export const GRAVE_SPRITE = 'grave_cross'
export const GRAVE_SCALE = 2
const GRAVE_HEADER = 'Grave'
const GRAVE_SPACING = 96
const GRAVE_RING_STEPS = 8

function graveSpotFree(x: number, y: number): boolean {
  return state.graves.every(t => (t.x - x) ** 2 + (t.y - y) ** 2 >= GRAVE_SPACING * GRAVE_SPACING)
}

export function placeGrave(x: number, y: number, name: string): { x: number; y: number } {
  let gx = Math.round(x)
  let gy = Math.round(y)
  for (let ring = 1; !graveSpotFree(gx, gy); ring++) {
    for (let i = 0; i < GRAVE_RING_STEPS; i++) {
      const a = (i / GRAVE_RING_STEPS) * Math.PI * 2
      gx = Math.round(x + Math.cos(a) * ring * GRAVE_SPACING)
      gy = Math.round(y + Math.sin(a) * ring * GRAVE_SPACING)
      if (graveSpotFree(gx, gy)) break
    }
  }
  state.graves.push({ x: gx, y: gy, header: GRAVE_HEADER, text: `Here lies ${name}\n${formatGameTime(state.gameTime)}`, sprite: GRAVE_SPRITE })
  return { x: gx, y: gy }
}

export const RETICLE_SCALE = 3

export interface GunReticle {
  sprite: string
  scale: number
  bullets?: string
  spinSince?: number
}
function heldGun(p: PlayerState): { stack: ItemStack; def: ItemDef; spread: number; ammoItem: ItemType | undefined } | null {
  const stack = p.inventory[p.selectedInventorySlot]
  if (!stack) return null
  const def = ITEMS[stack.type]
  if (def.gunSpread == null) return null
  if (p.selectedInventorySlot !== p.lastGunSlot) {
    p.lastFireAt = 0
    p.gunFullReloadUntil = 0
    p.pendingReloadAmount = 0
    p.lastGunSlot = p.selectedInventorySlot
  }
  return { stack, def, spread: def.gunSpread, ammoItem: GUN_AMMO_ITEM[stack.type] }
}

function loadedRounds(stack: ItemStack, def: ItemDef): number {
  return stack.loaded ?? def.gunAmmo ?? 0
}

export function gunReticle(p: PlayerState): GunReticle | null {
  const g = heldGun(p)
  if (!g) return null
  if (state.gameTime < p.gunFullReloadUntil) {
    const spinSince = p.gunFullReloadUntil - (g.def.gunFullReloadMs ?? 0)
    return { sprite: HOURGLASS_SPRITE, scale: HOURGLASS_SCALE, bullets: 'bullets_0', spinSince }
  }
  const sprite = state.gameTime - p.lastFireAt < (g.def.gunReloadMs ?? 0) ? 'crosshair_empty' : 'crosshair'
  if (g.def.gunAmmo == null) return { sprite, scale: RETICLE_SCALE }
  return { sprite, scale: RETICLE_SCALE, bullets: `bullets_${loadedRounds(g.stack, g.def)}` }
}

export function fireGun(peerId: PeerId, p: PlayerState, tx: number, ty: number): boolean {
  const g = heldGun(p)
  if (!g) return false
  const { stack, def, spread } = g
  if (state.gameTime < p.gunFullReloadUntil) return false
  if (state.gameTime - p.lastFireAt < (def.gunReloadMs ?? 0)) return false
  if (def.gunAmmo != null && loadedRounds(stack, def) <= 0) return false

  p.lastFireAt = state.gameTime
  const space = p.interior?.key ?? null
  const px = p.interior ? p.interior.x : p.playerX
  const py = p.interior ? p.interior.y : p.playerY
  let angle = Math.atan2(ty - py, tx - px)
  if (spread > 0) angle += (worldRoll() - 0.5) * spread
  spawnBullet(peerId, space, px, py, angle)
  if (space === null) spookHonsesFromShot(state.honses, px, py, state.gameTime, worldRoll, mountedHonseIds())

  if (def.gunAmmo != null) {
    stack.loaded = loadedRounds(stack, def) - 1
    if (stack.loaded <= 0) startReload(p)
  }
  return true
}

export function startReload(p: PlayerState): boolean {
  if (p.gunFullReloadUntil !== 0) return false
  const g = heldGun(p)
  if (!g || g.def.gunAmmo == null || g.ammoItem == null) return false
  const missing = g.def.gunAmmo - loadedRounds(g.stack, g.def)
  if (missing <= 0) return false
  const owned = p.countItem(g.ammoItem)
  if (owned <= 0) return false
  p.pendingReloadAmount = Math.min(missing, owned)
  p.gunFullReloadUntil = state.gameTime + (g.def.gunFullReloadMs ?? 0)
  return true
}

export function refillIfReloaded(p: PlayerState) {
  if (p.gunFullReloadUntil === 0) return
  if (state.gameTime < p.gunFullReloadUntil) return
  const g = heldGun(p)
  if (g && g.def.gunAmmo != null && g.ammoItem != null) {
    const added = p.consumeItem(g.ammoItem, p.pendingReloadAmount)
    g.stack.loaded = Math.min(g.def.gunAmmo, loadedRounds(g.stack, g.def) + added)
  }
  p.gunFullReloadUntil = 0
  p.pendingReloadAmount = 0
}

function spawnBullet(owner: PeerId | null, space: string | null, x: number, y: number, angle: number) {
  sharedState.bullets.push({
    id: sharedState.allocateId(),
    x,
    y,
    vx: Math.cos(angle) * BULLET_SPEED,
    vy: Math.sin(angle) * BULLET_SPEED,
    owner,
    space,
    travelled: 0,
  })
}

export function fireHostile(space: string | null, x: number, y: number, dirX: number, dirY: number) {
  spawnBullet(null, space, x, y, Math.atan2(dirY, dirX) + (worldRoll() - 0.5) * BANDIT_SPREAD)
}

export function bulletsIn(space: string | null): Bullet[] {
  return sharedState.bullets.filter(b => b.space === space)
}

export function advanceBullets(space: string | null, dt: number) {
  const sec = dt / 1000
  for (const b of sharedState.bullets) {
    if (b.space !== space) continue
    b.x += b.vx * sec
    b.y += b.vy * sec
    b.travelled += BULLET_SPEED * sec
  }
}

export function stepBullets(space: string | null, dt: number, onHit: (b: Bullet) => boolean) {
  const sec = dt / 1000
  const list = sharedState.bullets
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i]
    if (b.space !== space) continue
    b.x += b.vx * sec
    b.y += b.vy * sec
    b.travelled += BULLET_SPEED * sec
    if (onHit(b) || b.travelled > BULLET_RANGE) list.splice(i, 1)
  }
}

export function playerHitBy(b: Bullet): PeerId | null {
  const hitSq = BULLET_HIT_RADIUS * BULLET_HIT_RADIUS
  for (const t of aiTargets(b.space ?? undefined)) {
    const dx = b.x - t.x
    const dy = b.y - t.y
    if (dx * dx + dy * dy <= hitSq) return t.peerId
  }
  return null
}

export function createBulletSprite(scene: Phaser.Scene, b: Bullet, w: number, h: number, outline: number | null): Phaser.GameObjects.Sprite {
  const sprite = scene.add.sprite(b.x, b.y, 'bullet')
    .setDepth(BULLET_DEPTH)
    .setRotation(Math.atan2(b.vy, b.vx))
    .setDisplaySize(w, h)
  if (outline !== null) outlineIcon(sprite, outline)
  return sprite
}
