import { getPlayer, LOCAL_PEER_ID, type OpenBuilding, type PeerId, type PlayerState } from './playerState'
import { mountedHonseIds } from './aiTargets'
import { isSimulating, sendIntent } from './net/session'
import { DIALOGUE_GRAPHS } from './dialogue'
import type { DialogueContext } from './dialogue/types'
import type { WorldCommand } from './dialogue/worldCommands'
import { sharedState, type EntityId } from './sharedState'
import { TOOL_RANGE } from './ItemActionController'
import { HONSE_TRAITS } from '../world/honse'
import { state, BUILDINGS, buildOnPlot, getUpgradeCost, TIER_TWO_LEVEL, WORKSHOP_TIER_TWO_SLOTS, SMELTER_TIER_TWO_OUTPUTS, type BuiltType } from './state'
import { ensureSmelt } from './smelting'
import { ITEMS, type ItemType } from '../items/types'
import { chopTree, plantSaplingFromHand } from '../world/trees'
import { mineRock } from '../world/rocks'
import { startDig } from '../world/digging'
import { destroyPost, placePost, type PostDiagonal } from '../world/fences'
import { destroyGate, placeGate, toggleGate } from '../world/gates'
import { destroyTrough, placeTrough } from '../world/troughRules'
import { destroyCrate, placeCrateFromHand } from '../world/crateController'
import { destroyDecor, placeDecor } from '../world/decor'
import { pickUpFloor, placeFloor } from '../world/flooring'
import { connectPipe, destroyPipe } from '../world/pipes'
import { destroyPlot, placeDeed } from '../world/plots'
import { manacleBandit, pickUpBandit, putDownBandit, unmanacleBandit } from '../world/captives'
import { clickSlotRef, cursorToWorld, shiftSlot, unlockLockbox, type ShiftTarget, type SlotRef } from './slots'
import { acceptDeputy, craftAll, enterBuilding, leaveBuilding, sellAll, toggleAutoCraft, workFieldCell } from './buildingRules'
import { CHOP_COOLDOWN_MS, PLAYER_IFRAME_MS, fireGun, meleeDamage, startReload } from './combat'
import { coyoteHitAt, meleeCoyoteAt } from '../world/coyoteController'
import { banditHitIn, meleeBanditAt } from '../world/banditController'
import { CALL_FOLLOW_MS, CALL_RADIUS, cattleNear, findHonseAt, MOUNT_RANGE } from '../world/honse'
import { playerPos } from '../world/ropes'
import { throwRope, untieRope } from '../world/ropes'
import { DEFAULT_BULK_QTY, findShopRow, shopOnceFlag, shopRowOwned, shopRowVisible, type ShopId } from '../items/shops'

export type DevCheat =
  | { kind: 'item'; type: ItemType; count: number }
  | { kind: 'gold'; amount: number }
  | { kind: 'health'; amount: number }
  | { kind: 'speed'; value: number | null }

export type Intent =
  | { kind: 'bell-animal'; honseId: EntityId; slot: number }
  | { kind: 'eat'; slot: number }
  | { kind: 'buy-building'; plotId: EntityId; type: BuiltType }
  | { kind: 'upgrade-plot'; plotId: EntityId }
  | { kind: 'chop'; x: number; y: number }
  | { kind: 'mine'; x: number; y: number }
  | { kind: 'dig'; x: number; y: number }
  | { kind: 'place-post'; x: number; y: number; diagonal: PostDiagonal | null; tall?: boolean }
  | { kind: 'destroy-post'; x: number; y: number }
  | { kind: 'place-gate'; x: number; y: number; angle: number }
  | { kind: 'destroy-gate'; x: number; y: number }
  | { kind: 'toggle-gate'; x: number; y: number }
  | { kind: 'place-trough'; x: number; y: number }
  | { kind: 'destroy-trough'; x: number; y: number }
  | { kind: 'place-crate'; x: number; y: number }
  | { kind: 'destroy-crate'; x: number; y: number }
  | { kind: 'place-decor'; x: number; y: number }
  | { kind: 'destroy-decor'; x: number; y: number }
  | { kind: 'place-floor'; x: number; y: number }
  | { kind: 'pickup-floor'; x: number; y: number }
  | { kind: 'connect-pipe'; fromPlot: EntityId; toPlot: EntityId }
  | { kind: 'destroy-pipe'; x: number; y: number }
  | { kind: 'place-deed'; x: number; y: number }
  | { kind: 'destroy-plot'; x: number; y: number }
  | { kind: 'plant-sapling'; x: number; y: number }
  | { kind: 'manacle'; x: number; y: number }
  | { kind: 'unmanacle'; banditId: EntityId }
  | { kind: 'pick-up-bandit'; banditId: EntityId }
  | { kind: 'put-down-bandit' }
  | { kind: 'shop-buy'; shopId: ShopId; key: string; bulk: boolean }
  | { kind: 'slot-click'; ref: SlotRef; right: boolean }
  | { kind: 'slot-shift'; ref: SlotRef; to: ShiftTarget }
  | { kind: 'unlock-lockbox'; crateId: EntityId; from: SlotRef | null }
  | { kind: 'cursor-to-world'; x: number; y: number }
  | { kind: 'enter-building'; building: OpenBuilding }
  | { kind: 'leave-building' }
  | { kind: 'craft-all'; plotId: EntityId }
  | { kind: 'toggle-autocraft'; plotId: EntityId }
  | { kind: 'sell-all'; storeIndex: number }
  | { kind: 'field-cell'; plotId: EntityId; index: number }
  | { kind: 'accept-deputy'; structureIndex: number }
  | { kind: 'fire'; tx: number; ty: number }
  | { kind: 'reload' }
  | { kind: 'throw-rope'; tx: number; ty: number }
  | { kind: 'untie-rope'; x: number; y: number }
  | { kind: 'melee'; x: number; y: number }
  | { kind: 'mount' }
  | { kind: 'dismount' }
  | { kind: 'place-bandit-on-honse'; honseId: EntityId }
  | { kind: 'respawn' }
  | { kind: 'call-cattle'; radius: number }
  | { kind: 'dev-cheat'; cheat: DevCheat }
  | { kind: 'dialogue'; graphId: string; nodeId: string; phase: 'enter' | 'option' | 'close'; optionIndex?: number; npcX?: number; npcY?: number }

export function submitIntent(intent: Intent): boolean {
  if (isSimulating()) return applyIntent(LOCAL_PEER_ID, intent)
  return sendIntent(intent)
}

export function applyIntent(peerId: PeerId, intent: Intent): boolean {
  switch (intent.kind) {
    case 'bell-animal': return bellAnimal(peerId, intent.honseId, intent.slot)
    case 'eat': return getPlayer(peerId)?.eatFromSlot(intent.slot, sharedState.gameTime) != null
    case 'buy-building': return buyBuilding(peerId, intent.plotId, intent.type)
    case 'upgrade-plot': return upgradePlot(peerId, intent.plotId)
    case 'chop': return withPlayer(peerId, p => chopTree(p, intent.x, intent.y, sharedState.gameTime))
    case 'mine': return withPlayer(peerId, p => mineRock(p, intent.x, intent.y, sharedState.gameTime))
    case 'dig': return withPlayer(peerId, p => startDig(peerId, p, intent.x, intent.y, sharedState.gameTime))
    case 'place-post': return withPlayer(peerId, p => placePost(p, intent.x, intent.y, intent.diagonal, intent.tall))
    case 'destroy-post': return withPlayer(peerId, p => destroyPost(p, intent.x, intent.y, sharedState.gameTime))
    case 'place-gate': return withPlayer(peerId, p => placeGate(p, intent.x, intent.y, intent.angle))
    case 'destroy-gate': return withPlayer(peerId, p => destroyGate(p, intent.x, intent.y, sharedState.gameTime))
    case 'toggle-gate': return withPlayer(peerId, p => toggleGate(p, intent.x, intent.y))
    case 'place-trough': return withPlayer(peerId, p => placeTrough(p, intent.x, intent.y))
    case 'destroy-trough': return withPlayer(peerId, p => destroyTrough(p, intent.x, intent.y, sharedState.gameTime))
    case 'place-crate': return withPlayer(peerId, p => placeCrateFromHand(p, intent.x, intent.y))
    case 'destroy-crate': return withPlayer(peerId, p => destroyCrate(p, intent.x, intent.y, sharedState.gameTime))
    case 'place-decor': return withPlayer(peerId, p => placeDecor(p, intent.x, intent.y))
    case 'destroy-decor': return withPlayer(peerId, p => destroyDecor(p, intent.x, intent.y, sharedState.gameTime))
    case 'place-floor': return withPlayer(peerId, p => placeFloor(p, intent.x, intent.y))
    case 'pickup-floor': return withPlayer(peerId, p => pickUpFloor(p, intent.x, intent.y, sharedState.gameTime))
    case 'connect-pipe': return withPlayer(peerId, p => connectPipe(p, intent.fromPlot, intent.toPlot))
    case 'destroy-pipe': return withPlayer(peerId, p => destroyPipe(p, intent.x, intent.y, sharedState.gameTime))
    case 'place-deed': return withPlayer(peerId, p => placeDeed(p, intent.x, intent.y))
    case 'destroy-plot': return withPlayer(peerId, p => destroyPlot(p, intent.x, intent.y, sharedState.gameTime))
    case 'manacle': return withPlayer(peerId, p => manacleBandit(p, intent.x, intent.y))
    case 'unmanacle': return withPlayer(peerId, p => unmanacleBandit(p, intent.banditId))
    case 'pick-up-bandit': return withPlayer(peerId, p => pickUpBandit(p, intent.banditId))
    case 'put-down-bandit': return withPlayer(peerId, p => putDownBandit(p))
    case 'plant-sapling': return withPlayer(peerId, p => plantSaplingFromHand(p, intent.x, intent.y, sharedState.gameTime))
    case 'shop-buy': return shopBuy(peerId, intent.shopId, intent.key, intent.bulk)
    case 'slot-click': return withPlayer(peerId, p => clickSlotRef(p, intent.ref, intent.right))
    case 'slot-shift': return withPlayer(peerId, p => shiftSlot(p, intent.ref, intent.to))
    case 'unlock-lockbox': return withPlayer(peerId, p => unlockLockbox(p, intent.crateId, intent.from))
    case 'cursor-to-world': return withPlayer(peerId, p => cursorToWorld(p, intent.x, intent.y, sharedState.gameTime))
    case 'enter-building': return withPlayer(peerId, p => enterBuilding(p, intent.building))
    case 'leave-building': return withPlayer(peerId, p => leaveBuilding(p))
    case 'craft-all': return withPlayer(peerId, p => craftAll(p, intent.plotId))
    case 'toggle-autocraft': return withPlayer(peerId, p => toggleAutoCraft(p, intent.plotId, sharedState.gameTime))
    case 'sell-all': return withPlayer(peerId, p => sellAll(p, intent.storeIndex))
    case 'field-cell': return withPlayer(peerId, p => workFieldCell(p, intent.plotId, intent.index, sharedState.gameTime))
    case 'accept-deputy': return withPlayer(peerId, p => acceptDeputy(p, intent.structureIndex))
    case 'fire': return withPlayer(peerId, p => fireGun(peerId, p, intent.tx, intent.ty))
    case 'reload': return withPlayer(peerId, p => startReload(p))
    case 'throw-rope': return withPlayer(peerId, p => throwRope(peerId, p, intent.tx, intent.ty))
    case 'untie-rope': return withPlayer(peerId, p => untieRope(p, intent.x, intent.y, TOOL_RANGE))
    case 'melee': return withPlayer(peerId, p => meleeAttack(p, intent.x, intent.y))
    case 'mount': return withPlayer(peerId, p => mountHonse(p))
    case 'dismount': return withPlayer(peerId, p => dismountPlayer(p))
    case 'place-bandit-on-honse': return withPlayer(peerId, p => placeBanditOnHonse(p, intent.honseId))
    case 'respawn': return withPlayer(peerId, p => respawn(p))
    case 'call-cattle': return withPlayer(peerId, p => callCattle(peerId, p, intent.radius))
    case 'dev-cheat': return withPlayer(peerId, p => applyDevCheat(p, intent.cheat))
    case 'dialogue': return withPlayer(peerId, p => applyDialogue(p, intent))
  }
}

function buyBuilding(peerId: PeerId, plotId: EntityId, type: BuiltType): boolean {
  const player = getPlayer(peerId)
  const plot = sharedState.plots.get(plotId)
  if (!player || !plot || plot.built !== 'empty') return false
  if (!player.trySpend(BUILDINGS[type].cost)) return false
  buildOnPlot(plot, type, sharedState.gameTime)
  plot.ownerPeerId = peerId
  return true
}

function bellAnimal(peerId: PeerId, honseId: EntityId, slot: number): boolean {
  const player = getPlayer(peerId)
  const honse = sharedState.honses.get(honseId)
  if (!player || !honse || honse.dying || honse.belled) return false
  if (!HONSE_TRAITS[honse.species].bellable) return false
  const stack = player.inventory[slot]
  if (!stack || stack.type !== 'bell') return false
  if (!player.canReach(honse.x, honse.y, TOOL_RANGE)) return false
  stack.count -= 1
  if (stack.count <= 0) player.inventory[slot] = null
  honse.belled = true
  return true
}

function upgradePlot(peerId: PeerId, plotId: EntityId): boolean {
  const player = getPlayer(peerId)
  const plot = sharedState.plots.get(plotId)
  if (!player || !plot || plot.built === 'empty') return false
  if (plot.built === 'workshop' && plot.level >= TIER_TWO_LEVEL) return false
  if (!player.trySpend(getUpgradeCost(plot.level, plot.built))) return false
  plot.level++
  if (plot.level === TIER_TWO_LEVEL && plot.built === 'workshop' && plot.craftInputs) {
    while (plot.craftInputs.length < WORKSHOP_TIER_TWO_SLOTS) plot.craftInputs.push(null)
  }
  if (plot.level === TIER_TWO_LEVEL && BUILDINGS[plot.built].smelting) {
    const smelt = ensureSmelt(plot)
    while (smelt.outputs.length < SMELTER_TIER_TWO_OUTPUTS) smelt.outputs.push(null)
  }
  return true
}

function shopBuy(peerId: PeerId, shopId: ShopId, key: string, bulk: boolean): boolean {
  const player = getPlayer(peerId)
  const row = findShopRow(shopId, key)
  if (!player || !row || !shopRowVisible(player, row) || shopRowOwned(player, shopId, row)) return false
  if (row.kind === 'unlock') {
    if (bulk || !player.trySpend(row.price)) return false
    if (row.unlock === 'pipe') player.hasPipeUnlock = true
    else player.unlockedBuildings.add(row.unlock)
    return true
  }
  if (bulk && ITEMS[row.type].maxStack <= 1) return false
  const qty = bulk ? row.bulkQty ?? DEFAULT_BULK_QTY : row.singleQty ?? 1
  if (!player.trySpend(row.price * qty)) return false
  const added = player.inventoryAddAnywhere({ type: row.type, count: qty })
  if (added < qty) player.addGold((qty - added) * row.price)
  if (added === 0) return false
  if (row.once) player.flags.add(shopOnceFlag(shopId, row))
  return true
}

function inMountRange(p: PlayerState, x: number, y: number): boolean {
  const dx = x - p.playerX
  const dy = y - p.playerY
  return dx * dx + dy * dy <= MOUNT_RANGE * MOUNT_RANGE
}

function mountHonse(p: PlayerState): boolean {
  if (p.mounted !== null || p.interior) return false
  const ridden = mountedHonseIds()
  for (const h of sharedState.honses.values()) {
    if (!HONSE_TRAITS[h.species].mountable || ridden.has(h.id)) continue
    if (!inMountRange(p, h.x, h.y)) continue
    const rider = sharedState.honseBanditRiders.get(h.id)
    if (rider) {
      sharedState.honseBanditRiders.delete(h.id)
      p.carriedBandit = rider
      return true
    }
    p.mounted = h.id
    return true
  }
  return false
}

export function dismountPlayer(p: PlayerState): boolean {
  if (p.mounted === null) return false
  const h = sharedState.honses.get(p.mounted)
  if (h) h.tame = true
  p.mounted = null
  return true
}

function placeBanditOnHonse(p: PlayerState, honseId: EntityId): boolean {
  const h = sharedState.honses.get(honseId)
  if (!h || !p.carriedBandit || sharedState.honseBanditRiders.has(honseId)) return false
  if (!inMountRange(p, h.x, h.y)) return false
  sharedState.honseBanditRiders.set(honseId, p.carriedBandit)
  p.carriedBandit = null
  return true
}

function respawn(p: PlayerState): boolean {
  if (p.health !== 0) return false
  p.health = p.maxHealth
  p.invulnerableUntil = sharedState.gameTime + PLAYER_IFRAME_MS
  p.knockbackUntil = 0
  return true
}

function queueNpcCommands(commands: WorldCommand[] | undefined) {
  if (commands) sharedState.npcCommands.push(...commands)
}

function applyDialogue(p: PlayerState, intent: Extract<Intent, { kind: 'dialogue' }>): boolean {
  const node = DIALOGUE_GRAPHS[intent.graphId]?.nodes[intent.nodeId]
  if (!node) return false
  const ctx: DialogueContext = { state, player: p, npcX: intent.npcX, npcY: intent.npcY }
  switch (intent.phase) {
    case 'enter':
      node.onEnter?.(ctx)
      return true
    case 'close':
      queueNpcCommands(node.commands)
      return true
    case 'option': {
      const option = intent.optionIndex === undefined ? undefined : node.options?.[intent.optionIndex]
      if (!option || (option.require && !option.require(ctx))) return false
      option.effect?.(ctx)
      queueNpcCommands(node.commands)
      queueNpcCommands(option.commands)
      return true
    }
  }
}

export function meleeTargetAt(p: PlayerState, x: number, y: number): boolean {
  const held = p.inventory[p.selectedInventorySlot]
  if (meleeDamage(held ? ITEMS[held.type] : undefined) <= 0) return false
  if (sharedState.gameTime - p.lastSwingAt < CHOP_COOLDOWN_MS) return false
  const from = playerPos(p)
  const dx = x - from.x
  const dy = y - from.y
  if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
  const space = p.interior?.key
  if (space === undefined && coyoteHitAt(x, y)) return true
  if (banditHitIn(space, x, y)) return true
  return space === undefined && !!findHonseAt(sharedState.honses, x, y, p.mounted)
}

function meleeAttack(p: PlayerState, x: number, y: number): boolean {
  if (!meleeTargetAt(p, x, y)) return false
  const held = p.inventory[p.selectedInventorySlot]
  const damage = meleeDamage(held ? ITEMS[held.type] : undefined)
  const now = sharedState.gameTime
  const from = playerPos(p)
  const space = p.interior?.key
  let hit = false
  if (space === undefined && meleeCoyoteAt(x, y, damage, from.x, from.y)) hit = true
  else if (meleeBanditAt(space, x, y, damage, from.x, from.y)) hit = true
  else if (space === undefined) {
    const h = findHonseAt(sharedState.honses, x, y, p.mounted)
    if (h) {
      sharedState.honseHits.push({ honseId: h.id, damage, fromX: from.x, fromY: from.y })
      hit = true
    }
  }
  if (!hit) return false
  p.lastSwingAt = now
  return true
}

function callCattle(peerId: PeerId, p: PlayerState, radius: number): boolean {
  if (p.interior) return false
  const from = playerPos(p)
  const called = cattleNear(sharedState.honses, from.x, from.y, Math.min(radius, CALL_RADIUS))
  for (const h of called) {
    h.calledBy = peerId
    h.calledUntil = sharedState.gameTime + CALL_FOLLOW_MS
  }
  return called.length > 0
}

function applyDevCheat(p: PlayerState, cheat: DevCheat): boolean {
  switch (cheat.kind) {
    case 'item': return p.inventoryAddAnywhere({ type: cheat.type, count: cheat.count }) > 0
    case 'gold': p.addGold(cheat.amount); return true
    case 'health': p.changeHealth(cheat.amount); return true
    case 'speed': p.playerSpeedOverride = cheat.value; return true
  }
}

function withPlayer(peerId: PeerId, act: (player: PlayerState) => boolean): boolean {
  const player = getPlayer(peerId)
  return player ? act(player) : false
}
