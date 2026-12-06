import Phaser from 'phaser'
import { COLORS } from '../colors'
import { BANDIT_BULLET_DAMAGE } from '../world/bandit'
import { CarriedBanditView } from '../world/carriedBanditView'
import { state, PLAYER_DEPTH_DY, CHEST_SLOTS } from '../game/state'
import { ITEMS, type ItemType, type ItemStack } from '../items/types'
import { getLocalPlayer, getPlayer, LOCAL_PEER_ID, playerTexture, type PeerId } from '../game/playerState'
import { submitIntent } from '../game/intents'
import { aiTargets } from '../game/aiTargets'
import { interiorLayout, INTERIOR_SCALE, INTERIOR_SPEED_BONUS, INTERIOR_DECOR_SCALE_MULT, INTERIOR_CONTAINER_SCALE_MULT, INTERIOR_PLAYER_SCALE, INTERIOR_MANACLE_ICON_DY, INTERIOR_MANACLE_ICON_SCALE } from '../game/interiors'
import { UI } from './UI'
import { worldRoll } from '../game/rng'
import { grabHover } from '../ui/hover'
import { outlineIcon } from '../ui/iconOutline'
import { type WorldContext, type ClickHandlers, TOOL_RANGE, CRATE_RANGE, dispatchClick, resolveAction } from '../game/ItemActionController'
import { spawnCrumbs, PLAYER_IFRAME_MS, INTERIOR_BULLET_W, INTERIOR_BULLET_H, bulletsIn, createBulletSprite, gunReticle, playerHitBy, stepBullets, advanceBullets, type Bullet } from '../game/combat'
import { sharedState } from '../game/sharedState'
import { isSimulating } from '../game/net/session'
import { KeyedViews } from '../world/keyedViews'
import { RemotePlayerViews } from '../world/remotePlayerViews'
import { RopeController } from '../world/ropeController'
import { dampenLeash, isNearTiedRope, isRopeAttached } from '../world/ropes'
import { CrateController, CRATE_HIT_RADIUS, findCrateAt } from '../world/crateController'
import { DroppedItemController } from '../world/droppedItems'
import { PlacedDecorController } from '../world/placedDecor'
import type { BanditController } from '../world/banditController'
import { attachBanditPresence, createRoomBandits } from './InteriorBanditEncounter'

export interface RoomNpc {
  id: string
  sprite: string
  x: number
  y: number
  scale?: number
  faceLeft?: boolean
}

export interface RoomConfig {
  stateKey: string
  floorColor: number
  wallColor: number
  floorTexture?: string
  floorTextureScale?: number
  doorSide?: 'top' | 'bottom' | 'left' | 'right'
  crateSpawnChance?: number
  crateContents?: () => ItemStack[]
  cratePos?: { x: number; y: number }
  crateItem?: ItemType
  carpet?: boolean
  wallTrim?: boolean
  wallTrimVariant?: 'default' | 'mission'
  brickTrim?: boolean
  floorBorder?: boolean
  npcs?: RoomNpc[]
  bandits?: { banditFree: boolean }
}

export interface PresenceOptions {
  npcInteractions: Record<string, () => void>
  onExit: () => void
}

export interface Presence {
  ctx: WorldContext
  camera: Phaser.Cameras.Scene2D.Camera
  update: (dt: number) => void
  hurtBlink: () => void
  onCratePointerDown: (p: Phaser.Input.Pointer) => void
  setCrateHovered: (hovered: boolean) => void
  detach: () => void
}

export interface Room {
  update: (dt: number) => void
  attachPresence: (opts: PresenceOptions) => void
  detachPresence: () => void
  presence: () => Presence | null
  teardown: () => void
}

interface RoomParts {
  scene: Phaser.Scene
  stateKey: string
  floor: { left: number; top: number; right: number; bottom: number; w: number; h: number }
  solids: Array<{ minX: number; maxX: number; minY: number; maxY: number }>
  door: { cx: number; cy: number; halfW: number; halfLen: number }
  playerStart: { x: number; y: number }
  crates: CrateController
  placedDecor: PlacedDecorController
  rope: RopeController
  npcs: Array<{ id: string; sprite: Phaser.GameObjects.Sprite }>
  bandits: BanditController | null
}

const ITEM_SCALE_MULT = 1.2
const INTERIOR_CRATE_DEPTH_OFFSET = 0
const INTERACT_RANGE = 80
const INTERIOR_PLACE_PREVIEW_SCALE = 1.25
const PLAYER_HALF = 5 * INTERIOR_SCALE
const HURT_BLINK_DELAY = 100
const HURT_BLINK_COUNT = 9
const ROOM_ROPE_COLOR = 0x5C3A1A

export function buildRoom(scene: Phaser.Scene, config: RoomConfig): Room {
  const layout = interiorLayout(config.stateKey)
  if (!layout) throw new Error(`No interior layout for ${config.stateKey}`)
  const screenW = scene.cameras.main.width
  const screenH = scene.cameras.main.height
  const wallT = layout.wallThickness
  const doorSide = config.doorSide ?? 'bottom'
  const { left: roomLeft, top: roomTop, right: roomRight, bottom: roomBottom, w: roomOuterW, h: roomOuterH, cx: roomCX, cy: roomCY } = layout.room
  const { left: floorLeft, top: floorTop, right: floorRight, bottom: floorBottom, w: floorW, h: floorH } = layout.floor
  const boundsW = Math.max(screenW, layout.worldW)
  const boundsH = Math.max(screenH, layout.worldH)
  scene.cameras.main.setBounds(roomCX - boundsW / 2, roomCY - boundsH / 2, boundsW, boundsH)

  scene.add.rectangle(roomCX, roomCY, boundsW, boundsH, 0x000000).setDepth(-50)

  scene.add.rectangle(roomCX, roomCY, roomOuterW, roomOuterH, config.wallColor).setDepth(-40)

  if (config.floorTexture && scene.textures.exists(config.floorTexture)) {
    const tile = scene.add.tileSprite(floorLeft + floorW / 2, floorTop + floorH / 2, floorW, floorH, config.floorTexture).setDepth(-30)
    const ts = config.floorTextureScale ?? 2
    tile.setTileScale(ts, ts)
  } else {
    scene.add.rectangle(floorLeft + floorW / 2, floorTop + floorH / 2, floorW, floorH, config.floorColor).setDepth(-30)
  }

  if (config.brickTrim && scene.textures.exists('brick_row')) {
    const brickPx = 10
    const brickScale = 3
    const brickT = brickPx * brickScale
    scene.add.tileSprite(floorLeft + floorW / 2, floorTop + brickT / 2, floorW, brickT, 'brick_row').setTileScale(brickScale, brickScale).setDepth(-27)
    scene.add.tileSprite(floorLeft + floorW / 2, floorBottom - brickT / 2, floorW, brickT, 'brick_row').setTileScale(brickScale, brickScale).setDepth(-27)
    scene.add.tileSprite(floorLeft + brickT / 2, floorTop + floorH / 2, floorH, brickT, 'brick_row').setTileScale(brickScale, brickScale).setDepth(-27).setAngle(90)
    scene.add.tileSprite(floorRight - brickT / 2, floorTop + floorH / 2, floorH, brickT, 'brick_row').setTileScale(brickScale, brickScale).setDepth(-27).setAngle(-90)
  }

  const trimKey = config.wallTrimVariant === 'mission' ? 'wall_trim_mission' : 'wall_trim'
  const trimCornerKey = config.wallTrimVariant === 'mission' ? 'wall_trim_mission_corner' : 'wall_trim_corner'
  if ((config.wallTrim ?? true) && scene.textures.exists(trimKey)) {
    const trimPx = 7
    const trimScale = 2
    const trimT = trimPx * trimScale
    scene.add.tileSprite(roomCX, roomTop + trimT / 2, roomOuterW, trimT, trimKey).setTileScale(trimScale, trimScale).setDepth(-38).setFlipY(true)
    scene.add.tileSprite(roomCX, roomBottom - trimT / 2, roomOuterW, trimT, trimKey).setTileScale(trimScale, trimScale).setDepth(-38)
    scene.add.tileSprite(roomLeft + trimT / 2, roomCY, roomOuterH, trimT, trimKey).setTileScale(trimScale, trimScale).setDepth(-38).setAngle(90)
    scene.add.tileSprite(roomRight - trimT / 2, roomCY, roomOuterH, trimT, trimKey).setTileScale(trimScale, trimScale).setDepth(-38).setAngle(-90)
    if (scene.textures.exists(trimCornerKey)) {
      scene.add.image(roomLeft + trimT / 2, roomTop + trimT / 2, trimCornerKey).setScale(trimScale).setDepth(-37)
      scene.add.image(roomRight - trimT / 2, roomTop + trimT / 2, trimCornerKey).setScale(trimScale).setDepth(-37).setAngle(90)
      scene.add.image(roomRight - trimT / 2, roomBottom - trimT / 2, trimCornerKey).setScale(trimScale).setDepth(-37).setAngle(180)
      scene.add.image(roomLeft + trimT / 2, roomBottom - trimT / 2, trimCornerKey).setScale(trimScale).setDepth(-37).setAngle(-90)
    }
  }

  {
    const seamT = 4
    const seamOuter = seamT
    const seamInset = 30
    const boxLeft = floorLeft + seamInset
    const boxTop = floorTop + seamInset
    const boxRight = floorRight - seamInset
    const boxBottom = floorBottom - seamInset
    const boxW = boxRight - boxLeft
    const boxH = boxBottom - boxTop
    const seamG = scene.add.graphics().setDepth(-26)
    seamG.fillStyle(0x3a1c10, 1)
    seamG.fillRect(boxLeft, boxTop, boxW, seamOuter)
    seamG.fillRect(boxLeft, boxBottom - seamOuter, boxW, seamOuter)
    seamG.fillRect(boxLeft, boxTop, seamOuter, boxH)
    seamG.fillRect(boxRight - seamOuter, boxTop, seamOuter, boxH)
  }

  if ((config.floorBorder ?? true) && scene.textures.exists('floor_border')) {
    const borderPx = 16
    const borderScale = 2
    const stripT = borderPx * borderScale
    scene.add.tileSprite(floorLeft + floorW / 2, floorTop + stripT / 2, floorW, stripT, 'floor_border').setTileScale(borderScale, borderScale).setDepth(-28)
    scene.add.tileSprite(floorLeft + floorW / 2, floorBottom - stripT / 2, floorW, stripT, 'floor_border').setTileScale(borderScale, borderScale).setDepth(-28)
    scene.add.tileSprite(floorLeft + stripT / 2, floorTop + floorH / 2, floorH, stripT, 'floor_border').setTileScale(borderScale, borderScale).setDepth(-28).setAngle(90)
    scene.add.tileSprite(floorRight - stripT / 2, floorTop + floorH / 2, floorH, stripT, 'floor_border').setTileScale(borderScale, borderScale).setDepth(-28).setAngle(90)
    if (scene.textures.exists('floor_corner')) {
      scene.add.image(floorLeft + stripT / 2, floorTop + stripT / 2, 'floor_corner').setScale(borderScale).setDepth(-27)
      scene.add.image(floorRight - stripT / 2, floorTop + stripT / 2, 'floor_corner').setScale(borderScale).setDepth(-27).setAngle(90)
      scene.add.image(floorRight - stripT / 2, floorBottom - stripT / 2, 'floor_corner').setScale(borderScale).setDepth(-27).setAngle(180)
      scene.add.image(floorLeft + stripT / 2, floorBottom - stripT / 2, 'floor_corner').setScale(borderScale).setDepth(-27).setAngle(270)
    }
  }

  const solidObstacles = layout.solids
  if (scene.textures.exists('pew')) {
    for (const pew of layout.pews) {
      scene.add.image(pew.x, pew.y, 'pew').setScale(layout.pewScale).setDepth(pew.y).setTint(0xd8d8d8)
    }
  }

  const npcSprites: Array<{ id: string; sprite: Phaser.GameObjects.Sprite }> = []
  if (config.npcs) {
    for (const n of config.npcs) {
      const wx = floorLeft + n.x * floorW
      const wy = floorTop + n.y * floorH
      const spr = scene.add.sprite(wx, wy, n.sprite).setScale(n.scale ?? INTERIOR_PLAYER_SCALE).setDepth(wy)
      if (n.faceLeft) spr.setFlipX(true)
      outlineIcon(spr, COLORS.black)
      npcSprites.push({ id: n.id, sprite: spr })
    }
  }

  if (layout.pews.length > 0) {
    const shaftCount = 3
    const shaftW = 180
    const shaftLen = floorW * 0.35

    const usableH = floorH - 200
    const spacingY = usableH / shaftCount
    const startY = floorTop + 140 + spacingY / 2
    for (let i = 0; i < shaftCount; i++) {
      const cy = startY + i * spacingY
      if (scene.textures.exists('window')) {
        scene.add.image(roomRight - wallT / 2, cy - shaftW / 2 + 50, 'window').setScale(4).setDepth(2100)
      }
      const g = scene.add.graphics().setDepth(2000).setBlendMode(Phaser.BlendModes.ADD)
      g.fillStyle(0xfff4c8, 0.35)
      const x0 = roomRight
      const x1 = floorRight - shaftLen
      const yTop = cy - shaftW / 2
      const yBot = cy + shaftW / 2
      const topCap = shaftW * 0.3
      g.beginPath()
      g.moveTo(x0-14, yTop+5)
      g.lineTo(x0-14, yTop + 65)
      g.lineTo(x0 - 120, yBot)
      g.lineTo(x1, yBot)
      g.lineTo(x1, yBot - topCap)
      g.closePath()
      g.fillPath()

      if (!scene.textures.exists('dust_mote')) {
        const tex = scene.textures.createCanvas('dust_mote', 2, 2)
        if (tex) {
          const ctx = tex.getContext()
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, 2, 2)
          tex.refresh()
        }
      }
      scene.add.particles(0, 0, 'dust_mote', {
        x: { min: x1, max: x0 },
        y: { min: yTop, max: yBot },
        lifespan: 3200,
        speedY: { min: 6, max: 14 },
        speedX: { min: -4, max: 4 },
        scale: { start: 1.5, end: 0.4 },
        alpha: { start: 0.35, end: 0 },
        frequency: 220,
        tint: 0xfff4c8,
        blendMode: Phaser.BlendModes.ADD,
      }).setDepth(2001)
    }
  }

  if (config.carpet && scene.textures.exists('carpet')) {
    const carpetScale = 3
    const carpetSpriteW = 19
    const carpetW = carpetSpriteW * carpetScale
    if (doorSide === 'top' || doorSide === 'bottom') {
      scene.add.tileSprite(floorLeft + floorW / 2, floorTop + floorH / 2, carpetW, floorH, 'carpet').setTileScale(carpetScale, carpetScale).setDepth(-29)
    } else {
      scene.add.tileSprite(floorLeft + floorW / 2, floorTop + floorH / 2, floorW, carpetW, 'carpet').setTileScale(carpetScale, carpetScale).setDepth(-29).setAngle(90)
    }
  }

  if (config.wallTrim ?? true) {
    const cornerShade = 0x624636
    const pxSize = 4
    const cornerG = scene.add.graphics().setDepth(-25)
    cornerG.fillStyle(cornerShade, 1)
    const inset = 5
    const cornerLen = wallT - inset
    for (let d = 0; d < cornerLen; d += pxSize) {
      const dx = inset + d
      const dy = inset + d
      cornerG.fillRect(roomLeft + dx, roomTop + dy, pxSize, pxSize)
      cornerG.fillRect(roomRight - dx - pxSize, roomTop + dy, pxSize, pxSize)
      cornerG.fillRect(roomLeft + dx, roomBottom - dy - pxSize, pxSize, pxSize)
      cornerG.fillRect(roomRight - dx - pxSize, roomBottom - dy - pxSize, pxSize, pxSize)
    }
  }

  const doorScale = 4
  const doorSpriteW = 26
  const doorSpriteH = 19
  const doorHalfW = (doorSpriteW * doorScale) / 2
  const doorHalfLen = (doorSpriteH * doorScale) / 2
  const doorTrimOffset = 14
  let doorCX = 0
  let doorCY = 0
  const doorTint = config.wallTrimVariant === 'mission' ? 0xd4c8b0 : 0xffffff
  if (doorSide === 'bottom') {
    doorCX = roomCX
    doorCY = roomBottom - doorHalfLen - doorTrimOffset
    scene.add.image(doorCX, doorCY, 'door').setScale(doorScale).setDepth(-33).setAngle(180).setTint(doorTint)
  } else if (doorSide === 'top') {
    doorCX = roomCX
    doorCY = roomTop + doorHalfLen + doorTrimOffset
    scene.add.image(doorCX, doorCY, 'door').setScale(doorScale).setDepth(-33).setTint(doorTint)
  } else if (doorSide === 'left') {
    doorCX = roomLeft + doorHalfLen + doorTrimOffset
    doorCY = roomCY
    scene.add.image(doorCX, doorCY, 'door').setScale(doorScale).setDepth(-33).setAngle(-90).setTint(doorTint)
  } else if (doorSide === 'right') {
    doorCX = roomRight - doorHalfLen - doorTrimOffset
    doorCY = roomCY
    scene.add.image(doorCX, doorCY, 'door').setScale(doorScale).setDepth(-33).setAngle(90).setTint(doorTint)
  }

  const { toWorld, toStored } = layout
  if (state.walkableInteriors[config.stateKey] === undefined) state.walkableInteriors[config.stateKey] = []
  const drops = new DroppedItemController({
    scene,
    items: state.walkableInteriors[config.stateKey],
    toWorld,
    toStored,
    scaleMult: ITEM_SCALE_MULT,
    outlineColor: COLORS.white,
  })
  if (state.interiorDecor[config.stateKey] === undefined) state.interiorDecor[config.stateKey] = []
  const placedDecor = new PlacedDecorController({
    scene,
    items: state.interiorDecor[config.stateKey],
    toWorld,
    toStored,
    scaleMult: INTERIOR_DECOR_SCALE_MULT,
    outlineColor: COLORS.white,
    onDestroyed: (x, y, type) => drops.drop(x, y, { type, count: 1 }),
  })

  let presence: Presence | null = null
  const crates = new CrateController({
    scene,
    interiorKey: config.stateKey,
    scaleMult: INTERIOR_CONTAINER_SCALE_MULT,
    massMult: INTERIOR_SCALE * INTERIOR_CONTAINER_SCALE_MULT,
    depthOffset: INTERIOR_CRATE_DEPTH_OFFSET,
    outlineColor: COLORS.white,
    onPointerDown: (_crate, p) => presence?.onCratePointerDown(p),
    onPointerOver: () => presence?.setCrateHovered(true),
    onPointerOut: () => presence?.setCrateHovered(false),
    dropStack: (x, y, stack, flyFromX) => drops.drop(x, y, stack, flyFromX),
  })

  if (isSimulating() && !state.interiorCrateRolled[config.stateKey]) {
    const chance = config.crateSpawnChance ?? 1
    if (config.crateContents !== undefined && worldRoll() < chance) {
      const contents: (ItemStack | null)[] = Array.from({ length: CHEST_SLOTS }, () => null)
      config.crateContents().forEach((stack, i) => {
        if (i < CHEST_SLOTS) contents[i] = stack
      })
      const pos = config.cratePos ?? { x: 0.5, y: 0.5 }
      const cx = Math.round(floorLeft + floorW * pos.x)
      const cy = Math.round(floorTop + floorH * pos.y)
      const crateItem = (config.crateItem ?? 'chest') as ItemType
      crates.place(cx, cy, crateItem, contents, true)
    }
    state.interiorCrateRolled[config.stateKey] = true
  }

  const spawnInset = doorHalfLen + PLAYER_HALF + 4
  const floorCX = floorLeft + floorW / 2
  const floorCY = floorTop + floorH / 2
  const playerStart = {
    x: doorSide === 'left' ? floorLeft + spawnInset
      : doorSide === 'right' ? floorRight - spawnInset
      : floorCX,
    y: doorSide === 'top' ? floorTop + spawnInset
      : doorSide === 'bottom' ? floorBottom - spawnInset
      : floorCY,
  }

  const bulletViews = new KeyedViews<Bullet, Phaser.GameObjects.Sprite>(
    b => String(b.id),
    b => createBulletSprite(scene, b, INTERIOR_BULLET_W, INTERIOR_BULLET_H, COLORS.white),
    s => s.destroy(),
    (s, b) => s.setPosition(b.x, b.y),
  )
  const rope = new RopeController(scene, null, config.stateKey, (id) => crates.body(id), ROOM_ROPE_COLOR)

  const bandits = config.bandits
    ? createRoomBandits({
      scene,
      stateKey: config.stateKey,
      banditFree: config.bandits.banditFree,
      collidesAt: layout.collidesAt,
      floorBounds: layout.floor,
      dropItem: (x, y, type, count) => drops.drop(x, y, { type, count }),
    })
    : null

  const damagePlayer = (peerId: PeerId, amount: number): boolean => {
    const p = getPlayer(peerId)
    if (!p) return false
    if (state.gameTime < p.invulnerableUntil) return false
    p.changeHealth(-amount)
    p.invulnerableUntil = state.gameTime + PLAYER_IFRAME_MS
    if (peerId === LOCAL_PEER_ID) presence?.hurtBlink()
    return true
  }

  const pushCrates = (dt: number) => {
    for (const t of aiTargets(config.stateKey)) {
      const p = getPlayer(t.peerId)
      if (!p || (p.moveDirX === 0 && p.moveDirY === 0)) continue
      const step = ((p.moveSpeed() + INTERIOR_SPEED_BONUS) * dt) / 1000
      crates.push(t.x + p.moveDirX * step, t.y + p.moveDirY * step, PLAYER_HALF, p.moveDirX, p.moveDirY)
    }
  }

  const parts: RoomParts = {
    scene,
    stateKey: config.stateKey,
    floor: layout.floor,
    solids: solidObstacles,
    door: { cx: doorCX, cy: doorCY, halfW: doorHalfW, halfLen: doorHalfLen },
    playerStart,
    crates,
    placedDecor,
    rope,
    npcs: npcSprites,
    bandits,
  }

  const update = (dt: number) => {
    const simulating = isSimulating()
    presence?.update(dt)
    if (simulating) pushCrates(dt)
    rope.update()
    if (!simulating) advanceBullets(config.stateKey, dt)
    else stepBullets(config.stateKey, dt, (b) => {
      if (b.x < floorLeft || b.x > floorRight || b.y < floorTop || b.y > floorBottom) return true
      if (b.owner === null) {
        const hit = playerHitBy(b)
        if (hit !== null) {
          damagePlayer(hit, BANDIT_BULLET_DAMAGE)
          return true
        }
      } else if (bandits && bandits.bulletHit(b)) {
        return true
      }
      return crates.blocks(b.x, b.y, 0)
    })
    bulletViews.sync(bulletsIn(config.stateKey))
    drops.sync()

    if (simulating) for (const { body: ccb, w, h } of crates.all()) {
      const chw = w / 2
      const chh = h / 2
      const v = ccb.velocity
      const bx = ccb.position.x
      const by = ccb.position.y
      let nvx = v.x
      let nvy = v.y
      if (bx - chw <= floorLeft && nvx < 0) nvx = 0
      if (bx + chw >= floorRight && nvx > 0) nvx = 0
      if (by - chh <= floorTop && nvy < 0) nvy = 0
      if (by + chh >= floorBottom && nvy > 0) nvy = 0
      if (nvx !== v.x || nvy !== v.y) {
        scene.matter.body.setVelocity(ccb, { x: nvx, y: nvy })
      }
    }

    crates.update()
    placedDecor.sync()
    if (simulating) bandits?.simulate(dt)
    bandits?.sync()
  }

  const detachPresence = () => {
    if (!presence) return
    const p = presence
    presence = null
    p.detach()
  }

  const teardown = () => {
    detachPresence()
    rope.clearAll()
    if (isSimulating()) sharedState.bullets = sharedState.bullets.filter(b => b.space !== config.stateKey)
    bulletViews.sync([])
    crates.destroyAll()
    drops.destroy()
    bandits?.destroy()
  }

  return {
    update,
    attachPresence: (opts) => {
      detachPresence()
      presence = attachPresence(parts, opts)
    },
    detachPresence,
    presence: () => presence,
    teardown,
  }
}

function attachPresence(room: RoomParts, opts: PresenceOptions): Presence {
  const { scene, crates, placedDecor, rope, npcs, bandits } = room
  const { left: floorLeft, top: floorTop, right: floorRight, bottom: floorBottom, w: floorW, h: floorH } = room.floor
  const camera = scene.cameras.main

  const player = scene.add.sprite(room.playerStart.x, room.playerStart.y, playerTexture(getLocalPlayer()))
    .setScale(INTERIOR_PLAYER_SCALE)
    .setDepth(room.playerStart.y + PLAYER_DEPTH_DY * INTERIOR_SCALE)
  outlineIcon(player, COLORS.black)
  const here = { key: room.stateKey, x: room.playerStart.x, y: room.playerStart.y }
  getLocalPlayer().interior = here
  const remotePlayers = new RemotePlayerViews(scene, room.stateKey, {
    scale: INTERIOR_PLAYER_SCALE,
    depthDY: PLAYER_DEPTH_DY * INTERIOR_SCALE,
    outlineColor: COLORS.black,
  })


  const carriedView = new CarriedBanditView(scene, {
    banditScale: INTERIOR_PLAYER_SCALE,
    banditOutlineColor: COLORS.black,
    manacleScale: INTERIOR_MANACLE_ICON_SCALE,
    manacleDY: INTERIOR_MANACLE_ICON_DY,
    manacleOutlineColor: COLORS.worldBg,
  })
  carriedView.sync(player.x, player.y, player.depth)
  const clickInterceptors: Array<(wx: number, wy: number, pointer: Phaser.Input.Pointer) => boolean> = []
  const ePromptScanners: Array<(px: number, py: number) => { x: number; y: number; topOffset: number; distSq: number } | null> = []
  const eKeyInterceptors: Array<(px: number, py: number) => boolean> = []
  camera.setVisible(true)
  camera.startFollow(player, true, 0.15, 0.15)
  rope.setPlayer(player)

  const floor = scene.add.rectangle(floorLeft + floorW / 2, floorTop + floorH / 2, floorW * 3, floorH * 3, 0x000000, 0)
    .setInteractive()
    .setDepth(-10)

  let crateHovered = false
  const interiorHorseGear = { value: 0 }
  const ctx: WorldContext = {
    playerX: () => player.x,
    playerY: () => player.y,
    canDestroyCrate: (wx, wy) => {
      const dx = wx - player.x
      const dy = wy - player.y
      return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findCrateAt(wx, wy, CRATE_HIT_RADIUS, room.stateKey) !== null
    },
    canDestroyDecor: (wx, wy) => {
      const dx = wx - player.x
      const dy = wy - player.y
      return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && placedDecor.nearest(wx, wy) !== null
    },
    canDestroyPost: () => false,
    canDestroyGate: () => false,
    canDestroyPlot: () => false,
    canDestroyPipe: () => false,
    canDestroyWood: () => false,
    canDestroyTrough: () => false,
    canChopTree: () => false,
    canMineRock: () => false,
    canMount: () => null,
    canDismount: () => null,
    canOpenCrate: (wx, wy) => {
      const id = crates.nearest(wx, wy, CRATE_HIT_RADIUS)
      const c = id !== null ? crates.get(id) : undefined
      if (!c) return null
      const pdx = player.x - c.x
      const pdy = player.y - c.y
      return pdx * pdx + pdy * pdy <= CRATE_RANGE * CRATE_RANGE ? c.id : null
    },
    canToggleGate: () => false,
    canTalkToNpc: () => null,
    findPlantableDirtSpot: () => false,
    isNearTiedRope: (wx, wy) => isNearTiedRope(room.stateKey, wx, wy, player.x, player.y, TOOL_RANGE),
    isRopeAttached: () => isRopeAttached(LOCAL_PEER_ID, room.stateKey),
    crateReach: () => TOOL_RANGE,
    placePreviewScale: INTERIOR_PLACE_PREVIEW_SCALE,
    gunReticle: () => gunReticle(getLocalPlayer()),

    get horseGear() { return interiorHorseGear.value },
    set horseGear(v) { interiorHorseGear.value = v },
  }

  let ePrompt: Phaser.GameObjects.Container | null = null

  const eatSelected = (): boolean => {
    const self = getLocalPlayer()
    const selected = self.inventory[self.selectedInventorySlot]
    const def = selected ? ITEMS[selected.type] : null
    if (!submitIntent({ kind: 'eat', slot: self.selectedInventorySlot })) return false
    if (def?.crumbColor != null) spawnCrumbs(scene, player.x, player.y, def.crumbColor)
    return true
  }

  const handlers: ClickHandlers = {
    untieRope: (wx, wy) => submitIntent({ kind: 'untie-rope', x: wx, y: wy }),

    eatFromSlot: eatSelected,
    fireBullet: (tx, ty) => submitIntent({ kind: 'fire', tx, ty }),
    tryDestroyCrate: (wx, wy) => {
      if (!submitIntent({ kind: 'destroy-crate', x: wx, y: wy })) return false
      if (ePrompt) ePrompt.setVisible(false)
      return true
    },
    tryDestroyDecor: (wx, wy) => submitIntent({ kind: 'destroy-decor', x: wx, y: wy }),
    tryDestroyPost: () => false,
    tryDestroyGate: () => false,
    tryDestroyPlot: () => false,
    tryDestroyPipe: () => false,
    tryDestroyWood: () => false,
    tryDestroyTrough: () => false,
    tryChop: () => false,
    tryMine: () => false,
    tryDig: () => false,
    tryToggleGate: () => false,
    tryPlantSapling: () => false,
    tryPlaceDeed: () => false,
    tryToolGeneric: () => false,
    startPostDrag: () => false,
    tryPlacePlank: () => false,
    startTroughDrag: () => false,
    startGateDrag: () => false,
    cycleHorseGear: () => false,
    tryMount: () => false,
    tryDismount: () => false,

    tryAxeEnemy: (wx, wy) => submitIntent({ kind: 'melee', x: wx, y: wy }),
    tryPlaceCrate: (wx, wy) => submitIntent({ kind: 'place-crate', x: wx, y: wy }),
    tryPlaceDecor: (wx, wy) => submitIntent({ kind: 'place-decor', x: wx, y: wy }),
    tryOpenCrate: (targetId) => {
      const ui = scene.scene.get('UI') as UI
      if (ui.isCrateOpen()) return false
      scene.registry.events.emit('open-crate', targetId)
      return true
    },
    throwRope: (tx, ty) => submitIntent({ kind: 'throw-rope', tx, ty }),
  }

  floor.on('pointerdown', (p: Phaser.Input.Pointer) => {
    const ui = scene.scene.get('UI') as UI
    const drag = ui.getDragController()

    if (drag && drag.isHolding()) {
      if (p.rightButtonDown() || ui.isPointerOverInventory(p.x, p.y)) return
      const wp = camera.getWorldPoint(p.x, p.y)
      submitIntent({ kind: 'cursor-to-world', x: wp.x, y: wp.y })
      return
    }

    if (p.rightButtonDown()) {
      eatSelected()
      return
    }

    const wp = camera.getWorldPoint(p.x, p.y)
    for (const intercept of clickInterceptors) {
      if (intercept(wp.x, wp.y, p)) return
    }
    const action = resolveAction(ctx, wp.x, wp.y, false)
    dispatchClick(handlers, action, wp.x, wp.y)
  })

  const keyboard = scene.input.keyboard!
  const wasd = keyboard.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>
  const arrows = keyboard.createCursorKeys()
  const eKey = keyboard.addKey('E')
  const rKey = keyboard.addKey('R')

  {
    const E_SIZE = 20
    const shadow = scene.add.bitmapText(1.5, 1.5, 'main', 'E', E_SIZE).setOrigin(0.5, 1)
      .setTint(0x303030).setBlendMode(Phaser.BlendModes.MULTIPLY)
    const main = scene.add.bitmapText(0, 0, 'main', 'E', E_SIZE).setOrigin(0.5, 1)
      .setTint(COLORS.uiText)
    ePrompt = scene.add.container(0, 0, [shadow, main]).setDepth(100000).setVisible(false)
  }

  if (bandits) {
    attachBanditPresence(scene, bandits, {
      playerPos: () => ({ x: player.x, y: player.y }),
      clickInterceptors,
      ePromptScanners,
      eKeyInterceptors,
    })
  }

  let blinkEvent: Phaser.Time.TimerEvent | null = null
  const hurtBlink = () => {
    if (blinkEvent) blinkEvent.remove(false)
    player.setTexture('player_hurt')
    player.setVisible(false)
    const event = scene.time.addEvent({
      delay: HURT_BLINK_DELAY,
      repeat: HURT_BLINK_COUNT,
      callback: () => {
        if (event.repeatCount === 0) {
          player.setVisible(true)
          player.setTexture(playerTexture(getLocalPlayer()))
          blinkEvent = null
        } else {
          player.setVisible(!player.visible)
        }
      },
    })
    blinkEvent = event
  }

  const update = (dt: number) => {
    remotePlayers.sync()
    const self = getLocalPlayer()
    here.x = player.x
    here.y = player.y
    self.interior = here
    const step = ((self.moveSpeed() + INTERIOR_SPEED_BONUS) * dt) / 1000
    let dx = 0
    let dy = 0
    if (wasd.A.isDown || arrows.left!.isDown) dx -= 1
    if (wasd.D.isDown || arrows.right!.isDown) dx += 1
    if (wasd.W.isDown || arrows.up!.isDown) dy -= 1
    if (wasd.S.isDown || arrows.down!.isDown) dy += 1
    if (dx !== 0 && dy !== 0) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2 }
    const leash = dampenLeash(LOCAL_PEER_ID, room.stateKey, player.x, player.y, dx, dy)
    dx = leash.dx
    dy = leash.dy
    self.moveDirX = dx
    self.moveDirY = dy

    const minX = floorLeft + PLAYER_HALF
    const maxX = floorRight - PLAYER_HALF
    const minY = floorTop + PLAYER_HALF
    const maxY = floorBottom - PLAYER_HALF
    const crateBlocks = (px: number, py: number): boolean => {
      if (crates.blocks(px, py, PLAYER_HALF)) return true
      for (const o of room.solids) {
        if (px + PLAYER_HALF > o.minX && px - PLAYER_HALF < o.maxX
          && py + PLAYER_HALF > o.minY && py - PLAYER_HALF < o.maxY) return true
      }
      return false
    }

    const oldPX = player.x
    const oldPY = player.y
    const tryX = Phaser.Math.Clamp(player.x + dx * step, minX, maxX)
    if (!crateBlocks(tryX, player.y)) player.x = tryX
    const tryY = Phaser.Math.Clamp(player.y + dy * step, minY, maxY)
    if (!crateBlocks(player.x, tryY)) player.y = tryY
    self.vx = (player.x - oldPX) / (dt / 1000 || 1)
    self.vy = (player.y - oldPY) / (dt / 1000 || 1)

    player.setDepth(player.y + PLAYER_DEPTH_DY * INTERIOR_SCALE)
    carriedView.sync(player.x, player.y, player.depth)

    if (ePrompt) {
      let nearestX = 0
      let nearestY = 0
      let nearestTopOffset = 0
      let nearestDistSq = INTERACT_RANGE * INTERACT_RANGE
      let found = false
      for (const { body: cb, h: crateH } of crates.all()) {
        const ddx = player.x - cb.position.x
        const ddy = player.y - cb.position.y
        const dSq = ddx * ddx + ddy * ddy
        if (dSq <= nearestDistSq) {
          nearestX = cb.position.x
          nearestY = cb.position.y
          nearestTopOffset = crateH / 2
          nearestDistSq = dSq
          found = true
        }
      }
      for (const npc of npcs) {
        const ns = npc.sprite
        const ddx = player.x - ns.x
        const ddy = player.y - ns.y
        const dSq = ddx * ddx + ddy * ddy
        if (dSq <= nearestDistSq) {
          nearestX = ns.x
          nearestY = ns.y
          nearestTopOffset = ns.displayHeight / 2
          nearestDistSq = dSq
          found = true
        }
      }
      for (const scanner of ePromptScanners) {
        const result = scanner(player.x, player.y)
        if (result && result.distSq <= nearestDistSq) {
          nearestX = result.x
          nearestY = result.y
          nearestTopOffset = result.topOffset
          nearestDistSq = result.distSq
          found = true
        }
      }
      const ui = scene.scene.get('UI') as UI
      if (found && !ui.isCrateOpen()) {
        ePrompt.setPosition(nearestX, nearestY - nearestTopOffset - 8).setVisible(true)
      } else {
        ePrompt.setVisible(false)
      }
    }

    if (Phaser.Input.Keyboard.JustDown(rKey)) submitIntent({ kind: 'reload' })

    if (crateHovered) grabHover.active = crates.nearest(player.x, player.y, CRATE_RANGE) !== null

    if (Phaser.Input.Keyboard.JustDown(eKey)) {
      const ui = scene.scene.get('UI') as UI
      if (ui.dialogueInputConsumed()) {
      } else if (ui.isDialogueOpen()) {
      } else if (ui.isCrateOpen()) {
        ui.closeCrate()
      } else if (ui.isUpperInventoryOpen()) {
        scene.registry.events.emit('toggle-inventory')
      } else {
        const nearestCrateId = crates.nearest(player.x, player.y, CRATE_RANGE)
        if (nearestCrateId !== null) {
          scene.registry.events.emit('open-crate', nearestCrateId)
        } else {
          let nearestNpc: { id: string } | null = null
          let nearestNpcDistSq = INTERACT_RANGE * INTERACT_RANGE
          for (const npc of npcs) {
            const ddx = player.x - npc.sprite.x
            const ddy = player.y - npc.sprite.y
            const dSq = ddx * ddx + ddy * ddy
            if (dSq <= nearestNpcDistSq) { nearestNpc = npc; nearestNpcDistSq = dSq }
          }
          if (nearestNpc) {
            opts.npcInteractions[nearestNpc.id]?.()
          } else {
            let handled = false
            for (const intercept of eKeyInterceptors) {
              if (intercept(player.x, player.y)) { handled = true; break }
            }
            if (!handled) scene.registry.events.emit('toggle-inventory')
          }
        }
      }
    }

    const exiting = Math.abs(player.x - room.door.cx) <= room.door.halfW && Math.abs(player.y - room.door.cy) <= room.door.halfLen
    if (exiting) opts.onExit()
  }

  const detach = () => {
    const self = getLocalPlayer()
    self.interior = null
    self.moveDirX = 0
    self.moveDirY = 0
    if (blinkEvent) { blinkEvent.remove(false); blinkEvent = null }
    camera.stopFollow()
    camera.setVisible(false)
    rope.setPlayer(null)
    for (const k of [wasd.W, wasd.A, wasd.S, wasd.D, arrows.up!, arrows.down!, arrows.left!, arrows.right!, arrows.space!, arrows.shift!, eKey, rKey]) keyboard.removeKey(k, true)
    player.destroy()
    remotePlayers.destroy()
    carriedView.destroy()
    floor.destroy()
    ePrompt?.destroy()
    grabHover.active = false
  }

  return {
    ctx,
    camera,
    update,
    hurtBlink,
    onCratePointerDown: (p) => {
      if (!p.leftButtonDown()) return
      const wp = camera.getWorldPoint(p.x, p.y)
      const action = resolveAction(ctx, wp.x, wp.y, false)
      if (!action) return
      dispatchClick(handlers, action, wp.x, wp.y)
    },
    setCrateHovered: (hovered) => {
      crateHovered = hovered
      if (!hovered) grabHover.active = false
    },
    detach,
  }
}
