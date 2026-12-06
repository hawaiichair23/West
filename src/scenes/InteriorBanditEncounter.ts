import Phaser from 'phaser'
import { COLORS } from '../colors'
import { state } from '../game/state'
import { sharedState } from '../game/sharedState'
import { submitIntent } from '../game/intents'
import { BanditController } from '../world/banditController'
import { MANACLED_INTERACT_RANGE, type Bandit } from '../world/bandit'
import { worldRoll } from '../game/rng'
import { isSimulating } from '../game/net/session'
import { bulletsIn, fireHostile } from '../game/combat'
import { INTERIOR_MANACLE_ICON_DY, INTERIOR_MANACLE_ICON_SCALE, INTERIOR_PLAYER_SCALE } from '../game/interiors'
import type { ItemType } from '../items/types'

const BANDIT_SPAWN_CHANCE = 0.06
const BANDIT_CORNER_INSET = 10
const BANDIT_WAKE_DELAY_MS = 1500
const MENU_PROMPT_DY = 24
const BODY_PROMPT_TOP = 12
const MANACLED_PROMPT_TOP = 24

export interface RoomBanditDeps {
  scene: Phaser.Scene
  stateKey: string
  banditFree: boolean
  collidesAt: (px: number, py: number) => boolean
  floorBounds: { left: number; top: number; right: number; bottom: number }
  dropItem: (x: number, y: number, type: ItemType, count: number) => void
}

export function createRoomBandits(deps: RoomBanditDeps): BanditController {
  const banditCtrl = new BanditController({
    scene: deps.scene,
    interiorKey: deps.stateKey,
    collidesAt: deps.collidesAt,
    blocksLineOfSight: () => false,
    fireHostile: (bx, by, dirX, dirY) => fireHostile(deps.stateKey, bx, by, dirX, dirY),
    getPlayerBullets: () => bulletsIn(deps.stateKey).filter(b => b.owner !== null),
    getTetherAnchor: () => null,
    ignoreRange: true,
    banditSpriteScale: INTERIOR_PLAYER_SCALE,
    manacleOutlineColor: COLORS.worldBg,
    banditOutlineColor: COLORS.black,
    manacleIconScale: INTERIOR_MANACLE_ICON_SCALE,
    manacleIconDY: INTERIOR_MANACLE_ICON_DY,
    onBanditKilled: (body, wasManacled) => {
      if (wasManacled) deps.dropItem(body.x, body.y, 'manacles', 1)
    },
  })

  if (isSimulating() && !state.interiorBanditRolled[deps.stateKey]) {
    state.interiorBanditRolled[deps.stateKey] = true
    if (!deps.banditFree && sharedState.enemiesEnabled() && worldRoll() < BANDIT_SPAWN_CHANCE) {
      const fb = deps.floorBounds
      const corners = [
        { x: fb.left + BANDIT_CORNER_INSET, y: fb.top + BANDIT_CORNER_INSET },
        { x: fb.right - BANDIT_CORNER_INSET, y: fb.top + BANDIT_CORNER_INSET },
        { x: fb.left + BANDIT_CORNER_INSET, y: fb.bottom - BANDIT_CORNER_INSET },
        { x: fb.right - BANDIT_CORNER_INSET, y: fb.bottom - BANDIT_CORNER_INSET },
      ]
      const corner = corners[Math.floor(worldRoll() * corners.length)]
      const ba = banditCtrl.spawnBandit(corner.x, corner.y)
      ba.active = true
      ba.wakeDelayUntil = state.gameTime + BANDIT_WAKE_DELAY_MS
    }
  } else {
    banditCtrl.rehydrateSprites()
    for (const ba of banditCtrl.scopedBandits()) {
      if (!ba.manacled && !ba.dying) ba.wakeDelayUntil = state.gameTime + BANDIT_WAKE_DELAY_MS
    }
  }
  return banditCtrl
}

export interface BanditPresenceHooks {
  playerPos: () => { x: number; y: number }
  clickInterceptors: Array<(wx: number, wy: number, pointer: Phaser.Input.Pointer) => boolean>
  ePromptScanners: Array<(px: number, py: number) => { x: number; y: number; topOffset: number; distSq: number } | null>
  eKeyInterceptors: Array<(px: number, py: number) => boolean>
}

export function attachBanditPresence(scene: Phaser.Scene, banditCtrl: BanditController, hooks: BanditPresenceHooks) {
  hooks.clickInterceptors.push((wx, wy) => {
    if (submitIntent({ kind: 'manacle', x: wx, y: wy })) return true
    const pp = hooks.playerPos()
    if (banditCtrl.openNearestBody(pp.x, pp.y)) return true
    const ba = banditCtrl.manacledAt(wx, wy)
    if (!ba) return false
    if (distSq(ba, pp.x, pp.y) <= MANACLED_INTERACT_RANGE * MANACLED_INTERACT_RANGE) openManacledMenu(scene, banditCtrl, ba)
    return true
  })

  hooks.ePromptScanners.push((px, py) => {
    const body = banditCtrl.nearestLootableBody(px, py)
    if (body) return { x: body.x, y: body.y, topOffset: BODY_PROMPT_TOP, distSq: distSq(body, px, py) }
    const ba = banditCtrl.nearestManacled(px, py)
    if (ba) return { x: ba.x, y: ba.y, topOffset: MANACLED_PROMPT_TOP, distSq: distSq(ba, px, py) }
    return null
  })

  hooks.eKeyInterceptors.push((px, py) => {
    if (submitIntent({ kind: 'put-down-bandit' })) return true
    if (banditCtrl.openNearestBody(px, py)) return true
    const ba = banditCtrl.nearestManacled(px, py)
    if (!ba) return false
    openManacledMenu(scene, banditCtrl, ba)
    return true
  })
}

function openManacledMenu(scene: Phaser.Scene, banditCtrl: BanditController, ba: Bandit) {
  const cam = scene.cameras.main
  scene.registry.events.emit('open-interact-menu', banditCtrl.manacledMenuOptions(ba.id), ba.x - cam.scrollX, ba.y - MENU_PROMPT_DY - cam.scrollY)
}

function distSq(p: { x: number; y: number }, px: number, py: number): number {
  const dx = p.x - px
  const dy = p.y - py
  return dx * dx + dy * dy
}
