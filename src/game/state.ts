import type { ItemStack, ItemType } from '../items/types'
import { ITEMS, SMELT_RECIPES, SMELT_OUTPUTS, FUEL_BURN_MS } from '../items/types'
import type { SmeltingState, SmeltingConfig } from './smelting'

import { RECIPES } from '../items/recipes'
import { makeRng } from '../world/gen'
import {
  PlayerState,
  LOCAL_PEER_ID,
  getLocalPlayer,
  getPlayer,
  getPlayers,
  resetPlayers,
  addPeer,
  removePeer,
  MAX_GOLD,
  BASE_MAX_HEALTH,
  INVENTORY_SIZE,
  HOTBAR_SIZE,
  MAX_BAGS,
  type PeerId,
  type CarriedBandit,
} from './playerState'
import { localState, type LocalState } from './localState'
export { localState }
export type { LocalState }
import {
  SharedState,
  sharedState,
  isContainer,
  containerSlotCount,
  createContainerContents,
  Terrain,
  TERRAIN_TILE,
  WOOD_TILE,
  WORLD_ORIGIN,
  PLAYER_BASE_SPEED,
  PLAYER_DEPTH_DY,
  CRATE_SLOTS,
  CHEST_SLOTS,
  WORLD_WELL_CAP,
  STORAGE_BASE_SLOTS,
  STORAGE_COLS,
  FIELD_COLS,
  FIELD_ROWS,
  FIELD_CELLS_PER_PLOT,
  makeEmptyFieldCells,
  type WorldBounds,
  type FieldCell,
  type FieldCellState,
  type DroppedItem,
  type EntityId,
} from './sharedState'
export {
  PlayerState,
  LOCAL_PEER_ID,
  getLocalPlayer,
  getPlayer,
  getPlayers,
  addPeer,
  removePeer,
  MAX_GOLD,
  BASE_MAX_HEALTH,
  INVENTORY_SIZE,
  HOTBAR_SIZE,
  MAX_BAGS,
  SharedState,
  sharedState,
  isContainer,
  containerSlotCount,
  createContainerContents,
  Terrain,
  TERRAIN_TILE,
  WOOD_TILE,
  WORLD_ORIGIN,
  PLAYER_BASE_SPEED,
  PLAYER_DEPTH_DY,
  CRATE_SLOTS,
  CHEST_SLOTS,
  WORLD_WELL_CAP,
  STORAGE_BASE_SLOTS,
  STORAGE_COLS,
  FIELD_COLS,
  FIELD_ROWS,
  FIELD_CELLS_PER_PLOT,
  makeEmptyFieldCells,
}
export type { PeerId, CarriedBandit, WorldBounds, FieldCell, FieldCellState, DroppedItem }

export type BuildingType = 'empty' | 'mill' | 'workshop' | 'well' | 'field' | 'storage' | 'smelter' | 'blast_furnace' | 'depot'
export type BuiltType = Exclude<BuildingType, 'empty'>

export interface PlotState {
  id: EntityId
  x: number
  y: number
  built: BuildingType
  ownerPeerId: PeerId | null
  level: number
  lastTickAt: number
  lastItemTickAt: number
  output: ItemStack | null
  craftInputs?: (ItemStack | null)[]
  craftInputSources?: (EntityId | null)[]
  craftOutput?: ItemStack | null
  autoCraft?: boolean
  fieldCells?: FieldCell[]
  storageContents?: (ItemStack | null)[]
  depotContents?: (ItemStack | null)[]
  depotOrder?: { type: ItemType, count: number }[]
  smelt?: SmeltingState
}

export interface BuildingDef {
  name: string
  description: string
  cost: number
  tickMs: number
  goldPerTick: number
  producesItem?: ItemType
  itemTickMs?: number
  smelting?: SmeltingConfig
}

const BLAST_RECIPES: Record<string, ItemType> = {
  iron_bar: 'steel',
  coal: 'coke',
}
const BLAST_OUTPUTS: Set<ItemType> = new Set(Object.values(BLAST_RECIPES))
const COKE_BURN_MS = 30000

const SMELTER_SMELTING: SmeltingConfig = {
  recipes: SMELT_RECIPES,
  outputs: SMELT_OUTPUTS,
  burnMs: (type: string) => FUEL_BURN_MS[type],
  isFuel: (type: string) => type in FUEL_BURN_MS,
  cycleDurationMs: 5000,
  inputLabel: 'Ore',
}

const BLAST_SMELTING: SmeltingConfig = {
  recipes: BLAST_RECIPES,
  outputs: BLAST_OUTPUTS,
  burnMs: (type: string) => (type === 'coke' ? COKE_BURN_MS : undefined),
  isFuel: (type: string) => type === 'coke',
  cycleDurationMs: 8000,
  inputLabel: 'Bars',
}

export const BUILDINGS: Record<BuiltType, BuildingDef> = {
  mill:    { name: 'Mill',    description: 'Grinds grains into flour.',     cost: 15, tickMs: 4000, goldPerTick: 0, producesItem: 'flour', itemTickMs: 8000 },
  well:    { name: 'Well',    description: 'Extracts groundwater.',     cost: 30, tickMs: 8000, goldPerTick: 0, producesItem: 'water', itemTickMs: 16000 },
  workshop: { name: 'Workshop', description: 'Crafts materials into products.', cost: 50, tickMs: 6000, goldPerTick: 0 },
  field:   { name: 'Field',   description: 'Plant and harvest crops.', cost: 100, tickMs: 0, goldPerTick: 0 },
  storage: { name: 'Storage', description: 'Stores items.', cost: 100, tickMs: 0, goldPerTick: 0 },
  smelter: { name: 'Smelter', description: 'Smelts ores into bars.', cost: 100, tickMs: 0, goldPerTick: 0, smelting: SMELTER_SMELTING },
  blast_furnace: { name: 'Blast Furnace', description: 'Refines iron into steel using coke.', cost: 250, tickMs: 0, goldPerTick: 0, smelting: BLAST_SMELTING },
  depot: { name: 'Depot', description: 'Wagons collect goods for pay.', cost: 0, tickMs: 0, goldPerTick: 0 },
}

export const DEPOT_SLOT_COUNT = 12

export const DEPOT_ORDER_POOL: ItemType[] = [...new Set(RECIPES.map(r => r.output))]
const DEPOT_ORDER_MIN_TYPES = 2
const DEPOT_ORDER_MAX_TYPES = 4
const DEPOT_ORDER_MIN_COUNT = 10
const DEPOT_ORDER_MAX_COUNT = 40

export function rollDepotOrder(): { type: ItemType, count: number }[] {
  const rng = makeRng(state.worldSeed ^ (state.gameTime * 2654435761 >>> 0))
  const typeCount = DEPOT_ORDER_MIN_TYPES + Math.floor(rng() * (DEPOT_ORDER_MAX_TYPES - DEPOT_ORDER_MIN_TYPES + 1))
  const pool = DEPOT_ORDER_POOL.slice()
  const order: { type: ItemType, count: number }[] = []
  for (let i = 0; i < typeCount && pool.length > 0; i++) {
    const idx = Math.floor(rng() * pool.length)
    const type = pool.splice(idx, 1)[0]
    const count = DEPOT_ORDER_MIN_COUNT + Math.floor(rng() * (DEPOT_ORDER_MAX_COUNT - DEPOT_ORDER_MIN_COUNT + 1))
    order.push({ type, count })
  }
  return order
}

export const TIER_TWO_LEVEL = 2
export const WORKSHOP_TIER_TWO_SLOTS = 4
export const SMELTER_TIER_TWO_OUTPUTS = 2

export const BUILDING_LIST: BuiltType[] = ['mill', 'well', 'workshop', 'field', 'storage', 'smelter', 'blast_furnace']

export function getUpgradeCost(level: number, buildingType?: BuildingType): number {
  if (buildingType === 'workshop') return 500
  return 25 * Math.pow(2, level - 1)
}

export function getEffectiveTickMs(base: number, level: number): number {
  const leveled = base * Math.pow(0.82, level - 1)
  const divisor = Math.max(0.01, state.timeMultiplier)
  return Math.max(1, Math.round(leveled / divisor))
}

export function getStorageCap(level: number): number {
  return 16 * Math.pow(2, level - 1)
}

export function getPlotSlotCap(plot: PlotState, itemType: ItemType): number {
  return Math.min(getStorageCap(plot.level), ITEMS[itemType].maxStack)
}

export function getStorageSlotCount(level: number): number {
  return 12 * level
}

class GameState {
  get plots() { return sharedState.plots }
  set plots(v) { sharedState.plots = v }
  get worldStructures() { return sharedState.worldStructures }
  set worldStructures(v) { sharedState.worldStructures = v }
  get placedDecor() { return sharedState.placedDecor }
  set placedDecor(v) { sharedState.placedDecor = v }
  get interiorDecor() { return sharedState.interiorDecor }
  set interiorDecor(v) { sharedState.interiorDecor = v }
  get worldDecor() { return sharedState.worldDecor }
  set worldDecor(v) { sharedState.worldDecor = v }
  get discoveredTowns() { return sharedState.discoveredTowns }
  set discoveredTowns(v) { sharedState.discoveredTowns = v }

  get dugSpots() { return sharedState.dugSpots }
  set dugSpots(v) { sharedState.dugSpots = v }
  get buriedStacks() { return sharedState.buriedStacks }
  set buriedStacks(v) { sharedState.buriedStacks = v }
  get walkableInteriors() { return sharedState.walkableInteriors }
  set walkableInteriors(v) { sharedState.walkableInteriors = v }
  get interiorCrateRolled() { return sharedState.interiorCrateRolled }
  set interiorCrateRolled(v) { sharedState.interiorCrateRolled = v }
  get interiorBanditRolled() { return sharedState.interiorBanditRolled }
  set interiorBanditRolled(v) { sharedState.interiorBanditRolled = v }
  get revealedItems() { return sharedState.revealedItems }
  set revealedItems(v) { sharedState.revealedItems = v }
  get droppedItems() { return sharedState.droppedItems }
  set droppedItems(v) { sharedState.droppedItems = v }
  get plantedTrees() { return sharedState.plantedTrees }
  set plantedTrees(v) { sharedState.plantedTrees = v }
  get ropes() { return sharedState.ropes }
  set ropes(v) { sharedState.ropes = v }
  get bigTrees() { return sharedState.bigTrees }
  set bigTrees(v) { sharedState.bigTrees = v }
  get felledWorldTrees() { return sharedState.felledWorldTrees }
  set felledWorldTrees(v) { sharedState.felledWorldTrees = v }
  get unearthed() { return sharedState.unearthed }
  set unearthed(v) { sharedState.unearthed = v }
  get minedRockTiles() { return sharedState.minedRockTiles }
  set minedRockTiles(v) { sharedState.minedRockTiles = v }
  get wildlifeSpawned() { return sharedState.wildlifeSpawned }
  set wildlifeSpawned(v) { sharedState.wildlifeSpawned = v }
  get storyBanditSpawned() { return sharedState.storyBanditSpawned }
  set storyBanditSpawned(v) { sharedState.storyBanditSpawned = v }
  get worldGrown() { return sharedState.worldGrown }
  set worldGrown(v) { sharedState.worldGrown = v }
  get placedPosts() { return sharedState.placedPosts }
  set placedPosts(v) { sharedState.placedPosts = v }
  get placedTroughs() { return sharedState.placedTroughs }
  set placedTroughs(v) { sharedState.placedTroughs = v }
  get placedGates() { return sharedState.placedGates }
  set placedGates(v) { sharedState.placedGates = v }
  get placedCrates() { return sharedState.placedCrates }
  set placedCrates(v) { sharedState.placedCrates = v }
  get rollSeq() { return sharedState.rollSeq }
  set rollSeq(v) { sharedState.rollSeq = v }
  get worldWells() { return sharedState.worldWells }
  set worldWells(v) { sharedState.worldWells = v }
  get pipes() { return sharedState.pipes }
  set pipes(v) { sharedState.pipes = v }
  get nextEntityId() { return sharedState.nextEntityId }
  set nextEntityId(v) { sharedState.nextEntityId = v }
  get honses() { return sharedState.honses }
  set honses(v) { sharedState.honses = v }
  get nextHerdId() { return sharedState.nextHerdId }
  set nextHerdId(v) { sharedState.nextHerdId = v }
  get coyotes() { return sharedState.coyotes }
  set coyotes(v) { sharedState.coyotes = v }
  get bandits() { return sharedState.bandits }
  set bandits(v) { sharedState.bandits = v }
  get carcasses() { return sharedState.carcasses }
  set carcasses(v) { sharedState.carcasses = v }
  get banditBodies() { return sharedState.banditBodies }
  set banditBodies(v) { sharedState.banditBodies = v }

  get honseBanditRiders() { return sharedState.honseBanditRiders }
  set honseBanditRiders(v) { sharedState.honseBanditRiders = v }
  get npcs() { return sharedState.npcs }
  set npcs(v) { sharedState.npcs = v }
  get trailSigns() { return sharedState.trailSigns }
  set trailSigns(v) { sharedState.trailSigns = v }
  get crossroadsSigns() { return sharedState.crossroadsSigns }
  set crossroadsSigns(v) { sharedState.crossroadsSigns = v }
  get graves() { return sharedState.graves }
  set graves(v) { sharedState.graves = v }
  get worldSettings() { return sharedState.worldSettings }
  set worldSettings(v) { sharedState.worldSettings = v }

  get worldSeed() { return sharedState.worldSeed }
  set worldSeed(v) { sharedState.worldSeed = v }

  get worldBounds() { return sharedState.worldBounds }
  set worldBounds(v) { sharedState.worldBounds = v }
  get terrainCols() { return sharedState.terrainCols }
  set terrainCols(v) { sharedState.terrainCols = v }
  get terrainRows() { return sharedState.terrainRows }
  set terrainRows(v) { sharedState.terrainRows = v }

  get terrain() { return sharedState.terrain }
  set terrain(v) { sharedState.terrain = v }

  get woodCols() { return sharedState.woodCols }
  set woodCols(v) { sharedState.woodCols = v }
  get woodRows() { return sharedState.woodRows }
  set woodRows(v) { sharedState.woodRows = v }
  get wood() { return sharedState.wood }
  set wood(v) { sharedState.wood = v }

  get gameTime() { return sharedState.gameTime }
  set gameTime(v) { sharedState.gameTime = v }
  get paused() { return sharedState.paused }
  set paused(v) { sharedState.paused = v }

  get timeMultiplier() { return sharedState.timeMultiplier }
  set timeMultiplier(v) { sharedState.timeMultiplier = v }

  terrainAt(x: number, y: number): Terrain {
    return sharedState.terrainAt(x, y)
  }

  setTerrainAt(x: number, y: number, t: Terrain) {
    sharedState.setTerrainAt(x, y, t)
  }

  woodAt(x: number, y: number): number {
    return sharedState.woodAt(x, y)
  }

  setWoodAt(x: number, y: number, v: number) {
    sharedState.setWoodAt(x, y, v)
  }

  resetAll() {
    resetPlayers()
    this.gameTime = 0
    this.paused = false
    this.plots = new Map()
    this.worldStructures = []
    this.placedDecor = []
    this.interiorDecor = {}
    this.worldDecor = []
    this.discoveredTowns = new Set()
    this.dugSpots = []
    this.buriedStacks = []
    this.walkableInteriors = {}
    this.interiorCrateRolled = {}
    this.interiorBanditRolled = {}
    this.revealedItems = []
    this.droppedItems = []
    this.plantedTrees = []
    this.felledWorldTrees = new Set()
    sharedState.treeChopHits = new Map()
    this.minedRockTiles = new Set()
    sharedState.rockMineHits = new Map()
    this.unearthed = new Set()
    sharedState.pendingDigs = []
    sharedState.bullets = []
    sharedState.ropes = new Map()
    sharedState.bigTrees = new Map()
    sharedState.tileChanges = []
    sharedState.terrainDirty.clear()
    sharedState.woodDirty.clear()
    sharedState.depotPayouts = []
    sharedState.honseHits = []
    sharedState.npcCommands = []
    sharedState.lastPipeTickAt = 0
    this.wildlifeSpawned = false
    this.storyBanditSpawned = false
    this.worldGrown = false
    this.worldBounds = { ...WORLD_ORIGIN }
    this.terrainCols = WORLD_ORIGIN.width / TERRAIN_TILE
    this.terrainRows = WORLD_ORIGIN.width / TERRAIN_TILE
    this.terrain = new Uint8Array(this.terrainCols * this.terrainRows)
    this.woodCols = Math.ceil(WORLD_ORIGIN.width / WOOD_TILE)
    this.woodRows = Math.ceil(WORLD_ORIGIN.width / WOOD_TILE)
    this.wood = new Uint8Array(this.woodCols * this.woodRows)
    this.placedPosts = []
    this.placedTroughs = []
    this.placedGates = []
    this.placedCrates = new Map()
    this.rollSeq = 0
    this.worldWells = []
    this.pipes = new Map()
    this.nextEntityId = 1
    sharedState.buildAuthoredPlaces()
    this.honses = new Map()
    this.honseBanditRiders = new Map()
    this.coyotes = new Map()
    this.carcasses = new Map()
    this.npcs = new Map()
    this.bandits = new Map()
    this.banditBodies = new Map()
    this.nextHerdId = 1
    sharedState.worldName = ''
  }

  clearPlot(plotId: EntityId): ItemStack[] {
    const plot = this.plots.get(plotId)
    if (!plot || plot.built === 'empty') return []

    const spill: ItemStack[] = []
    if (plot.output) spill.push(plot.output)
    if (plot.craftInputs) for (const s of plot.craftInputs) if (s) spill.push(s)
    if (plot.craftOutput) spill.push(plot.craftOutput)
    if (plot.storageContents) for (const s of plot.storageContents) if (s) spill.push(s)
    if (plot.depotContents) for (const s of plot.depotContents) if (s) spill.push(s)

    plot.built = 'empty'
    plot.level = 1
    plot.lastTickAt = 0
    plot.lastItemTickAt = 0
    plot.output = null
    plot.craftInputs = undefined
    plot.craftInputSources = undefined
    plot.craftOutput = undefined
    plot.autoCraft = undefined
    plot.fieldCells = undefined
    plot.storageContents = undefined
    plot.depotContents = undefined
    plot.depotOrder = undefined
    plot.ownerPeerId = null

    return spill
  }

  growWorld(direction: 'west' | 'east' | 'north' | 'south', amount: number): number {
    return sharedState.growWorld(direction, amount)
  }
}

export function buildOnPlot(plot: PlotState, type: BuiltType, gameTime: number) {
  plot.built = type
  plot.lastItemTickAt = gameTime
  plot.lastTickAt = gameTime
  plot.output = null
  if (type === 'workshop') {
    plot.craftInputs = [null, null]
    plot.craftInputSources = [null, null]
    plot.craftOutput = null
    plot.autoCraft = false
  }
  if (type === 'field') plot.fieldCells = makeEmptyFieldCells()
  if (type === 'storage') plot.storageContents = Array.from({ length: getStorageSlotCount(1) }, () => null)
  if (type === 'depot') plot.depotContents = Array.from({ length: DEPOT_SLOT_COUNT }, () => null)
}

export const state = new GameState()

