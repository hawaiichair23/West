import { state, isContainer } from './state'
import { sharedState, type EntityId } from './sharedState'

import { ITEMS } from '../items/types'
import type { TroughKind } from '../world/troughs'
import { isDecorType } from '../world/decor'
import { getLocalPlayer } from './playerState'
import { hasTroughAt, isTroughKind } from '../world/troughRules'
import { isFloorItem } from '../world/flooring'
import type { GunReticle } from './combat'

export const TOOL_RANGE = 150
export const CRATE_RANGE = 80

export type ActionKind =
  | 'untie-rope'
  | 'place-deed'
  | 'destroy-post'
  | 'destroy-crate'
  | 'destroy-decor'
  | 'destroy-plot'
  | 'destroy-pipe'
  | 'destroy-wood'
  | 'destroy-gate'
  | 'destroy-trough'
  | 'chop-tree'
  | 'mine-rock'
  | 'dig'
  | 'plant-sapling'
  | 'place-post'
  | 'place-crate'
  | 'place-plank'
  | 'place-trough'
  | 'place-gate'
  | 'place-decor'
  | 'throw-rope'
  | 'tool-generic'
  | 'quirt'
  | 'aim'
  | 'eat-food'
  | 'mount'
  | 'dismount'
  | 'open-crate'
  | 'toggle-gate'
  | 'talk-npc'

export type ItemAction =
  | { kind: 'untie-rope' }
  | { kind: 'place-deed'; sprite: string; scale: number }
  | { kind: 'destroy-post' }
  | { kind: 'destroy-crate' }
  | { kind: 'destroy-decor' }
| { kind: 'destroy-plot' }
  | { kind: 'destroy-pipe' }
  | { kind: 'destroy-wood' }
  | { kind: 'destroy-gate'; x: number; y: number }
  | { kind: 'destroy-trough' }
  | { kind: 'chop-tree'; sprite: string; scale: number }
  | { kind: 'mine-rock'; sprite: string; scale: number }
  | { kind: 'dig'; sprite: string; scale: number }
  | { kind: 'plant-sapling'; sprite: string; scale: number }
  | { kind: 'place-post'; sprite: string; scale: number }
  | { kind: 'place-crate'; sprite: string; scale: number }
  | { kind: 'place-plank'; sprite: string; scale: number }
  | { kind: 'place-trough'; troughKind: TroughKind; sprite: string; scale: number }
  | { kind: 'place-gate'; sprite: string; scale: number }
  | { kind: 'place-decor'; sprite: string; scale: number }
  | { kind: 'throw-rope'; sprite: string; scale: number }
  | { kind: 'tool-generic'; sprite: string; scale: number }
  | { kind: 'quirt'; sprite: string; scale: number; gear: number }
  | { kind: 'aim' } & GunReticle
  | { kind: 'eat-food'; sprite: string; scale: number }
  | { kind: 'mount'; sprite: string; scale: number; tint: number | null; targetId: EntityId }
  | { kind: 'dismount'; sprite: string; scale: number; tint: number | null; targetId: EntityId }
  | { kind: 'open-crate'; targetId: EntityId }
  | { kind: 'toggle-gate'; x: number; y: number }
  | { kind: 'talk-npc'; targetKey: string }

export const ACTION_CURSOR: Record<ActionKind, { texture: string; scale: number } | 'tool'> = {
  'untie-rope':    { texture: 'cursor_x', scale: 2 },
  'place-deed':    'tool',
  'destroy-post':  { texture: 'cursor_x', scale: 2 },
  'destroy-crate': { texture: 'cursor_x', scale: 2 },
  'destroy-decor': { texture: 'cursor_x', scale: 2 },
  'destroy-plot':  { texture: 'cursor_x', scale: 2 },
  'destroy-pipe':  { texture: 'cursor_x', scale: 2 },
  'destroy-wood':  { texture: 'cursor_x', scale: 2 },
  'destroy-gate':  { texture: 'cursor_x', scale: 2 },
  'destroy-trough': { texture: 'cursor_x', scale: 2 },
  'chop-tree':     'tool',
  'mine-rock':     'tool',
  'dig':           'tool',
  'plant-sapling': 'tool',
  'place-post':    'tool',
  'place-crate':   'tool',
  'place-plank':   'tool',
  'place-trough':  'tool',
  'place-gate':    'tool',
  'place-decor':   'tool',
  'throw-rope':    'tool',
  'tool-generic':  'tool',
  'quirt':         'tool',
  'aim':           'tool',
  'eat-food':      'tool',
  'mount':         'tool',
  'dismount':      'tool',
  'open-crate':    { texture: 'cursor_grab', scale: 2 },
  'toggle-gate':   { texture: 'item_fence_gate', scale: 2 },
  'talk-npc':      { texture: 'cursor_grab', scale: 2 },
}

export interface WorldContext {
  playerX(): number
  playerY(): number

  canDestroyCrate(wx: number, wy: number): boolean
  canDestroyDecor(wx: number, wy: number): boolean

  canDestroyPost(wx: number, wy: number): boolean
  canDestroyGate(wx: number, wy: number): boolean
canDestroyPlot(wx: number, wy: number): boolean
  canDestroyPipe(wx: number, wy: number): boolean
  canDestroyWood(wx: number, wy: number): boolean
  canDestroyTrough(wx: number, wy: number): boolean
  canChopTree(wx: number, wy: number): boolean
  canMineRock(wx: number, wy: number): boolean
  canMount(): EntityId | null
  canDismount(wx: number, wy: number): EntityId | null
  canOpenCrate(wx: number, wy: number): EntityId | null
  canToggleGate(wx: number, wy: number): boolean
  canTalkToNpc(wx: number, wy: number): string | null
  findPlantableDirtSpot(wx: number, wy: number): boolean
  isNearTiedRope(wx: number, wy: number): boolean
  isRopeAttached(): boolean
  crateReach(): number
  placePreviewScale: number
  gunReticle(): GunReticle | null
  horseGear: number
}

export interface ClickHandlers {
  untieRope(wx: number, wy: number): boolean

  eatFromSlot(): boolean
  fireBullet(tx: number, ty: number): boolean
  throwRope(tx: number, ty: number): boolean
  tryDestroyCrate(wx: number, wy: number): boolean
  tryDestroyDecor(wx: number, wy: number): boolean

  tryDestroyPost(wx: number, wy: number): boolean
  tryDestroyGate(wx: number, wy: number): boolean
tryDestroyPlot(wx: number, wy: number): boolean
  tryDestroyPipe(wx: number, wy: number): boolean
  tryDestroyWood(wx: number, wy: number): boolean
  tryDestroyTrough(wx: number, wy: number): boolean
  tryChop(wx: number, wy: number): boolean
  tryMine(wx: number, wy: number): boolean
  tryDig(wx: number, wy: number): boolean
  tryAxeEnemy(wx: number, wy: number): boolean
  tryPlaceCrate(wx: number, wy: number): boolean
  tryPlaceDecor(wx: number, wy: number): boolean
  tryOpenCrate(targetId: EntityId): boolean
  tryToggleGate(wx: number, wy: number): boolean
  tryPlantSapling(wx: number, wy: number): boolean
  tryPlaceDeed(wx: number, wy: number): boolean
  tryToolGeneric(wx: number, wy: number): boolean
  startPostDrag(wx: number, wy: number): boolean
  tryPlacePlank(wx: number, wy: number): boolean
  startTroughDrag(wx: number, wy: number, kind: TroughKind): boolean
  startGateDrag(wx: number, wy: number): boolean
  cycleHorseGear(): boolean
  tryMount(targetId: EntityId): boolean
  tryDismount(): boolean
}

export function dispatchClick(
  handlers: ClickHandlers,
  action: ItemAction | null,
  clickX: number,
  clickY: number,
): boolean {
  if (!action) return false

  switch (action.kind) {
    case 'untie-rope':
      return handlers.untieRope(clickX, clickY)

    case 'eat-food':
      return handlers.eatFromSlot()

    case 'chop-tree':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryChop(clickX, clickY)

    case 'mine-rock':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryMine(clickX, clickY)

    case 'destroy-post':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyPost(clickX, clickY)

    case 'destroy-crate':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyCrate(clickX, clickY)

    case 'destroy-decor':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyDecor(clickX, clickY)

    case 'destroy-gate':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyGate(action.x, action.y)

    case 'destroy-plot':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
return handlers.tryDestroyPlot(clickX, clickY)

    case 'destroy-pipe':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyPipe(clickX, clickY)

    case 'destroy-wood':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyWood(clickX, clickY)

    case 'destroy-trough':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryDestroyTrough(clickX, clickY)

    case 'tool-generic':
      if (handlers.tryAxeEnemy(clickX, clickY)) return true
      return handlers.tryToolGeneric(clickX, clickY)

    case 'plant-sapling':
      return handlers.tryPlantSapling(clickX, clickY)

    case 'place-deed':
      return handlers.tryPlaceDeed(clickX, clickY)

    case 'place-post':
      return handlers.startPostDrag(clickX, clickY)

    case 'place-plank':
      return handlers.tryPlacePlank(clickX, clickY)

    case 'place-trough':
      return handlers.startTroughDrag(clickX, clickY, action.troughKind)

    case 'place-gate':
      return handlers.startGateDrag(clickX, clickY)

    case 'quirt':
      return handlers.cycleHorseGear()

    case 'mount':
      return handlers.tryMount(action.targetId)

    case 'dismount':
      return handlers.tryDismount()

    case 'throw-rope':
      return handlers.throwRope(clickX, clickY)

    case 'aim':
      return handlers.fireBullet(clickX, clickY)

    case 'dig':
      return handlers.tryDig(clickX, clickY)

    case 'place-crate':
      return handlers.tryPlaceCrate(clickX, clickY)

    case 'place-decor':
      return handlers.tryPlaceDecor(clickX, clickY)

    case 'open-crate':
      return handlers.tryOpenCrate(action.targetId)

    case 'toggle-gate':
      return handlers.tryToggleGate(action.x, action.y)

    default:
      return false
  }
}

export function resolveAction(
  ctx: WorldContext,
  worldX: number,
  worldY: number,
  isDragHolding: boolean,
): ItemAction | null {
  if (isDragHolding) return null

  const self = getLocalPlayer()
  const sel = self.inventory[self.selectedInventorySlot]
  const heldType = sel?.type ?? null
  const tool = getLocalPlayer().getSelectedTool()
  const isDestroyTool = tool?.chopping != null || tool?.mining != null

  if (ctx.isNearTiedRope(worldX, worldY)) {
    return { kind: 'untie-rope' }
  }

  if (heldType !== null && ITEMS[heldType].edible) {
    return { kind: 'eat-food', sprite: ITEMS[heldType].sprite, scale: ITEMS[heldType].scale }
  }

  if (isDestroyTool) {
    if (ctx.canDestroyPost(worldX, worldY)) return { kind: 'destroy-post' }
    if (ctx.canDestroyCrate(worldX, worldY)) return { kind: 'destroy-crate' }
    if (ctx.canDestroyDecor(worldX, worldY)) return { kind: 'destroy-decor' }
    if (ctx.canDestroyGate(worldX, worldY)) return { kind: 'destroy-gate', x: worldX, y: worldY }
    if (ctx.canDestroyPlot(worldX, worldY)) return { kind: 'destroy-plot' }
    if (ctx.canDestroyPipe(worldX, worldY)) return { kind: 'destroy-pipe' }
    if (ctx.canDestroyWood(worldX, worldY)) return { kind: 'destroy-wood' }
    if (ctx.canDestroyTrough(worldX, worldY)) return { kind: 'destroy-trough' }
    if (tool?.chopping != null && ctx.canChopTree(worldX, worldY)) return { kind: 'chop-tree', sprite: tool.sprite, scale: tool.scale }
  }

  if (tool?.mining != null && ctx.canMineRock(worldX, worldY)) {
    return { kind: 'mine-rock', sprite: tool.sprite, scale: tool.scale }
  }

  if (tool) {
    const dx = worldX - ctx.playerX()
    const dy = worldY - ctx.playerY()
    const holdingContainer = heldType !== null && isContainer(heldType)
    const reach = holdingContainer ? ctx.crateReach() : TOOL_RANGE
    const inRange = dx * dx + dy * dy <= reach * reach

    if (heldType === 'mallet') {
      return { kind: 'tool-generic', sprite: tool.sprite, scale: tool.scale }
    }
    if (tool?.digging != null && inRange) {
      return { kind: 'dig', sprite: tool.sprite, scale: tool.scale }
    }
    if (heldType === 'cottonwood_sapling') {
      if (inRange && ctx.findPlantableDirtSpot(worldX, worldY)) {
        return { kind: 'plant-sapling', sprite: tool.sprite, scale: tool.scale }
      }
      return null
    }
    if (heldType !== null && ITEMS[heldType].deedRows != null && inRange) {
      return { kind: 'place-deed', sprite: tool.sprite, scale: tool.scale }
    }
    if ((heldType === 'post' || heldType === 'cedar_post' || heldType === 'iron_post' || heldType === 'wood_wall') && inRange) {
      return { kind: 'place-post', sprite: tool.sprite, scale: tool.scale }
    }
    if (holdingContainer && inRange) {
      return { kind: 'place-crate', sprite: tool.sprite, scale: tool.scale * ctx.placePreviewScale }
    }
    if (heldType !== null && isFloorItem(heldType) && inRange) {
      return { kind: 'place-plank', sprite: tool.sprite, scale: tool.scale }
    }
    if (heldType !== null && isTroughKind(heldType) && inRange) {
      const cell = sharedState.woodCellCenter(worldX, worldY)
      if (!hasTroughAt(cell.x, cell.y)) {
        return { kind: 'place-trough', troughKind: heldType, sprite: tool.sprite, scale: tool.scale }
      }
    }
    if (heldType === 'fence_gate' && inRange) {
      return { kind: 'place-gate', sprite: tool.sprite, scale: tool.scale }
    }
    if (heldType !== null && isDecorType(heldType)) {
      return inRange ? { kind: 'place-decor', sprite: tool.sprite, scale: tool.scale } : null
    }
    if (heldType === 'rope') {
      return { kind: 'throw-rope', sprite: tool.sprite, scale: tool.scale }
    }
    if (heldType === 'quirt') {
      return { kind: 'quirt', sprite: tool.sprite, scale: tool.scale, gear: ctx.horseGear }
    }
    if (tool.gunSpread != null) {
      const reticle = ctx.gunReticle()
      return reticle ? { kind: 'aim', ...reticle } : null
    }
    if (inRange) {
      return { kind: 'tool-generic', sprite: tool.sprite, scale: tool.scale }
    }
    return null
  }

  if (ctx.canToggleGate(worldX, worldY)) return { kind: 'toggle-gate', x: worldX, y: worldY }

  if (self.mounted !== null) {
    const dismountId = ctx.canDismount(worldX, worldY)
    const h = dismountId !== null ? state.honses.get(dismountId) : undefined
    if (h) return { kind: 'dismount', sprite: h.sprite, scale: 1, tint: h.tinted ? h.tint : null, targetId: h.id }
  }

  if (self.mounted === null) {
    const crateOpenId = ctx.canOpenCrate(worldX, worldY)
    if (crateOpenId !== null) return { kind: 'open-crate', targetId: crateOpenId }
    const npcKey = ctx.canTalkToNpc(worldX, worldY)
    if (npcKey !== null) return { kind: 'talk-npc', targetKey: npcKey }
  }

  if (self.mounted === null && !ctx.isRopeAttached()) {
    const mountId = ctx.canMount()
    const h = mountId !== null ? state.honses.get(mountId) : undefined
    if (h) return { kind: 'mount', sprite: h.sprite, scale: 1, tint: h.tinted ? h.tint : null, targetId: h.id }
  }

  return null
}