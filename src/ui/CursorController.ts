import Phaser from 'phaser'
import { state, WOOD_TILE } from '../game/state'
import { grabbableSlots, grabHover, rejectHover } from './hover'
import { outlineIcon, spriteGetsOutline } from './iconOutline'
import { ACTION_CURSOR, resolveAction, type ItemAction, type WorldContext } from '../game/ItemActionController'
import { getLocalPlayer } from '../game/playerState'
import { localPresence } from '../game/rooms'
import { IRON_POST_DRAW_DY, isPostSpecies, postGridFor } from '../world/fences'
import { GATE_GRID } from '../world/gates'
import { CHOP_COOLDOWN_MS } from '../game/combat'
import { hourglassRotation } from './hourglass'
import { isGrassAtScreen } from './terrainUnder'

const Overworld_CURSOR_GOLD = 0xD4A017

const CURSOR_DEPTH = 99999

export class CursorController {
  private scene: Phaser.Scene
  private cursor: Phaser.GameObjects.Sprite
  private quirtExtras: Phaser.GameObjects.Sprite[] = []
  private bulletStrip: Phaser.GameObjects.Sprite

  private cursorOutlined = false

  constructor(scene: Phaser.Scene) {
    this.scene = scene

    const p = scene.input.activePointer
    this.cursor = scene.add.sprite(p.x, p.y, 'cursor')
      .setOrigin(0, 0)
      .setScale(2)
      .setDepth(CURSOR_DEPTH)

    for (let i = 0; i < 2; i++) {
      this.quirtExtras.push(
        scene.add.sprite(p.x, p.y, 'item_quirt')
          .setOrigin(0.5, 0.5)
          .setDepth(CURSOR_DEPTH)
          .setVisible(false)
      )
    }

    this.bulletStrip = scene.add.sprite(p.x, p.y, 'bullets_5')
      .setOrigin(0.5, 0)
      .setDepth(CURSOR_DEPTH)
      .setVisible(false)

    scene.input.on('pointermove', (pt: Phaser.Input.Pointer) => {
      const interiorActive = this.scene.scene.manager.isActive('Interior')
      const overworld = this.scene.scene.manager.getScene('Overworld') as any
      const cam = !interiorActive ? (overworld?.cameras?.main as Phaser.Cameras.Scene2D.Camera | undefined) : undefined
      if (cam) {
        const world = cam.getWorldPoint(pt.x, pt.y)
        const screenX = (world.x - cam.worldView.x) * cam.zoom + cam.x
        const screenY = (world.y - cam.worldView.y) * cam.zoom + cam.y
        this.cursor.setPosition(screenX, screenY)
      } else {
        this.cursor.setPosition(pt.x, pt.y)
      }
    })
  }

  refresh() {
    for (const e of this.quirtExtras) if (e.visible) e.setVisible(false)
    if (this.bulletStrip.visible) this.bulletStrip.setVisible(false)
    if (this.cursor.alpha !== 1) this.cursor.setAlpha(1)
    if (this.cursor.tintTopLeft !== 0xffffff) this.cursor.clearTint()
    if (this.cursor.rotation !== 0) this.cursor.setRotation(0)

    const interiorActive = this.scene.scene.manager.isActive('Interior')
    const ui = this.scene as any
    const uiPanelOpen: boolean = ui.isMenuOpen()
    if (!interiorActive && !uiPanelOpen) {
      const p = this.scene.input.activePointer
      let overGrabbable = grabHover.active
      if (!overGrabbable) {
        for (const s of this.scene.scene.manager.getScenes(true)) {
          if (overGrabbable) break
          const targets = s.input.hitTestPointer(p)
          if (targets.some(t => grabbableSlots.has(t))) { overGrabbable = true; break }
        }
      }
      const overworld = this.scene.scene.manager.getScene('Overworld') as any
      const playerObj = overworld?.player as Phaser.GameObjects.Sprite | undefined
      const cam = overworld?.cameras?.main as Phaser.Cameras.Scene2D.Camera | undefined

      let action: ItemAction | null = null
      if (overworld?.resolveOverworldAction && playerObj && cam) {
        const world = cam.getWorldPoint(p.x, p.y)
        action = overworld.resolveOverworldAction(world.x, world.y)
      }

      const destroyEntry = action ? ACTION_CURSOR[action.kind] : null
      const isDestroyAction = !!destroyEntry && destroyEntry !== 'tool' && destroyEntry.texture === 'cursor_x'
      if (overGrabbable && !isDestroyAction) {
        this.setTexture('cursor_grab', 2)
        this.applyArrowTerrainTint()
        return
      }

      if (cam) {
        if (action) {
          const entry = ACTION_CURSOR[action.kind]
          if (entry === 'tool') {
            const a = action as { sprite: string; scale: number }
            const zoomedScale = a.scale * (cam?.zoom ?? 1)
            this.applyToolCursorSprite(a.sprite, zoomedScale)
            const wantRot = this.toolRotation(action)
            if (this.cursor.rotation !== wantRot) this.cursor.setRotation(wantRot)
            if (action.kind === 'place-post') {
              if (overworld.isPostDragging()) { this.cursor.setAlpha(0); return }
              this.cursor.setAlpha(0.65)
              const heldType = getLocalPlayer().inventory[getLocalPlayer().selectedInventorySlot]?.type
              const species = heldType && isPostSpecies(heldType) ? heldType : undefined
              const nudgeY = species === 'iron_post' ? -IRON_POST_DRAW_DY : 0
              const snapped = this.snapCursorToWorldGrid(postGridFor(species), undefined, undefined, nudgeY)
              if (snapped) {
                const tex = overworld.previewPostTexture(snapped.x, snapped.y)
                if (tex) this.setTexture(tex, zoomedScale)
              }
            }
            if (action.kind === 'place-plank') {
              this.cursor.setAlpha(0.65)
              this.snapCursorToWorldGrid(WOOD_TILE, state.worldBounds.minX, state.worldBounds.minY)
            }
            if (action.kind === 'place-trough') {
              this.cursor.setAlpha(0.65)
              this.snapCursorToWorldGrid(WOOD_TILE, state.worldBounds.minX, state.worldBounds.minY)
            }
            if (action.kind === 'place-gate') {
              if (overworld.isGateDragging()) { this.cursor.setAlpha(0); return }
              this.cursor.setAlpha(0.65)
              this.snapCursorToWorldGrid(GATE_GRID)
            }
            if ((action.kind === 'mount' || action.kind === 'dismount') && action.tint !== null) {
              this.cursor.setTint(action.tint)
            }
            if (action.kind === 'quirt') {
              const step = this.cursor.displayWidth
              for (let i = 0; i < this.quirtExtras.length; i++) {
                const e = this.quirtExtras[i]
                if (i < action.gear) {
                  e.setScale(zoomedScale)
                    .setPosition(this.cursor.x + step * (i + 1), this.cursor.y)
                    .setVisible(true)
                } else {
                  e.setVisible(false)
                }
              }
            }
            if (action.kind === 'aim' && (action as any).bullets) {
              this.bulletStrip.setTexture((action as any).bullets)
                .setScale(zoomedScale)
                .setPosition(this.cursor.x, this.cursor.y + this.cursor.displayHeight / 2 + zoomedScale)
                .setVisible(true)
            }
          } else {
            this.setTexture(entry.texture, entry.scale)
            if (entry.texture === 'cursor_grab') this.applyArrowTerrainTint()
            else if (entry.texture === 'cursor_x') this.updateToolOutline()
          }
          return
        }
      }
    } else {
      const interiorScene = this.scene.scene.manager.getScene('Interior') as any
      const interiorData = interiorScene?.getInteriorData?.()
      const presence = localPresence(this.scene.game)
      const walkableCtx: WorldContext | null = presence?.ctx ?? null

      if (walkableCtx && !uiPanelOpen) {
        const p = this.scene.input.activePointer
        const drag = (this.scene as any).getDragController?.()
        const cam = presence?.camera
        const wp = cam ? cam.getWorldPoint(p.x, p.y) : p
        const action = resolveAction(walkableCtx, wp.x, wp.y, drag?.isHolding() ?? false)
        if (action) {
          const entry = ACTION_CURSOR[action.kind]
          if (entry === 'tool') {
            const a = action as { sprite: string; scale: number }
            this.applyToolCursorSprite(a.sprite, a.scale)
            const wantRot = this.toolRotation(action)
            if (this.cursor.rotation !== wantRot) this.cursor.setRotation(wantRot)
            if (action.kind === 'aim' && (action as any).bullets) {
              this.bulletStrip.setTexture((action as any).bullets)
                .setScale(a.scale)
                .setPosition(this.cursor.x, this.cursor.y + this.cursor.displayHeight / 2 + a.scale)
                .setVisible(true)
            }
          } else {
            this.setTexture(entry.texture, entry.scale)
            if (entry.texture === 'cursor_grab') this.applyArrowTerrainTint()
            else if (entry.texture === 'cursor_x') this.updateToolOutline()
          }
          return
        }
      }

      const tool = uiPanelOpen ? null : getLocalPlayer().getSelectedTool()
      if (tool) {
        const inField = !!(interiorData && interiorData.source === 'plot' && interiorData.buildingType === 'field')
        const contexts = tool.cursorContexts ?? ['overworld']
        if (inField && contexts.includes('field')) {
          this.applyToolCursorSprite(tool.sprite, tool.scale)
          return
        }
      }
    }

    const p = this.scene.input.activePointer
    if (rejectHover.active) {
      this.setTexture('cursor_x', 2)
      return
    }
    let overSlot = grabHover.active
    const scenes = uiPanelOpen ? [this.scene] : this.scene.scene.manager.getScenes(true)
    for (const s of scenes) {
      if (overSlot) break
      const targets = s.input.hitTestPointer(p)
      if (targets.some(t => grabbableSlots.has(t))) { overSlot = true; break }
    }
    if (overSlot) {
      this.setTexture('cursor_grab', 2)
      this.applyArrowTerrainTint()
    } else {
      this.setTexture('cursor', 2)
      this.applyArrowTerrainTint()
    }
  }

  private toolRotation(action: ItemAction): number {
    if (action.kind === 'aim') {
      if (action.spinSince === undefined) return 0
      return hourglassRotation(state.gameTime - action.spinSince)
    }
    const swinger = getLocalPlayer().getSelectedTool()
    if (!swinger || (swinger.chopping == null && swinger.mining == null)) return 0
    if (!this.scene.input.activePointer.leftButtonDown()) return 0
    const sinceSwing = state.gameTime - getLocalPlayer().lastSwingAt
    if (sinceSwing >= CHOP_COOLDOWN_MS) return -Math.PI / 2
    return sinceSwing < CHOP_COOLDOWN_MS / 2 ? -Math.PI / 2 : 0
  }

  private applyToolCursorSprite(sprite: string, scale: number) {
    this.setTexture(sprite, scale)
    const inInterior = this.scene.scene.manager.isActive('Interior')
    if (inInterior || spriteGetsOutline(sprite)) this.updateToolOutline()
    else this.clearToolOutline()
  }

  private clearToolOutline() {
    if (!this.cursorOutlined) return
    this.cursorOutlined = false
    this.cursor.enableFilters()
    this.cursor.filters!.internal.clear()
  }

  private updateToolOutline() {
    const inInterior = this.scene.scene.manager.isActive('Interior')
    const want = inInterior || this.isOverGrass()
    if (want === this.cursorOutlined) return
    this.cursorOutlined = want
    this.cursor.enableFilters()
    this.cursor.filters!.internal.clear()
    if (want) outlineIcon(this.cursor)
  }

  private isOverGrass(): boolean {
    const p = this.scene.input.activePointer
    return isGrassAtScreen(this.scene.scene.manager, p.x, p.y)
  }

  private applyArrowTerrainTint() {
    this.clearToolOutline()
    if (this.isOverGrass()) this.cursor.clearTint()
    else this.cursor.setTint(Overworld_CURSOR_GOLD)
  }

  private setTexture(key: string, scale: number) {
    if (this.cursor.texture.key === key && this.cursor.scaleX === scale) return
    let ox = 0.5, oy = 0.5
    if (key === 'cursor') { ox = 0; oy = 0 }
    else if (key === 'cursor_grab') { ox = 0.19; oy = 0 }
    this.cursor.setTexture(key).setScale(scale).setOrigin(ox, oy)
  }

  private snapCursorToWorldGrid(gridPx: number, offsetX?: number, offsetY?: number, nudgeY = 0) {
    const overworld = this.scene.scene.manager.getScene('Overworld') as any
    const cam = overworld?.cameras?.main as Phaser.Cameras.Scene2D.Camera | undefined
    if (!cam) return
    const p = this.scene.input.activePointer
    const world = cam.getWorldPoint(p.x, p.y)
    let sx: number, sy: number
    if (offsetX !== undefined && offsetY !== undefined) {
      sx = Math.floor((world.x - offsetX) / gridPx) * gridPx + offsetX + gridPx / 2
      sy = Math.floor((world.y - offsetY) / gridPx) * gridPx + offsetY + gridPx / 2
    } else {
      sx = Math.round(world.x / gridPx) * gridPx
      sy = Math.round(world.y / gridPx) * gridPx
    }
    const screenX = (sx - cam.worldView.x) * cam.zoom + cam.x
    const screenY = (sy + nudgeY - cam.worldView.y) * cam.zoom + cam.y
    this.cursor.setOrigin(0.5, 0.5)
    this.cursor.setPosition(screenX, screenY)
    return { x: sx, y: sy }
  }
}
