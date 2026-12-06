import Phaser from 'phaser'
import { CAT_WATER } from './ropeController'
import { state } from '../game/state'
import { localRoll } from '../game/rng'

const WIND_BASE = 0.00003
const WIND_GUST = 0.000022
const GUST_LIFT = 0.000052
const GUST_SPEED = 0.0003
const GRAVITY_FORCE = 0.00005

const RADIUS = 6
const DENSITY = 0.0008
const FRICTION = 0.01
const FRICTION_AIR = 0.04
const RESTITUTION = 0.7
const SPRITE_SCALE = 2
const SPIN_FACTOR = 0.015

const START_PUSH_X_MIN = 1
const START_PUSH_X_RANGE = 1
const START_PUSH_Y_MIN = -2
const START_PUSH_Y_RANGE = 2
const PLAYER_PUSH_SPEED = 4

const FLOOR_THICKNESS = 20
const FLOOR_LENGTH = 6000

const CAT_WORLD = 0x0001
const CAT_TUMBLEWEED = 0x0004

const SPAWN_INTERVAL = 420000
const MAX_ALIVE = 3
const DESPAWN_MARGIN = 800
const SPAWN_LEFT_MARGIN = 300
const SPAWN_VERTICAL_MARGIN = 540

interface Tumbleweed {
  sprite: Phaser.GameObjects.Sprite
  body: MatterJS.BodyType
  floor: MatterJS.BodyType
  angle: number
  gustPhase: number
}

const tumbleweeds: Tumbleweed[] = []
let nextSpawnAt = 0

function rollNextSpawn(now: number) {
  nextSpawnAt = now + SPAWN_INTERVAL
}

export function spawnTumbleweed(scene: Phaser.Scene, atX?: number, atY?: number, bypassCap = false) {
  if (!bypassCap && tumbleweeds.length >= MAX_ALIVE) return

  let x: number, y: number

  if (atX !== undefined && atY !== undefined) {
    x = atX
    y = atY
  } else {
    const v = scene.cameras.main.worldView
    x = v.x - SPAWN_LEFT_MARGIN
    y = (v.y - SPAWN_VERTICAL_MARGIN) + localRoll() * (v.height + SPAWN_VERTICAL_MARGIN * 2)
  }

  const sprite = scene.add.sprite(x, y, 'tumbleweed')
    .setScale(SPRITE_SCALE)
    .setDepth(y)

  const body = scene.matter.add.circle(x, y, RADIUS, {
    density: DENSITY,
    frictionAir: FRICTION_AIR,
    restitution: RESTITUTION,
    friction: FRICTION,
    label: 'tumbleweed',
    collisionFilter: { category: CAT_TUMBLEWEED, mask: CAT_WORLD | CAT_TUMBLEWEED | CAT_WATER },
  })

  const floorY = y + RADIUS + FLOOR_THICKNESS / 2
  const floor = scene.matter.add.rectangle(
    x + FLOOR_LENGTH / 2,
    floorY,
    FLOOR_LENGTH,
    FLOOR_THICKNESS,
    {
      isStatic: true,
      label: 'tumbleweed-floor',
      collisionFilter: { category: CAT_TUMBLEWEED, mask: CAT_TUMBLEWEED },
    },
  )

  scene.matter.body.setVelocity(body, {
    x: START_PUSH_X_MIN + localRoll() * START_PUSH_X_RANGE,
    y: START_PUSH_Y_MIN - localRoll() * START_PUSH_Y_RANGE,
  })

  tumbleweeds.push({ sprite, body, floor, angle: localRoll() * Math.PI * 2, gustPhase: localRoll() * Math.PI * 2 })
}

export function updateTumbleweeds(
  scene: Phaser.Scene,
  playerX: number,
  playerY: number,
  playerHalf: number,
) {
  const now = state.gameTime

  if (nextSpawnAt === 0) rollNextSpawn(now)
  if (now >= nextSpawnAt) {
    spawnTumbleweed(scene)
    rollNextSpawn(now)
  }

  const worldBounds = scene.cameras.main.worldView

  for (let i = tumbleweeds.length - 1; i >= 0; i--) {
    const tw = tumbleweeds[i]

    const gust = Math.sin(now * GUST_SPEED + tw.gustPhase)
    const gustStrength = Math.max(0, gust)
    scene.matter.body.applyForce(tw.body, tw.body.position, {
      x: WIND_BASE - gustStrength * WIND_GUST,
      y: GRAVITY_FORCE - gustStrength * GUST_LIFT,
    })

    const bx = tw.body.position.x
    const by = tw.body.position.y

    tw.angle += SPIN_FACTOR * Math.abs(tw.body.velocity.x)

    tw.sprite.x = bx
    tw.sprite.y = by
    tw.sprite.rotation = tw.angle
    tw.sprite.setDepth(by)

    const dx = bx - playerX
    const dy = by - playerY
    const distSq = dx * dx + dy * dy
    const touchDist = RADIUS * SPRITE_SCALE + playerHalf
    if (distSq < touchDist * touchDist && distSq > 0.01) {
      const dist = Math.sqrt(distSq)
      scene.matter.body.setVelocity(tw.body, {
        x: (dx / dist) * PLAYER_PUSH_SPEED,
        y: (dy / dist) * PLAYER_PUSH_SPEED,
      })
    }

    if (bx > worldBounds.right + DESPAWN_MARGIN) {
      tw.sprite.destroy()
      scene.matter.world.remove(tw.body)
      scene.matter.world.remove(tw.floor)
      tumbleweeds.splice(i, 1)
    }
  }
}

export function clearTumbleweeds(scene: Phaser.Scene) {
  for (const tw of tumbleweeds) {
    tw.sprite.destroy()
    scene.matter.world.remove(tw.body)
    scene.matter.world.remove(tw.floor)
  }
  tumbleweeds.length = 0
  nextSpawnAt = 0
}
