import { ITEMS, cloneStack, createBagContents, isBag, type ItemStack, type ItemType } from '../items/types'
import { BUILDINGS, DEPOT_SLOT_COUNT, getPlotSlotCap, getStorageSlotCount, state, type PlotState } from './state'
import type { EntityId, PlacedCrate } from './sharedState'
import { ensureSmelt } from './smelting'
import { consumeCraft, previewCraft } from '../items/recipes'
import type { PlayerState } from './playerState'
import { CRATE_RANGE } from './ItemActionController'
import { BODY_LOOT_RANGE } from '../world/bandit'
import { captiveInReach } from '../world/captives'
import { isLockbox, LOCKBOX_KEY } from '../items/lootTables'
import { dropInto } from '../world/crateController'
import { plantSaplingFromStack } from '../world/trees'

export interface Slot {
  peek(): Readonly<ItemStack> | null
  take(count: number): ItemStack | null
  offer(stack: Readonly<ItemStack>): number
  restore(stack: Readonly<ItemStack>): number
  accepts(item: ItemType): boolean
}

export type ContainerRef =
  | { kind: 'inventory'; start?: number; end?: number }
  | { kind: 'bag'; bagSlot: number }
  | { kind: 'crate'; id: EntityId }
  | { kind: 'body'; id: EntityId }
  | { kind: 'captive'; id: EntityId }
  | { kind: 'plot-storage'; plotId: EntityId }
  | { kind: 'plot-output'; plotId: EntityId }
  | { kind: 'smelt-fuel'; plotId: EntityId }
  | { kind: 'smelt-ore'; plotId: EntityId }
  | { kind: 'smelt-output'; plotId: EntityId }
  | { kind: 'craft-input'; plotId: EntityId }
  | { kind: 'craft-output'; plotId: EntityId }
  | { kind: 'well'; index: number }
  | { kind: 'store'; index: number }

export interface SlotRef {
  container: ContainerRef
  index: number
}

export type ShiftTarget = ContainerRef | { kind: 'carried' } | { kind: 'building' }

function storageSlot(
  getStack: () => ItemStack | null,
  setStack: (s: ItemStack | null) => void,
  slotCap: (itemType: ItemType) => number = (itemType) => ITEMS[itemType].maxStack,
): Slot {
  const offer = (stack: Readonly<ItemStack>): number => {
    const cur = getStack()
    const cap = slotCap(stack.type)
    if (!cur) {
      const moved = Math.min(cap, stack.count)
      setStack(cloneStack(stack as ItemStack, moved))
      return moved
    }
    if (cur.type !== stack.type || cur.rarity !== stack.rarity) return 0
    const moved = Math.min(cap - cur.count, stack.count)
    if (moved <= 0) return 0
    cur.count += moved
    return moved
  }
  return {
    peek: getStack,
    accepts: (itemType) => {
      const cur = getStack()
      return cur === null || cur.type === itemType
    },
    take: (count) => {
      const cur = getStack()
      if (!cur) return null
      const n = Math.min(count, cur.count)
      if (n <= 0) return null
      const taken = cloneStack(cur, n)
      cur.count -= n
      if (cur.count <= 0) setStack(null)
      return taken
    },
    offer,
    restore: offer,
  }
}

function arraySlot(arr: (ItemStack | null)[], i: number, cap?: (itemType: ItemType) => number): Slot {
  return storageSlot(() => arr[i] ?? null, (s) => { arr[i] = s }, cap)
}

function arraySlots(arr: (ItemStack | null)[], start: number, end: number, cap?: (itemType: ItemType) => number): Slot[] {
  const out: Slot[] = []
  for (let i = start; i < end; i++) out.push(arraySlot(arr, i, cap))
  return out
}

function filtered(base: Slot, allow: (itemType: ItemType) => boolean, allowStack: (stack: Readonly<ItemStack>) => boolean = () => true): Slot {
  const offer = (stack: Readonly<ItemStack>) => allow(stack.type) && allowStack(stack) ? base.offer(stack) : 0
  return { ...base, accepts: (itemType) => allow(itemType) && base.accepts(itemType), offer, restore: offer }
}

function takeOnly(getStack: () => ItemStack | null, setStack: (s: ItemStack | null) => void): Slot {
  const base = storageSlot(getStack, setStack)
  return { ...base, accepts: () => false, offer: () => 0, restore: storageSlot(getStack, setStack, () => Infinity).offer }
}

function craftOutputSlot(plot: PlotState, player: PlayerState): Slot {
  const getStack = () => plot.craftOutput ?? null
  const stored = storageSlot(getStack, (s) => { plot.craftOutput = s }, () => Infinity)
  return {
    peek: () => plot.autoCraft ? getStack() : getStack() ?? previewCraft(plot),
    accepts: () => false,
    offer: () => 0,
    take: (count) => {
      if (plot.craftOutput) return stored.take(count)
      const preview = previewCraft(plot)
      return preview && preview.count <= count ? consumeCraft(plot, player) : null
    },
    restore: stored.offer,
  }
}

function wellSlot(well: { water: number }): Slot {
  const offer = (stack: Readonly<ItemStack>) => {
    if (stack.type !== 'water' || stack.rarity) return 0
    const moved = Math.min(ITEMS.water.maxStack - well.water, stack.count)
    if (moved <= 0) return 0
    well.water += moved
    return moved
  }
  return {
    peek: () => well.water > 0 ? { type: 'water', count: well.water } : null,
    accepts: (itemType) => itemType === 'water',
    take: (count) => {
      const moved = Math.min(count, well.water)
      if (moved <= 0) return null
      well.water -= moved
      return { type: 'water', count: moved }
    },
    offer,
    restore: offer,
  }
}

function buildingDef(plot: PlotState) {
  return plot.built === 'empty' ? undefined : BUILDINGS[plot.built]
}

export function openPlot(player: PlayerState, plotId: EntityId): PlotState | null {
  const open = player.openBuilding
  if (open?.kind !== 'plot' || open.plotId !== plotId) return null
  return state.plots.get(plotId) ?? null
}

function distribute(stack: ItemStack, slots: Slot[]) {
  for (const s of slots) {
    if (stack.count <= 0) break
    const existing = s.peek()
    if (!existing || existing.type !== stack.type || existing.rarity !== stack.rarity) continue
    stack.count -= s.offer(stack)
  }
  for (const s of slots) {
    if (stack.count <= 0) break
    if (!s.accepts(stack.type)) continue
    stack.count -= s.offer(stack)
  }
}

export function crateInReach(player: PlayerState, id: EntityId): PlacedCrate | null {
  const crate = state.placedCrates.get(id)
  if (!crate) return null
  return player.canReach(crate.x, crate.y, CRATE_RANGE, crate.interior) ? crate : null
}

export function containerContents(player: PlayerState, ref: ContainerRef): (ItemStack | null)[] | null {
  switch (ref.kind) {
    case 'inventory': return player.inventory
    case 'bag': {
      const bag = player.inventory[ref.bagSlot]
      if (!bag || !isBag(bag.type)) return null
      if (!bag.contents) bag.contents = createBagContents(bag.type)
      return bag.contents
    }
    case 'crate': {
      const crate = crateInReach(player, ref.id)
      if (!crate || (isLockbox(crate.item) && !crate.unlocked)) return null
      return crate.contents
    }
    case 'body': {
      const body = state.banditBodies.get(ref.id)
      if (!body || !player.canReach(body.x, body.y, BODY_LOOT_RANGE, body.interiorKey)) return null
      return body.contents
    }
    case 'captive': return captiveInReach(player, ref.id)?.contents ?? null
    default: return null
  }
}

export function containerSlots(player: PlayerState, ref: ContainerRef): Slot[] | null {
  switch (ref.kind) {
    case 'inventory': return arraySlots(player.inventory, ref.start ?? 0, ref.end ?? player.inventory.length)
    case 'bag':
    case 'crate':
    case 'body':
    case 'captive': {
      const arr = containerContents(player, ref)
      return arr ? arraySlots(arr, 0, arr.length) : null
    }
    case 'plot-storage': {
      const plot = openPlot(player, ref.plotId)
      const arr = plot?.built === 'depot' ? plot.depotContents : plot?.storageContents
      if (!plot || !arr) return null
      return arraySlots(arr, 0, plot.built === 'depot' ? DEPOT_SLOT_COUNT : getStorageSlotCount(plot.level))
    }
    case 'plot-output': {
      const plot = openPlot(player, ref.plotId)
      const produces = plot ? buildingDef(plot)?.producesItem : undefined
      if (!plot || !produces) return null
      const base = storageSlot(() => plot.output, (s) => { plot.output = s }, (t) => getPlotSlotCap(plot, t))
      return [filtered(base, (t) => t === produces)]
    }
    case 'smelt-fuel':
    case 'smelt-ore': {
      const plot = openPlot(player, ref.plotId)
      const cfg = plot ? buildingDef(plot)?.smelting : undefined
      if (!plot || !cfg) return null
      const smelt = ensureSmelt(plot)
      if (ref.kind === 'smelt-fuel') return [filtered(storageSlot(() => smelt.fuel, (s) => { smelt.fuel = s }), cfg.isFuel)]
      return [filtered(storageSlot(() => smelt.input, (s) => { smelt.input = s }), (t) => t in cfg.recipes)]
    }
    case 'smelt-output': {
      const plot = openPlot(player, ref.plotId)
      if (!plot || !buildingDef(plot)?.smelting) return null
      const smelt = ensureSmelt(plot)
      return smelt.outputs.map((_, i) => takeOnly(() => smelt.outputs[i] ?? null, (s) => { smelt.outputs[i] = s }))
    }
    case 'craft-input': {
      const inputs = openPlot(player, ref.plotId)?.craftInputs
      return inputs ? arraySlots(inputs, 0, inputs.length).map(slot => filtered(slot, (t) => !isBag(t))) : null
    }
    case 'craft-output': {
      const plot = openPlot(player, ref.plotId)
      return plot?.built === 'workshop' ? [craftOutputSlot(plot, player)] : null
    }
    case 'well': {
      const open = player.openBuilding
      const well = state.worldWells[ref.index]
      return open?.kind === 'well' && open.index === ref.index && well ? [wellSlot(well)] : null
    }
    case 'store': {
      const open = player.openBuilding
      if (open?.kind !== 'store' || open.index !== ref.index) return null
      const slots = player.getGeneralStoreSlots(ref.index)
      return arraySlots(slots, 0, slots.length).map(slot => filtered(
        slot,
        (t) => (ITEMS[t].sellPrice ?? 0) > 0,
        (stack) => !(isBag(stack.type) && stack.contents?.some(c => c !== null)),
      ))
    }
  }
}

function buildingSlots(player: PlayerState): Slot[] | null {
  const open = player.openBuilding
  if (!open) return null
  if (open.kind === 'well') return containerSlots(player, { kind: 'well', index: open.index })
  if (open.kind === 'store') return containerSlots(player, { kind: 'store', index: open.index })
  const out: Slot[] = []
  for (const kind of ['plot-storage', 'smelt-fuel', 'smelt-ore', 'craft-input', 'plot-output'] as const) {
    out.push(...(containerSlots(player, { kind, plotId: open.plotId }) ?? []))
  }
  return out
}

export function resolveSlot(player: PlayerState, ref: SlotRef): Slot | null {
  return containerSlots(player, ref.container)?.[ref.index] ?? null
}

function clickSlot(player: PlayerState, slot: Slot, right: boolean): boolean {
  const held = player.cursor
  if (!held) {
    const peek = slot.peek()
    if (!peek) return false
    const taken = slot.take(right ? Math.ceil(peek.count / 2) : peek.count)
    if (!taken) return false
    player.cursor = taken
    return true
  }
  if (right) {
    if (!slot.accepts(held.type)) return false
    const accepted = slot.offer(cloneStack(held, 1))
    if (accepted <= 0) return false
    takeFromCursor(player, accepted)
    return true
  }
  if (slot.accepts(held.type)) {
    const accepted = slot.offer(held)
    if (accepted > 0) {
      takeFromCursor(player, accepted)
      return true
    }
  }
  const existing = slot.peek()
  if (!existing) return false
  if (existing.type === held.type && existing.rarity === held.rarity) {
    const room = ITEMS[held.type].maxStack - held.count
    if (room <= 0) return false
    const lifted = slot.take(Math.min(room, existing.count))
    if (!lifted) return false
    held.count += lifted.count
    return true
  }
  const lifted = slot.take(existing.count)
  if (!lifted) return false
  if (slot.offer(held) < held.count) {
    slot.restore(lifted)
    return false
  }
  player.cursor = lifted
  return true
}

function takeFromCursor(player: PlayerState, count: number) {
  const held = player.cursor
  if (!held) return
  held.count -= count
  if (held.count <= 0) player.cursor = null
}

export function clickSlotRef(player: PlayerState, ref: SlotRef, right: boolean): boolean {
  const slot = resolveSlot(player, ref)
  return slot !== null && clickSlot(player, slot, right)
}

export function shiftSlot(player: PlayerState, from: SlotRef, to: ShiftTarget): boolean {
  const src = resolveSlot(player, from)
  const peek = src?.peek()
  if (!src || !peek) return false
  const dst = to.kind === 'carried' ? null : to.kind === 'building' ? buildingSlots(player) : containerSlots(player, to)
  if (to.kind !== 'carried' && !dst) return false
  const stack = src.take(peek.count)
  if (!stack) return false
  const before = stack.count
  if (dst) distribute(stack, dst)
  else player.inventoryAddAnywhere(stack)
  if (stack.count > 0) src.restore(stack)
  return stack.count < before
}

export function unlockLockbox(player: PlayerState, crateId: EntityId, from: SlotRef | null): boolean {
  const crate = crateInReach(player, crateId)
  if (!crate || crate.unlocked || !isLockbox(crate.item)) return false
  const slot = from ? resolveSlot(player, from) : null
  const key = from ? slot?.peek() : player.cursor
  if (!key || key.type !== LOCKBOX_KEY[crate.item]) return false
  if (slot) slot.take(1)
  else takeFromCursor(player, 1)
  crate.unlocked = true
  return true
}

export function cursorToWorld(player: PlayerState, x: number, y: number, now: number): boolean {
  const stack = player.cursor
  if (!stack || (!player.interior && !player.playerInWorld)) return false
  if (plantSaplingFromStack(player, stack, x, y, now)) {
    if (stack.count <= 0) player.cursor = null
    return true
  }
  const drop = dropInto(player.interior?.key)
  if (!drop) return false
  player.cursor = null
  drop(x, y, stack)
  return true
}
