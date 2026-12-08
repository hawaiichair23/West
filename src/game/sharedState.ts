import type { ItemStack, ItemType } from '../items/types'
import type { WorldStructure } from '../world/structures'
import type { PlacedDecor } from '../world/decor'
import type { Honse } from '../world/honse'
import type { Coyote } from '../world/coyote'
import type { Bandit } from '../world/bandit'
import type { Bullet } from './combat'
import type { RopeState } from '../world/ropes'
import type { BigTree } from '../world/bigTree'
import type { TroughKind } from '../world/troughs'
import { TROUGH_PER_TILE_CAP, TROUGH_FILL_LEVELS } from '../world/troughs'
import { PLACES } from '../world/places'
import type { PlotState } from './state'
import { resolveSettings, type WorldSettings } from './worldSettings'
import type { WorldCommand } from './dialogue/worldCommands'
import type { Mover } from '../world/sightline'
import type { PeerId } from './playerState'
import { postLinePoints, postRectPoints, type PostPoint } from '../world/postLayout'

export const Terrain = { Salt: 0, Grass: 1, Water: 2, CrackedDirt: 3, PathDirt: 4, TilledDirt: 5 } as const
export type Terrain = (typeof Terrain)[keyof typeof Terrain]
export const TERRAIN_TILE = 16
export const WOOD_TILE = 24
const INITIAL_WORLD_PX = 576 * 8
export const WORLD_ORIGIN: Readonly<{ minX: number; minY: number; width: number; height: number }> = { minX: 0, minY: 0, width: INITIAL_WORLD_PX, height: INITIAL_WORLD_PX }

export function worldSpawn(): { x: number; y: number } {
  return { x: WORLD_ORIGIN.minX + WORLD_ORIGIN.width / 2, y: WORLD_ORIGIN.minY + WORLD_ORIGIN.height / 2 }
}

export const PLAYER_BASE_SPEED = 135
export const PLAYER_DEPTH_DY = -8
export const PLAYER_HALF = 5

export interface WorldBounds {
  minX: number
  minY: number
  width: number
  height: number
}

export type EntityId = number

export interface Pipe {
  id: EntityId
  fromPlot: EntityId
  toPlot: EntityId
}

export interface PlacedCrate {
  id: EntityId
  x: number
  y: number
  item: ItemType
  contents: (ItemStack | null)[]
  unlocked?: boolean
  interior?: string
}

export type NpcMode = 'idle' | 'walk' | 'patrol' | 'intercept' | 'talk' | 'return'

export interface NpcWalk {
  toX: number
  toY: number
  speed: number
  then?: WorldCommand
}

export interface NpcState extends Mover {
  key: string
  sprite: string
  facingLeft: boolean
  despawned: boolean
  mode: NpcMode
  walk: NpcWalk | null
  patrolIndex: number
}

export interface Carcass {
  id: EntityId
  x: number
  y: number
}

export interface BanditBody {
  id: EntityId
  x: number
  y: number
  contents: (ItemStack | null)[]
  name: string
  bounty: number
  interiorKey?: string
}

export const CRATE_SLOTS = 12
export const CHEST_SLOTS = 24
export const BARREL_SLOTS = CRATE_SLOTS / 2

const CONTAINER_SLOTS: Partial<Record<ItemType, number>> = {
  crate: CRATE_SLOTS,
  chest: CHEST_SLOTS,
  barrel: BARREL_SLOTS,
  silver_lockbox: CRATE_SLOTS,
  gold_lockbox: CRATE_SLOTS,
}

export function isContainer(type: ItemType): boolean {
  return type in CONTAINER_SLOTS
}

export function containerSlotCount(type: ItemType): number {
  return CONTAINER_SLOTS[type] ?? 0
}

export function createContainerContents(type: ItemType): (ItemStack | null)[] {
  return Array.from({ length: containerSlotCount(type) }, () => null)
}

export const WORLD_WELL_CAP = 4
export const STORAGE_BASE_SLOTS = 24
export const STORAGE_COLS = 6
export const FIELD_COLS = 5
export const FIELD_ROWS = 2
export const FIELD_CELLS_PER_PLOT = FIELD_COLS * FIELD_ROWS

export type FieldCellState = 'empty' | 'planted' | 'sprouting' | 'growing' | 'mature'
export interface FieldCell {
  state: FieldCellState
  plantedAt: number
}

export function makeEmptyFieldCells(): FieldCell[] {
  return Array.from({ length: FIELD_CELLS_PER_PLOT }, () => ({ state: 'empty' as FieldCellState, plantedAt: 0 }))
}

export interface DroppedItem {
  id: EntityId
  x: number
  y: number
  stack: ItemStack
  droppedAt: number
  delayMs: number
  fromX?: number
  pickupAt: number
}

export type PostSpecies = 'post' | 'cedar_post' | 'iron_post' | 'wood_wall'

export interface PlacedPost {
  x: number
  y: number
  species?: PostSpecies
  protected?: boolean
  diagonal?: boolean
  rail?: PostRail
  tall?: boolean
}

export interface PlacedGate {
  x: number
  y: number
  angle: number
  open?: { hingeEnd: 'first' | 'last'; side: 1 | -1 }
}

export interface PostRail {
  species: PostSpecies
  angle: number
  length: number
}

export interface PendingDig {
  peerId: PeerId
  x: number
  y: number
  tool: ItemType
  finishAt: number
}

export class SharedState {
  plots: Map<EntityId, PlotState> = new Map()
  worldStructures: WorldStructure[] = []
  placedDecor: PlacedDecor[] = []
  interiorDecor: Record<string, PlacedDecor[]> = {}
  worldDecor: { sprite: string; x: number; y: number; scale: number; depth?: number }[] = []
  discoveredTowns: Set<string> = new Set()

  dugSpots: { x: number; y: number }[] = []
  buriedStacks: { x: number; y: number; stack: ItemStack }[] = []

  walkableInteriors: Record<string, DroppedItem[]> = {}
  interiorCrateRolled: Record<string, boolean> = {}
  interiorBanditRolled: Record<string, boolean> = {}

  revealedItems: { x: number; y: number; reward: number }[] = []
  droppedItems: DroppedItem[] = []

  plantedTrees: { x: number; y: number; kind: 'cottonwood'; stage: 'sapling' | 'mature' | 'stump' | 'dead'; plantedAt?: number }[] = []
  felledWorldTrees: Set<string> = new Set()
  treeChopHits: Map<string, number> = new Map()
  minedRockTiles: Set<string> = new Set()
  rockMineHits: Map<string, number> = new Map()
  unearthed: Set<string> = new Set()
  pendingDigs: PendingDig[] = []
  bullets: Bullet[] = []
  ropes: Map<EntityId, RopeState> = new Map()
  bigTrees: Map<EntityId, BigTree> = new Map()
  tileChanges: { x: number; y: number }[] = []
  terrainDirty: Set<number> = new Set()
  woodDirty: Set<number> = new Set()
  depotPayouts: EntityId[] = []
  honseHits: { honseId: EntityId; damage: number; fromX: number; fromY: number }[] = []
  npcCommands: WorldCommand[] = []
  lastPipeTickAt = 0

  wildlifeSpawned = false
  storyBanditSpawned = false
  worldGrown = false

  placedPosts: PlacedPost[] = []
  placedTroughs: { x: number; y: number; kind: TroughKind; fill: number; displayLevel: number }[] = []
  placedGates: PlacedGate[] = []
  placedCrates: Map<EntityId, PlacedCrate> = new Map()
  rollSeq = 0

  worldWells: { x: number; y: number; water: number; lastTickAt: number }[] = []
  pipes: Map<EntityId, Pipe> = new Map()

  nextEntityId: EntityId = 1
  honses: Map<EntityId, Honse> = new Map()
  nextHerdId: number = 1
  coyotes: Map<EntityId, Coyote> = new Map()
  bandits: Map<EntityId, Bandit> = new Map()
  carcasses: Map<EntityId, Carcass> = new Map()
  banditBodies: Map<EntityId, BanditBody> = new Map()
  honseBanditRiders: Map<EntityId, { name: string; bounty: number; contents: (ItemStack | null)[] }> = new Map()

  npcs: Map<string, NpcState> = new Map()
  trailSigns: { x: number; y: number; fwMiles: number; lsMiles: number }[] = []
  crossroadsSigns: { x: number; y: number }[] = []
  graves: { x: number; y: number; header: string; text: string; sprite: string }[] = []
  worldSettings: WorldSettings = resolveSettings()
  worldName = ''


  enemiesEnabled(): boolean {
    return this.worldSettings.peaceful !== true
  }

  clearHostiles() {
    this.coyotes.clear()
    for (const [id, ba] of this.bandits) {
      if (!ba.manacled) this.bandits.delete(id)
    }
  }

  worldSeed = 0
  worldBounds: WorldBounds = { minX: 0, minY: 0, width: INITIAL_WORLD_PX, height: INITIAL_WORLD_PX }
  terrainCols = INITIAL_WORLD_PX / TERRAIN_TILE
  terrainRows = INITIAL_WORLD_PX / TERRAIN_TILE
  terrain: Uint8Array = new Uint8Array(this.terrainCols * this.terrainRows)

  woodCols = Math.ceil(INITIAL_WORLD_PX / WOOD_TILE)
  woodRows = Math.ceil(INITIAL_WORLD_PX / WOOD_TILE)
  wood: Uint8Array = new Uint8Array(this.woodCols * this.woodRows)

  gameTime = 0
  paused = false
  timeMultiplier = 1

  allocateId(): EntityId {
    return this.nextEntityId++
  }

  terrainAt(x: number, y: number): Terrain {
    const c = Math.floor((x - this.worldBounds.minX) / TERRAIN_TILE)
    const r = Math.floor((y - this.worldBounds.minY) / TERRAIN_TILE)
    if (c < 0 || r < 0 || c >= this.terrainCols || r >= this.terrainRows) return Terrain.Salt
    return this.terrain[r * this.terrainCols + c] as Terrain
  }

  setTerrainAt(x: number, y: number, t: Terrain) {
    const c = Math.floor((x - this.worldBounds.minX) / TERRAIN_TILE)
    const r = Math.floor((y - this.worldBounds.minY) / TERRAIN_TILE)
    if (c < 0 || r < 0 || c >= this.terrainCols || r >= this.terrainRows) return
    this.terrain[r * this.terrainCols + c] = t
    this.terrainDirty.add(r * this.terrainCols + c)
  }

  woodAt(x: number, y: number): number {
    const c = Math.floor((x - this.worldBounds.minX) / WOOD_TILE)
    const r = Math.floor((y - this.worldBounds.minY) / WOOD_TILE)
    if (c < 0 || r < 0 || c >= this.woodCols || r >= this.woodRows) return 0
    return this.wood[r * this.woodCols + c]
  }

  setWoodAt(x: number, y: number, v: number) {
    const c = Math.floor((x - this.worldBounds.minX) / WOOD_TILE)
    const r = Math.floor((y - this.worldBounds.minY) / WOOD_TILE)
    if (c < 0 || r < 0 || c >= this.woodCols || r >= this.woodRows) return
    this.wood[r * this.woodCols + c] = v
    this.woodDirty.add(r * this.woodCols + c)
    this.tileChanges.push({ x, y })
  }

  setTerrainIndex(index: number, t: number) {
    this.terrain[index] = t
    const c = index % this.terrainCols
    const r = Math.floor(index / this.terrainCols)
    this.tileChanges.push({ x: this.worldBounds.minX + (c + 0.5) * TERRAIN_TILE, y: this.worldBounds.minY + (r + 0.5) * TERRAIN_TILE })
  }

  setWoodIndex(index: number, v: number) {
    this.wood[index] = v
    const c = index % this.woodCols
    const r = Math.floor(index / this.woodCols)
    this.tileChanges.push({ x: this.worldBounds.minX + (c + 0.5) * WOOD_TILE, y: this.worldBounds.minY + (r + 0.5) * WOOD_TILE })
  }

  takeTileChanges(): { x: number; y: number }[] {
    const changes = this.tileChanges
    this.tileChanges = []
    return changes
  }

  takeDirtyTiles(): { terrain: number[]; wood: number[] } {
    const dirty = { terrain: [...this.terrainDirty], wood: [...this.woodDirty] }
    this.terrainDirty.clear()
    this.woodDirty.clear()
    return dirty
  }

  takeNpcCommands(): WorldCommand[] {
    const commands = this.npcCommands
    this.npcCommands = []
    return commands
  }

  takeHonseHits(): { honseId: EntityId; damage: number; fromX: number; fromY: number }[] {
    const hits = this.honseHits
    this.honseHits = []
    return hits
  }

  takeDepotPayouts(): EntityId[] {
    const payouts = this.depotPayouts
    this.depotPayouts = []
    return payouts
  }

  woodCellCenter(x: number, y: number): { x: number; y: number } {
    const wb = this.worldBounds
    return {
      x: Math.floor((x - wb.minX) / WOOD_TILE) * WOOD_TILE + wb.minX + WOOD_TILE / 2,
      y: Math.floor((y - wb.minY) / WOOD_TILE) * WOOD_TILE + wb.minY + WOOD_TILE / 2,
    }
  }

  buildAuthoredPlaces() {
    for (const place of Object.values(PLACES)) {
      for (const s of place.structures) this.worldStructures.push({ type: s.type, x: s.x, y: s.y, flipX: s.flipX, sprite: s.sprite, interior: s.interior, midCount: s.midCount, door: s.door })
      for (const t of place.troughs) this.placedTroughs.push({ x: t.x, y: t.y, kind: t.kind, fill: TROUGH_PER_TILE_CAP[t.kind], displayLevel: TROUGH_FILL_LEVELS })
      for (const p of place.posts) this.placedPosts.push({ x: p.x, y: p.y, species: p.species, protected: p.protected, diagonal: p.diagonal, rail: p.rail ? { ...p.rail } : undefined, tall: p.tall })
      for (const g of place.gates) this.placedGates.push({ x: g.x, y: g.y, angle: 0 })
      for (const w of place.wells ?? []) this.worldWells.push({ x: w.x, y: w.y, water: 0, lastTickAt: this.gameTime })
      for (const d of place.placedDecor) this.placedDecor.push({ type: d.type, x: d.x, y: d.y })
      for (const c of place.containers) {
        const id = this.allocateId()
        this.placedCrates.set(id, { id, x: c.x, y: c.y, item: c.type, contents: createContainerContents(c.type), unlocked: true })
      }
      for (const d of place.decor) this.worldDecor.push({ sprite: d.sprite, x: d.x, y: d.y, scale: d.scale, depth: d.depth })
    }
    const addAuthoredPost = (pt: PostPoint, species: PostSpecies, isProtected?: boolean, skip?: { x: number; y: number }[]) => {
      if (skip && skip.some(s => s.x === pt.x && s.y === pt.y)) return
      if (this.placedPosts.some(p => p.x === pt.x && p.y === pt.y)) return
      const post: PlacedPost = { x: pt.x, y: pt.y, species }
      if (isProtected) post.protected = true
      this.placedPosts.push(post)
    }
    for (const place of Object.values(PLACES)) {
      for (const r of place.postRuns) for (const pt of postLinePoints(r.x1, r.y1, r.x2, r.y2, r.spacing)) addAuthoredPost(pt, r.species, r.protected)
      for (const b of place.postBoxes) for (const pt of postRectPoints(b.x1, b.y1, b.x2, b.y2, b.spacing)) addAuthoredPost(pt, b.species, b.protected, b.skip)
    }
  }

  growWorld(direction: 'west' | 'east' | 'north' | 'south', amount: number): number {
    if (amount <= 0) return 0
    const addTiles = Math.ceil(amount / TERRAIN_TILE)
    const addPx = addTiles * TERRAIN_TILE
    const oldCols = this.terrainCols
    const oldRows = this.terrainRows
    const old = this.terrain

    let newCols = oldCols
    let newRows = oldRows
    let colShift = 0
    let rowShift = 0

    switch (direction) {
      case 'east':
        newCols = oldCols + addTiles
        this.worldBounds.width += addPx
        break
      case 'west':
        newCols = oldCols + addTiles
        colShift = addTiles
        this.worldBounds.minX -= addPx
        this.worldBounds.width += addPx
        break
      case 'south':
        newRows = oldRows + addTiles
        this.worldBounds.height += addPx
        break
      case 'north':
        newRows = oldRows + addTiles
        rowShift = addTiles
        this.worldBounds.minY -= addPx
        this.worldBounds.height += addPx
        break
    }

    const next = new Uint8Array(newCols * newRows)
    for (let r = 0; r < oldRows; r++) {
      const srcStart = r * oldCols
      const destStart = (r + rowShift) * newCols + colShift
      next.set(old.subarray(srcStart, srcStart + oldCols), destStart)
    }

    const addWoodTiles = Math.ceil(addPx / WOOD_TILE)
    const oldWoodCols = this.woodCols
    const oldWoodRows = this.woodRows
    let newWoodCols = oldWoodCols
    let newWoodRows = oldWoodRows
    let woodColShift = 0
    let woodRowShift = 0
    switch (direction) {
      case 'east':  newWoodCols = oldWoodCols + addWoodTiles; break
      case 'west':  newWoodCols = oldWoodCols + addWoodTiles; woodColShift = addWoodTiles; break
      case 'south': newWoodRows = oldWoodRows + addWoodTiles; break
      case 'north': newWoodRows = oldWoodRows + addWoodTiles; woodRowShift = addWoodTiles; break
    }
    const nextWood = new Uint8Array(newWoodCols * newWoodRows)
    for (let r = 0; r < oldWoodRows; r++) {
      const srcStart = r * oldWoodCols
      const destStart = (r + woodRowShift) * newWoodCols + woodColShift
      nextWood.set(this.wood.subarray(srcStart, srcStart + oldWoodCols), destStart)
    }

    this.terrain = next
    this.wood = nextWood
    this.terrainCols = newCols
    this.terrainRows = newRows
    this.woodCols = newWoodCols
    this.woodRows = newWoodRows
    return addPx
  }
}

export const sharedState = new SharedState()
