import { ITEMS, type ItemType } from '../items/types'
import { consumeCraft, previewCraft } from '../items/recipes'
import { BUILDINGS, WORLD_WELL_CAP, getEffectiveTickMs, getPlotSlotCap, getStorageCap, rollDepotOrder, state, type PlotState } from './state'
import { sharedState, type FieldCell } from './sharedState'
import { findPlayer, getPlayers, type PeerId } from './playerState'
import { tickSmeltingPlot } from './smelting'
import { growSaplings, chopTree } from '../world/trees'
import { mineRock } from '../world/rocks'
import { CHOP_COOLDOWN_MS, refillIfReloaded } from './combat'
import { collectCoins, stepDigs } from '../world/digging'
import { stepPipes } from '../world/pipes'
import { IDENTITY_SPACE, stepDrops, type DropCollector, type DropSpace } from '../world/droppedItems'
import { interiorLayout, INTERIOR_PICKUP_ATTRACT_RADIUS, INTERIOR_PICKUP_RADIUS } from './interiors'

const OVERWORLD_DROP_SPACE: DropSpace = { toWorld: IDENTITY_SPACE, toStored: IDENTITY_SPACE, pickupRadius: 18, attractRadius: 30 }
const FIELD_STAGE_MS = 25_000
const FIELD_STAGES = ['planted', 'sprouting', 'growing', 'mature'] as const
const MS_PER_SECOND = 1000
const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60

export function formatGameTime(ms: number): string {
  const total = Math.floor(ms / MS_PER_SECOND)
  const s = total % SECONDS_PER_MINUTE
  const m = Math.floor(total / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR
  const h = Math.floor(total / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR))
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function advanceClock(dt: number): boolean {
  if (state.paused) return false
  state.gameTime += dt
  return true
}

export function stepWorld(dt: number) {
  if (!advanceClock(dt)) return
  const now = state.gameTime
  growSaplings(now, state.timeMultiplier)
  stepDigs(now)
  for (const plot of state.plots.values()) tickPlot(plot, now)
  tickWorldWells(now)
  stepPipes(now)
  settleDepotOrders()
  stepPickups(now)
  for (const p of getPlayers().values()) {
    p.expireTempHearts(now)
    refillIfReloaded(p)
  }
  for (const p of getPlayers().values()) {
    if (!p.sustainedAction) continue
    if (now - p.lastSwingAt < CHOP_COOLDOWN_MS) continue
    const { kind, x, y } = p.sustainedAction
    if (kind === 'mine') mineRock(p, x, y, now)
    else chopTree(p, x, y, now)
  }
}

function tickPlot(plot: PlotState, now: number) {
  if (plot.built === 'empty') return
  const def = BUILDINGS[plot.built]
  if (def.smelting) tickSmeltingPlot(plot, now, def.smelting)
  if (def.producesItem && def.itemTickMs) tickProducer(plot, def.producesItem, def.itemTickMs, now)
  if (plot.built === 'workshop' && plot.autoCraft) tickAutoCraft(plot, now)
  if (plot.fieldCells) growFieldCells(plot.fieldCells, now)
}

function tickProducer(plot: PlotState, produces: ItemType, itemTickMs: number, now: number) {
  const itemTick = getEffectiveTickMs(itemTickMs, plot.level)
  const cap = getStorageCap(plot.level)
  const out = plot.output
  if (out !== null && (out.type !== produces || out.count >= cap)) {
    plot.lastItemTickAt = now
    return
  }
  const ticks = Math.floor((now - plot.lastItemTickAt) / itemTick)
  if (ticks <= 0) return
  const add = Math.min(cap - (out?.count ?? 0), ticks)
  if (add > 0) {
    if (out) out.count += add
    else plot.output = { type: produces, count: add }
  }
  plot.lastItemTickAt += ticks * itemTick
}

function tickAutoCraft(plot: PlotState, now: number) {
  const preview = previewCraft(plot)
  const out = plot.craftOutput
  if (!preview || (out && (out.type !== preview.type || out.count + preview.count > getPlotSlotCap(plot, preview.type)))) {
    plot.lastItemTickAt = now
    return
  }
  const craftMs = getEffectiveTickMs(BUILDINGS.workshop.tickMs, plot.level)
  if (now - plot.lastItemTickAt < craftMs) return
  const result = consumeCraft(plot, plot.ownerPeerId ? findPlayer(plot.ownerPeerId) : undefined)
  if (result) {
    if (out && out.type === result.type) out.count += result.count
    else plot.craftOutput = result
  }
  plot.lastItemTickAt += craftMs
}

function growFieldCells(cells: FieldCell[], now: number) {
  for (const cell of cells) {
    const stage = FIELD_STAGES.indexOf(cell.state as typeof FIELD_STAGES[number])
    if (stage < 0) continue
    const reached = Math.min(FIELD_STAGES.length - 1, Math.floor((now - cell.plantedAt) / FIELD_STAGE_MS))
    if (reached > stage) cell.state = FIELD_STAGES[reached]
  }
}

function tickWorldWells(now: number) {
  const wellTick = BUILDINGS.well.itemTickMs!
  for (const wl of state.worldWells) {
    if (wl.water >= WORLD_WELL_CAP) {
      wl.lastTickAt = now
      continue
    }
    const ticks = Math.floor((now - wl.lastTickAt) / wellTick)
    if (ticks <= 0) continue
    wl.water = Math.min(WORLD_WELL_CAP, wl.water + ticks)
    wl.lastTickAt += ticks * wellTick
  }
}

function settleDepotOrders() {
  for (const plot of state.plots.values()) {
    const order = plot.depotOrder
    const contents = plot.depotContents
    if (plot.built !== 'depot' || !order || !contents) continue
    const fulfilled = order.every(req => contents.reduce((n, s) => n + (s && s.type === req.type ? s.count : 0), 0) >= req.count)
    if (!fulfilled) continue
    let payout = 0
    for (const req of order) {
      let need = req.count
      for (let i = 0; i < contents.length && need > 0; i++) {
        const s = contents[i]
        if (!s || s.type !== req.type) continue
        const take = Math.min(s.count, need)
        s.count -= take
        need -= take
        if (s.count <= 0) contents[i] = null
      }
      payout += (ITEMS[req.type].sellPrice ?? 0) * req.count
    }
    if (plot.ownerPeerId) findPlayer(plot.ownerPeerId)?.addGold(payout)
    sharedState.depotPayouts.push(plot.id)
    plot.depotOrder = rollDepotOrder()
  }
}

function stepPickups(now: number) {
  const overworld: DropCollector[] = []
  const byInterior = new Map<string, DropCollector[]>()
  for (const [peerId, p] of getPlayers()) {
    if (p.interior) {
      const list = byInterior.get(p.interior.key) ?? []
      list.push({ peerId, x: p.interior.x, y: p.interior.y })
      byInterior.set(p.interior.key, list)
    } else if (p.playerInWorld && p.mounted === null) {
      overworld.push({ peerId, x: p.playerX, y: p.playerY })
    }
  }
  deliver(stepDrops(state.droppedItems, overworld, now, OVERWORLD_DROP_SPACE))
  for (const coin of collectCoins(overworld)) getPlayers().get(coin.peerId)?.coinPickups.push(coin)
  for (const [key, collectors] of byInterior) {
    const items = state.walkableInteriors[key]
    const layout = interiorLayout(key)
    if (!items || !layout) continue
    deliver(stepDrops(items, collectors, now, { toWorld: layout.toWorld, toStored: layout.toStored, pickupRadius: INTERIOR_PICKUP_RADIUS, attractRadius: INTERIOR_PICKUP_ATTRACT_RADIUS }))
  }
}

function deliver(pickups: { peerId: PeerId; type: ItemType; count: number }[]) {
  for (const pk of pickups) getPlayers().get(pk.peerId)?.itemPickups.push({ type: pk.type, count: pk.count })
}
