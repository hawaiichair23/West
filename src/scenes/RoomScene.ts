import Phaser from 'phaser'
import { state } from '../game/state'
import { interiorStructureIndex } from '../game/interiors'
import { rollAbandonedHouseChest } from '../items/lootTables'
import { worldRoll } from '../game/rng'
import type { WorldStructureType } from '../world/structures'
import { INTERIOR_PALETTES } from './InteriorBackdrop'
import { buildRoom, type Presence, type PresenceOptions, type Room, type RoomConfig } from './WalkableInterior'

export const WALKABLE_TYPES: ReadonlySet<WorldStructureType> = new Set<WorldStructureType>([
  'abandoned_house',
  'long_house',
  'church',
  'church_bell',
  'church_bell_back',
  'sheriff_office',
  'barracks',
])

const LOOT_HOUSE_FLOOR_TEXTURE = 'floor_wood'
const LOOT_HOUSE_FLOOR_TEXTURE_SCALE = 4
const LOOT_HOUSE_CRATE_CHANCE = 1
const LOOT_HOUSE_CRATE_POS = { x: 0.5, y: 0.3 }

function lootHouseConfig(
  stateKey: string,
  structureIndex: number,
  palette: { floorColor: number; wallColor: number },
  doorSide?: 'left' | 'right',
): RoomConfig {
  const structure = state.worldStructures[structureIndex]
  return {
    stateKey,
    floorColor: palette.floorColor,
    wallColor: structure.tint ?? palette.wallColor,
    floorTexture: LOOT_HOUSE_FLOOR_TEXTURE,
    floorTextureScale: LOOT_HOUSE_FLOOR_TEXTURE_SCALE,
    doorSide,
    crateSpawnChance: LOOT_HOUSE_CRATE_CHANCE,
    crateContents: () => rollAbandonedHouseChest(worldRoll),
    cratePos: LOOT_HOUSE_CRATE_POS,
    bandits: { banditFree: structure.banditFree ?? false },
  }
}

export function roomConfig(stateKey: string): RoomConfig {
  const structureIndex = interiorStructureIndex(stateKey)
  const structure = state.worldStructures[structureIndex]
  switch (structure.type) {
    case 'abandoned_house':
      return lootHouseConfig(stateKey, structureIndex, INTERIOR_PALETTES.abandonedHouse)
    case 'long_house':
      return lootHouseConfig(stateKey, structureIndex, INTERIOR_PALETTES.longHouse, structure.flipX ? 'left' : 'right')
    case 'barracks':
      return {
        stateKey,
        ...INTERIOR_PALETTES.barracks,
        floorTexture: 'floor_wood',
        floorTextureScale: 4,
        doorSide: 'right',
        npcs: [{ id: 'trooper', sprite: 'cavalry_trooper_leaning', x: 0.986, y: 0.191, faceLeft: true }],
      }
    case 'church':
      return {
        stateKey,
        floorColor: 0xa8482c,
        wallColor: 0x9d8c6d,
        floorTexture: 'floor_terracotta',
        floorTextureScale: 3,
        wallTrimVariant: 'mission',
        brickTrim: true,
        floorBorder: false,
      }
    case 'church_bell':
    case 'church_bell_back':
      return {
        stateKey,
        ...INTERIOR_PALETTES.church,
        wallColor: 0xc1af9d,
        floorTexture: 'floor_wood',
        floorTextureScale: 4,
        carpet: true,
      }
    case 'sheriff_office':
      return {
        stateKey,
        floorColor: 0x8a6b4b,
        wallColor: 0xc1af9d,
        floorTexture: 'floor_wood',
        floorTextureScale: 4,
        npcs: [{ id: 'sheriff', sprite: 'player', x: 0.5, y: 0.35 }],
      }
    default:
      throw new Error(`No walkable room for ${stateKey}`)
  }
}

export interface RoomSceneData {
  roomKey: string
  onCreated: (scene: RoomScene) => void
}

export class RoomScene extends Phaser.Scene {
  roomKey = ''
  private room: Room | null = null
  private onCreated: ((scene: RoomScene) => void) | null = null

  init(data: RoomSceneData) {
    this.roomKey = data.roomKey
    this.onCreated = data.onCreated
  }

  create() {
    this.scene.moveAbove('Overworld')
    this.room = buildRoom(this, roomConfig(this.roomKey))
    this.cameras.main.setVisible(false)
    this.onCreated?.(this)
  }

  update(_t: number, dt: number) {
    this.room?.update(dt)
  }

  isReady(): boolean {
    return this.room !== null
  }

  attachPresence(opts: PresenceOptions) {
    this.room?.attachPresence(opts)
  }

  detachPresence() {
    this.room?.detachPresence()
  }

  presence(): Presence | null {
    return this.room?.presence() ?? null
  }

  teardown() {
    this.room?.teardown()
    this.room = null
  }
}
