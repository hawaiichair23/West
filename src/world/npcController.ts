import Phaser from 'phaser'
import { state } from '../game/state'
import type { NpcState } from '../game/sharedState'
import type { WorldCommand } from '../game/dialogue/worldCommands'
import { runDialogue } from '../game/dialogue/runner'
import { devFlags } from '../game/devFlags'
import { npcTalkable, type NpcDef } from './npcDefs'
import { steerToward } from './sightline'
import { HONSE_TUNING } from './honse'
import { inSafeZoneId } from './safeZones'
import { aiTargets, nearestTarget, type AiTarget } from '../game/aiTargets'
import { getLocalPlayer, getPlayer } from '../game/playerState'

export const NPC_TALK_RANGE = 80
const TALK_CLICK_RADIUS = 20
const INTERCEPT_TALK_RANGE = 120
const ARRIVE_DIST = 4
const WALK_DEFAULT_SPEED = 60
const TROOPER_PATROL_SPEED = 40
const LIEUTENANT_PATROL_SPEED = 48
const LIEUTENANT_RIDE_SPEED = 72
const TROOPER_STEP_MS = 900
const SHADOW_ALPHA = 0.22
const TROOPER_SHADOW_DY = 18
const RIDER_LIFT = 27
const MOUNT_OFFSET_Y = 5
const MOUNTED_SHADOW_OFFSET_Y = 12
const MET_FLAG_PREFIX = 'npc_met:'
const STEER_PROBE = 40

export interface NpcControllerDeps {
  scene: Phaser.Scene
  events: Phaser.Events.EventEmitter

  addSolid: (aabb: { x: number; y: number; w: number; h: number }) => () => void
  boxBlocked: (x: number, y: number, w: number, h: number) => boolean
  personHalf: number
  spriteScale: number
}

interface NpcView {
  sprite: Phaser.GameObjects.Sprite
  mount: Phaser.GameObjects.Sprite | null
  shadow: Phaser.GameObjects.Sprite | null
  removeSolid: (() => void) | null
}

export class NpcController {
  private deps: NpcControllerDeps
  private defs: Map<string, NpcDef> = new Map()
  private views: Map<string, NpcView> = new Map()

  constructor(deps: NpcControllerDeps, defs: NpcDef[]) {
    this.deps = deps
    for (const def of defs) this.defs.set(def.key, def)
    for (const key of [...state.npcs.keys()]) {
      if (!this.defs.has(key)) state.npcs.delete(key)
    }
    for (const def of defs) {
      const st = state.npcs.get(def.key) ?? this.createState(def)
      state.npcs.set(def.key, st)
      if (!st.despawned) this.views.set(def.key, this.createView(def, st))
    }
  }

  simulate(dt: number): void {
    const step = state.paused ? 0 : dt / 1000
    for (const def of this.defs.values()) {
      const st = this.requireState(def.key)
      if (st.despawned) continue
      if (st.mode === 'walk') this.stepWalk(st, step)
      else if (def.behavior.kind === 'patrol' && st.mode === 'patrol') this.stepTrooperPatrol(def.behavior, st, step)
      else if (def.behavior.kind === 'lieutenant') this.stepLieutenant(def, def.behavior, st, step)
    }
  }

  sync(): void {
    for (const def of this.defs.values()) {
      const st = this.requireState(def.key)
      if (st.walk || st.despawned) this.removeSolid(st.key)
      const view = this.views.get(def.key)
      if (!view) continue
      if (st.despawned) {
        this.destroyView(view)
        this.views.delete(def.key)
        continue
      }
      this.syncView(def, st, view)
    }
  }

  applyCommand(cmd: WorldCommand): void {
    const st = this.requireState(cmd.npcId)
    if (st.despawned) return
    switch (cmd.kind) {
      case 'npc_set_sprite':
        st.sprite = cmd.sprite
        return
      case 'npc_walk_to':
        st.walk = { toX: cmd.x, toY: cmd.y, speed: cmd.speed ?? WALK_DEFAULT_SPEED, then: cmd.then }
        st.mode = 'walk'
        this.removeSolid(st.key)
        return
      case 'npc_despawn':
        this.despawn(st)
        return
      case 'npc_end_talk':
        if (st.mode === 'talk') st.mode = 'return'
        return
    }
  }

  talkableAt(wx: number, wy: number): string | null {
    const local = getLocalPlayer()
    const player = { x: local.playerX, y: local.playerY }
    for (const def of this.defs.values()) {
      if (!npcTalkable(def)) continue
      const st = this.requireState(def.key)
      if (st.despawned) continue
      if (distSq(st, player.x, player.y) > NPC_TALK_RANGE * NPC_TALK_RANGE) continue
      if (distSq(st, wx, wy) <= TALK_CLICK_RADIUS * TALK_CLICK_RADIUS) return def.key
    }
    return null
  }

  nearestTalkable(px: number, py: number): { key: string; x: number; y: number; distSq: number } | null {
    let best: { key: string; x: number; y: number; distSq: number } | null = null
    for (const def of this.defs.values()) {
      if (!npcTalkable(def)) continue
      const st = this.requireState(def.key)
      if (st.despawned) continue
      const d = distSq(st, px, py)
      if (d > NPC_TALK_RANGE * NPC_TALK_RANGE) continue
      if (!best || d < best.distSq) best = { key: def.key, x: st.x, y: st.y, distSq: d }
    }
    return best
  }

  talk(key: string): void {
    const def = this.requireDef(key)
    const st = this.requireState(key)
    if (st.despawned) return
    if (def.graph !== null) runDialogue(this.deps.events, def.graph, { npcX: st.x, npcY: st.y })
    else this.deps.events.emit('open-dialogue', def.lines)
  }

  destroy(): void {
    for (const view of this.views.values()) this.destroyView(view)
    this.views.clear()
  }

  private createState(def: NpcDef): NpcState {
    return {
      key: def.key,
      x: def.x,
      y: def.y,
      vx: 0,
      vy: 0,
      sprite: def.sprite,
      facingLeft: def.faceLeft,
      despawned: false,
      mode: def.behavior.kind === 'stationary' ? 'idle' : 'patrol',
      walk: null,
      patrolIndex: 0,
      steerSide: 1,
      slideDirX: 0,
      slideDirY: 0,
      slideUntil: 0,
      lift: 0,
    }
  }

  private stepWalk(st: NpcState, step: number): void {
    if (!st.walk) {
      st.mode = 'idle'
      return
    }
    const walk = st.walk
    const dx = walk.toX - st.x
    const dy = walk.toY - st.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const reach = walk.speed * step
    if (dx !== 0) st.facingLeft = dx < 0
    if (dist > reach) {
      st.x += (dx / dist) * reach
      st.y += (dy / dist) * reach
      return
    }
    st.x = walk.toX
    st.y = walk.toY
    st.vx = 0
    st.vy = 0
    st.walk = null
    st.mode = 'idle'
    if (walk.then) this.applyCommand(walk.then)
  }

  private stepTrooperPatrol(behavior: Extract<NpcDef['behavior'], { kind: 'patrol' }>, st: NpcState, step: number): void {
    st.x += (st.facingLeft ? -1 : 1) * TROOPER_PATROL_SPEED * step
    if (st.x >= behavior.rightX) {
      st.x = behavior.rightX
      st.facingLeft = true
    } else if (st.x <= behavior.leftX) {
      st.x = behavior.leftX
      st.facingLeft = false
    }
  }

  private stepLieutenant(def: NpcDef, behavior: Extract<NpcDef['behavior'], { kind: 'lieutenant' }>, st: NpcState, step: number): void {
    const metFlag = MET_FLAG_PREFIX + def.key
    const targets = aiTargets(undefined)
    const inZone = (t: AiTarget) => inSafeZoneId(behavior.safeZone, t.x, t.y)
    const zoneTarget = nearestTarget(targets, st.x, st.y, inZone)
    const player = nearestTarget(targets, st.x, st.y, t => inZone(t) && !(behavior.oneTime && getPlayer(t.peerId)?.flags.has(metFlag)))

    if (st.mode === 'patrol') {
      if (behavior.route.length > 0) {
        const wp = behavior.route[st.patrolIndex]
        if (this.moveToward(def, st, wp.x, wp.y, LIEUTENANT_PATROL_SPEED, step) < ARRIVE_DIST) {
          st.patrolIndex = (st.patrolIndex + 1) % behavior.route.length
        }
      }
      if (player && devFlags.storyEncounters) st.mode = 'intercept'
    }

    if (st.mode === 'intercept') {
      if (!player) {
        st.mode = 'return'
      } else if (distSq(st, player.x, player.y) < INTERCEPT_TALK_RANGE * INTERCEPT_TALK_RANGE) {
        const target = getPlayer(player.peerId)
        if (target) {
          st.mode = 'talk'
          if (behavior.oneTime) target.flags.add(metFlag)
          target.dialogueStarts.push({ graphId: behavior.interceptGraph, npcX: st.x, npcY: st.y })
        }
      } else {
        this.moveToward(def, st, player.x, player.y, LIEUTENANT_RIDE_SPEED, step)
      }
    }

    if (st.mode === 'talk' && !zoneTarget) st.mode = 'return'

    if (st.mode === 'return') {
      const target = behavior.route.length > 0 ? behavior.route[st.patrolIndex] : { x: def.x, y: def.y }
      if (this.moveToward(def, st, target.x, target.y, LIEUTENANT_RIDE_SPEED, step) < ARRIVE_DIST) {
        if (behavior.route.length > 0) st.patrolIndex = nearestIndex(behavior.route, st)
        st.mode = 'patrol'
      }
    }
  }

  private despawn(st: NpcState): void {
    st.despawned = true
    st.walk = null
    st.mode = 'idle'
    const view = this.views.get(st.key)
    if (view) this.destroyView(view)
    this.views.delete(st.key)
  }

  private createView(def: NpcDef, st: NpcState): NpcView {
    const scene = this.deps.scene
    const scale = this.deps.spriteScale
    const sprite = scene.add.sprite(st.x, st.y, st.sprite).setScale(scale)
    const mount = def.mount ? scene.add.sprite(st.x, st.y, def.mount.sprite).setScale(scale) : null
    const shadow = def.shadow ? scene.add.sprite(st.x, st.y, def.shadow).setOrigin(0.5, 0).setScale(scale).setAlpha(SHADOW_ALPHA) : null
    const removeSolid = def.blocker && !st.walk
      ? this.deps.addSolid({ x: def.x + def.blocker.dx, y: def.y + def.blocker.dy, w: def.blocker.w, h: def.blocker.h })
      : null
    const view = { sprite, mount, shadow, removeSolid }
    this.syncView(def, st, view)
    return view
  }

  private syncView(def: NpcDef, st: NpcState, view: NpcView): void {
    const walking = def.behavior.kind === 'patrol' && st.mode === 'patrol'
    const texture = walking && def.behavior.kind === 'patrol'
      ? def.behavior.walkFrames[Math.floor(state.gameTime / TROOPER_STEP_MS) % 2]
      : st.sprite
    view.sprite.setTexture(texture)
    if (view.mount) {
      const riderY = st.y - RIDER_LIFT
      view.sprite.setPosition(st.x, riderY).setDepth(st.y).setFlipX(st.facingLeft)
      view.mount.setPosition(st.x, riderY + MOUNT_OFFSET_Y).setDepth(st.y - 1).setFlipX(!st.facingLeft)
      view.shadow?.setPosition(st.x, riderY + MOUNT_OFFSET_Y + MOUNTED_SHADOW_OFFSET_Y).setDepth(st.y - 2)
      return
    }
    view.sprite.setPosition(st.x, st.y).setDepth(st.y).setFlipX(st.facingLeft)
    view.shadow?.setPosition(st.x, st.y + TROOPER_SHADOW_DY).setDepth(st.y - 1)
  }

  private removeSolid(key: string): void {
    const view = this.views.get(key)
    if (!view || !view.removeSolid) return
    view.removeSolid()
    view.removeSolid = null
  }

  private destroyView(view: NpcView): void {
    view.sprite.destroy()
    view.mount?.destroy()
    view.shadow?.destroy()
    view.removeSolid?.()
  }

  private moveToward(def: NpcDef, st: NpcState, tx: number, ty: number, speed: number, step: number): number {
    const dist = Math.sqrt((tx - st.x) * (tx - st.x) + (ty - st.y) * (ty - st.y))
    if (dist === 0) return 0
    const blocked = (px: number, py: number) => this.blockedAt(def, px, py)
    if (dist <= speed * step && !blocked(tx, ty)) {
      if (tx !== st.x) st.facingLeft = tx < st.x
      st.x = tx
      st.y = ty
      st.vx = 0
      st.vy = 0
      return 0
    }
    steerToward(st, tx, ty, speed, step, STEER_PROBE, blocked, true)
    if (st.vx !== 0) st.facingLeft = st.vx < 0
    return Math.sqrt((tx - st.x) * (tx - st.x) + (ty - st.y) * (ty - st.y))
  }

  private blockedAt(def: NpcDef, x: number, y: number): boolean {
    if (def.mount) {
      const t = HONSE_TUNING[def.mount.species]
      const mountY = y - RIDER_LIFT + MOUNT_OFFSET_Y
      return this.deps.boxBlocked(x - t.bodyW / 2, mountY - t.bodyH / 2 + t.bodyYOffset, t.bodyW, t.bodyH)
    }
    const half = this.deps.personHalf
    return this.deps.boxBlocked(x - half, y - half, half * 2, half * 2)
  }

  private requireDef(key: string): NpcDef {
    const def = this.defs.get(key)
    if (!def) throw new Error(`NpcController: no NPC defined with key "${key}"`)
    return def
  }

  private requireState(key: string): NpcState {
    const st = state.npcs.get(key)
    if (!st) throw new Error(`NpcController: no NPC state for key "${key}"`)
    return st
  }
}

function nearestIndex(points: { x: number; y: number }[], st: NpcState): number {
  let best = 0
  let bestSq = Infinity
  for (let i = 0; i < points.length; i++) {
    const d = distSq(points[i], st.x, st.y)
    if (d < bestSq) {
      best = i
      bestSq = d
    }
  }
  return best
}

function distSq(p: { x: number; y: number }, x: number, y: number): number {
  const dx = p.x - x
  const dy = p.y - y
  return dx * dx + dy * dy
}
