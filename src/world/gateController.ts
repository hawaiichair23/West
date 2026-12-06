import Phaser from 'phaser'
import { state } from '../game/state'
import { spawnParticles } from '../game/combat'
import { spriteColors } from '../sprites/data'
import type { PlacedGate } from '../game/sharedState'
import { renderedGateLayout, swungGateCenter, GATE_DRAW_SCALE, GATE_POST_TEX, GATE_RAIL_TEX, type GateObstacle } from './gates'

export interface GateControllerDeps {
  scene: Phaser.Scene
  obstacles: { x: number; y: number; w: number; h: number; kind: string; originX?: number; originY?: number }[]
  depthOffset: number
}

const RAIL_DEPTH_BELOW = 1

interface GateView {
  x: number
  y: number
  angle: number
  openSig: string
  sprites: Phaser.GameObjects.Sprite[]
  blockers: GateObstacle[]
  body: MatterJS.BodyType
}

function openSig(g: PlacedGate): string {
  return g.open ? `${g.open.hingeEnd}:${g.open.side}` : ''
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`
}

export class GateController {
  private views = new Map<string, GateView>()
  private deps: GateControllerDeps

  constructor(deps: GateControllerDeps) {
    this.deps = deps
    for (const g of state.placedGates) this.spawnView(g)
  }

  update() {
    const live = new Set<string>()
    for (const g of state.placedGates) {
      const key = keyOf(g.x, g.y)
      live.add(key)
      const view = this.views.get(key)
      if (!view) { this.spawnView(g); continue }
      if (view.angle !== g.angle || view.openSig !== openSig(g)) {
        this.removeView(key, view)
        this.spawnView(g)
      }
    }
    for (const [key, view] of this.views) {
      if (live.has(key)) continue
      spawnParticles(this.deps.scene, view.x, view.y, spriteColors('item_fence_gate'))
      this.removeView(key, view)
    }
  }

  destroyAll() {
    for (const [key, view] of this.views) this.removeView(key, view)
  }

  private spawnView(g: PlacedGate) {
    const { scene, depthOffset } = this.deps
    const layout = renderedGateLayout(g)
    const geo = swungGateCenter(g)
    const sprites: Phaser.GameObjects.Sprite[] = []
    for (const r of layout.rails) {
      sprites.push(scene.add.sprite(r.x, r.y, GATE_RAIL_TEX)
        .setScale(r.length, GATE_DRAW_SCALE)
        .setRotation(geo.angle)
        .setDepth(r.depthY + depthOffset - RAIL_DEPTH_BELOW))
    }
    for (const p of layout.posts) {
      sprites.push(scene.add.sprite(p.x, p.y, GATE_POST_TEX)
        .setScale(GATE_DRAW_SCALE)
        .setDepth(p.y + depthOffset))
    }
    for (const b of layout.blockers) this.deps.obstacles.push(b)
    const body = scene.matter.add.rectangle(layout.body.x, layout.body.y, layout.body.length, layout.body.thickness, { isStatic: true, angle: geo.angle })
    this.views.set(keyOf(g.x, g.y), { x: g.x, y: g.y, angle: g.angle, openSig: openSig(g), sprites, blockers: layout.blockers, body })
  }

  private removeView(key: string, view: GateView) {
    for (const s of view.sprites) s.destroy()
    for (const b of view.blockers) {
      const i = this.deps.obstacles.indexOf(b)
      if (i >= 0) this.deps.obstacles.splice(i, 1)
    }
    if (this.deps.scene.matter?.world) this.deps.scene.matter.world.remove(view.body)
    this.views.delete(key)
  }
}
