import { state, BUILDINGS, type PlotState } from '../game/state'
import { sharedState, type EntityId, type Pipe } from '../game/sharedState'
import { ITEMS, cloneStack, type ItemStack } from '../items/types'
import { TOOL_RANGE } from '../game/ItemActionController'

import { pushToSmeltingPlot, peekSmeltingOutput, takeSmeltingOutput } from '../game/smelting'
import { PLOT_SPACING } from './plotConstants'
import { pointToSegmentDist } from './geometry'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import type { PlayerState } from '../game/playerState'

const PIPE_HIT_DIST = 12
const PIPE_REACH = 44
const PIPE_TICK_MS = 2000
const PIPE_ITEMS_PER_TICK = 1

export function pipeMidpoint(pipe: Pipe): { x: number; y: number } | null {
  const a = state.plots.get(pipe.fromPlot)
  const b = state.plots.get(pipe.toPlot)
  if (!a || !b) return null
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

export function plotsAdjacent(a: EntityId, b: EntityId): boolean {
  const A = state.plots.get(a)
  const B = state.plots.get(b)
  if (!A || !B) return false
  const dc = Math.round(Math.abs(A.x - B.x) / PLOT_SPACING)
  const dr = Math.round(Math.abs(A.y - B.y) / PLOT_SPACING)
  return Math.max(dr, dc) === 1
}

export function builtPlotNear(x: number, y: number): EntityId | null {
  const reachSq = PIPE_REACH * PIPE_REACH
  let best: EntityId | null = null
  let bestSq = Infinity
  for (const plot of state.plots.values()) {
    if (plot.built === 'empty') continue
    const dx = x - plot.x
    const dy = y - plot.y
    const d = dx * dx + dy * dy
    if (d <= reachSq && d < bestSq) {
      best = plot.id
      bestSq = d
    }
  }
  return best
}

export function findPipeAt(x: number, y: number): EntityId | null {
  let best: EntityId | null = null
  let bestDist = Infinity
  for (const pipe of state.pipes.values()) {
    const a = state.plots.get(pipe.fromPlot)
    const b = state.plots.get(pipe.toPlot)
    if (!a || !b) continue
    const d = pointToSegmentDist(x, y, a.x, a.y, b.x, b.y)
    if (d <= PIPE_HIT_DIST && d < bestDist) {
      best = pipe.id
      bestDist = d
    }
  }
  return best
}

export function connectPipe(player: PlayerState, fromPlot: EntityId, toPlot: EntityId): boolean {
  if (player.interior || !player.playerInWorld) return false
  if (fromPlot === toPlot || !plotsAdjacent(fromPlot, toPlot)) return false
  const from = state.plots.get(fromPlot)
  const to = state.plots.get(toPlot)
  if (!from || !to || from.built === 'empty' || to.built === 'empty') return false
  for (const p of state.pipes.values()) {
    if ((p.fromPlot === fromPlot && p.toPlot === toPlot) || (p.fromPlot === toPlot && p.toPlot === fromPlot)) return false
  }
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || held.type !== 'pipe') return false
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  const pipe: Pipe = { id: sharedState.allocateId(), fromPlot, toPlot }
  state.pipes.set(pipe.id, pipe)
  return true
}

export function removePipe(id: EntityId): boolean {
  const pipe = state.pipes.get(id)
  if (!pipe) return false
  const mid = pipeMidpoint(pipe)
  state.pipes.delete(id)
  if (mid) spawnDrop(state.droppedItems, IDENTITY_SPACE, mid.x, mid.y, { type: 'pipe', count: 1 }, undefined, 0)
  return true
}

export function removePipesForPlot(plotId: EntityId): void {
  for (const p of [...state.pipes.values()]) {
    if (p.fromPlot === plotId || p.toPlot === plotId) removePipe(p.id)
  }
}

export function destroyPipe(player: PlayerState, x: number, y: number, now: number): boolean {
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  const id = findPipeAt(x, y)
  if (id === null || !removePipe(id)) return false
  player.lastSwingAt = now
  return true
}

export function stepPipes(now: number): void {
  if (now - sharedState.lastPipeTickAt < PIPE_TICK_MS) return
  sharedState.lastPipeTickAt = now
  const sendable = new Map<EntityId, number>()
  for (const pipe of state.pipes.values()) {
    if (sendable.has(pipe.fromPlot)) continue
    const from = state.plots.get(pipe.fromPlot)
    const avail = from ? peekSource(from) : null
    sendable.set(pipe.fromPlot, avail ? avail.count : 0)
  }
  for (const pipe of state.pipes.values()) {
    const from = state.plots.get(pipe.fromPlot)
    const to = state.plots.get(pipe.toPlot)
    if (!from || !to || from.built === 'empty' || to.built === 'empty') continue
    const avail = peekSource(from)
    if (!avail) continue
    const budget = sendable.get(pipe.fromPlot) ?? 0
    if (budget <= 0) continue
    const want = Math.min(PIPE_ITEMS_PER_TICK, avail.count, budget)
    const accepted = pushToPlot(to, avail, want, from.id)
    if (accepted > 0) {
      takeFromSource(from, accepted)
      sendable.set(pipe.fromPlot, budget - accepted)
    }
  }
}

function peekSource(plot: PlotState): ItemStack | null {
  if (plot.built === 'mill' || plot.built === 'well') return plot.output ?? null
  if (plot.built === 'workshop') return plot.craftOutput ?? null
  if (plot.built === 'storage' && plot.storageContents) {
    for (const s of plot.storageContents) {
      if (s && s.count > 0) return s
    }
  }
  if (plot.built !== 'empty' && BUILDINGS[plot.built].smelting) return peekSmeltingOutput(plot)
  return null
}

function takeFromSource(plot: PlotState, count: number) {
  let remaining = count
  const drain = (slot: ItemStack | null | undefined): ItemStack | null => {
    if (!slot) return null
    const take = Math.min(slot.count, remaining)
    slot.count -= take
    remaining -= take
    return slot.count <= 0 ? null : slot
  }
  if (plot.built === 'mill' || plot.built === 'well') {
    plot.output = drain(plot.output)
  } else if (plot.built === 'workshop') {
    plot.craftOutput = drain(plot.craftOutput)
  } else if (plot.built === 'storage' && plot.storageContents) {
    for (let i = 0; i < plot.storageContents.length && remaining > 0; i++) {
      const s = plot.storageContents[i]
      if (s && s.count > 0) plot.storageContents[i] = drain(s)
    }
  } else if (plot.built !== 'empty' && BUILDINGS[plot.built].smelting && plot.smelt) {
    takeSmeltingOutput(plot, remaining)
    remaining = 0
  }
}

function pushToPlot(plot: PlotState, source: Readonly<ItemStack>, count: number, fromPlot: EntityId): number {
  const type = source.type
  const cap = ITEMS[type].maxStack
  let remaining = count
  let accepted = 0

  if (plot.built === 'workshop') {
    if (!plot.craftInputs) plot.craftInputs = [null, null]
    const inputs = plot.craftInputs
    if (!plot.craftInputSources) plot.craftInputSources = inputs.map(() => null)
    while (plot.craftInputSources.length < inputs.length) plot.craftInputSources.push(null)
    const sources = plot.craftInputSources
    let slot = sources.indexOf(fromPlot)
    if (slot === -1) {
      for (let i = 0; i < inputs.length; i++) {
        if (inputs[i] === null && sources[i] === null) { slot = i; break }
      }
    }
    if (slot === -1) return 0
    const existing = inputs[slot]
    if (existing && (existing.type !== type || existing.rarity !== source.rarity)) return 0
    const have = existing ? existing.count : 0
    const room = cap - have
    if (room <= 0) return 0
    const move = Math.min(room, remaining)
    if (existing) existing.count += move
    else inputs[slot] = cloneStack(source, move)
    sources[slot] = fromPlot
    return move
  }

  const pushToSlotArray = (slots: (ItemStack | null)[]): number => {
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      const s = slots[i]
      if (s && s.type === type && s.rarity === source.rarity && s.count < cap) {
        const move = Math.min(cap - s.count, remaining)
        s.count += move
        remaining -= move
        accepted += move
      }
    }
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      if (slots[i] === null) {
        const move = Math.min(cap, remaining)
        slots[i] = cloneStack(source, move)
        remaining -= move
        accepted += move
      }
    }
    return accepted
  }

  if (plot.built === 'storage' && plot.storageContents) return pushToSlotArray(plot.storageContents)
  if (plot.built === 'depot' && plot.depotContents) return pushToSlotArray(plot.depotContents)
  if (plot.built === 'empty') return 0
  const cfg = BUILDINGS[plot.built].smelting
  return cfg ? pushToSmeltingPlot(plot, source, remaining, cfg) : 0
}
