import { PLACES } from './places'
import type { HonseSpecies } from './honse'
import type { SafeZoneId } from './safeZones'


const TROOPER_NAME = 'Trooper'
const TROOPER_SPRITE = 'cavalry_trooper'
const TROOPER_STEP_SPRITE = 'cavalry_trooper_step'
const TROOPER_SHADOW = 'trooper_shadow'
const MINER_KEY = 'miner'
const MINER_NAME = 'Miner'
const MINER_SPRITE = 'miner'
const MINER_GRAPH = 'miner'
const MINER_ROCK_OFFSET_X = 40
const MINER_ROCK_OFFSET_Y = 20
const LIEUTENANT_NAME = 'Lt. Harrison'
const LIEUTENANT_SPRITE = 'cavalry_trooper_mounted'
const LIEUTENANT_MOUNT_SPRITE = 'honse_palomino'
const LIEUTENANT_MOUNT_SPECIES: HonseSpecies = 'honse'
const LIEUTENANT_SHADOW = 'blob_shadow'

export interface NpcLine {
  text: string
  speaker?: string
}

export interface NpcBlocker {
  dx: number
  dy: number
  w: number
  h: number
}

export type NpcBehavior =
  | { kind: 'stationary' }
  | { kind: 'patrol'; leftX: number; rightX: number; walkFrames: [string, string] }
  | { kind: 'lieutenant'; route: { x: number; y: number }[]; safeZone: SafeZoneId; oneTime: boolean; interceptGraph: string }

export interface NpcDef {
  key: string
  name: string
  x: number
  y: number
  sprite: string
  faceLeft: boolean
  shadow: string | null
  mount: { sprite: string; species: HonseSpecies } | null
  graph: string | null
  lines: NpcLine[]
  blocker: NpcBlocker | null
  behavior: NpcBehavior
}

export function npcTalkable(def: NpcDef): boolean {
  return def.graph !== null || def.lines.length > 0
}

export function buildNpcDefs(minerRock: { x: number; y: number } | null): NpcDef[] {
  const defs: NpcDef[] = []
  if (minerRock) {
    defs.push({
      key: MINER_KEY,
      name: MINER_NAME,
      x: minerRock.x + MINER_ROCK_OFFSET_X,
      y: minerRock.y + MINER_ROCK_OFFSET_Y,
      sprite: MINER_SPRITE,
      faceLeft: false,
      shadow: null,
      mount: null,
      graph: MINER_GRAPH,
      lines: [],
      blocker: null,
      behavior: { kind: 'stationary' },
    })
  }
  for (const place of Object.values(PLACES)) {
    for (const tr of place.troopers) {
      defs.push({
        key: tr.key,
        name: TROOPER_NAME,
        x: tr.x,
        y: tr.y,
        sprite: tr.sprite ?? TROOPER_SPRITE,
        faceLeft: tr.faceLeft ?? false,
        shadow: TROOPER_SHADOW,
        mount: null,
        graph: tr.graph ?? null,
        lines: tr.dialogue ? [{ text: tr.dialogue, speaker: TROOPER_NAME }] : [],
        blocker: tr.blocker ?? null,
        behavior: { kind: 'stationary' },
      })
    }
    for (const p of place.trooperPatrols ?? []) {
      let i = 0
      for (let y = p.bottomY; y >= p.topY; y -= p.spacing) {
        defs.push({
          key: `${p.key}:${i}`,
          name: TROOPER_NAME,
          x: p.x,
          y,
          sprite: TROOPER_SPRITE,
          faceLeft: false,
          shadow: TROOPER_SHADOW,
          mount: null,
          graph: null,
          lines: [],
          blocker: null,
          behavior: { kind: 'patrol', leftX: p.x, rightX: p.rightX, walkFrames: [TROOPER_SPRITE, TROOPER_STEP_SPRITE] },
        })
        i++
      }
    }
    for (const lt of place.lieutenants ?? []) {
      defs.push({
        key: lt.key,
        name: LIEUTENANT_NAME,
        x: lt.x,
        y: lt.y,
        sprite: LIEUTENANT_SPRITE,
        faceLeft: false,
        shadow: LIEUTENANT_SHADOW,
        mount: { sprite: LIEUTENANT_MOUNT_SPRITE, species: LIEUTENANT_MOUNT_SPECIES },
        graph: null,
        lines: [],
        blocker: null,
        behavior: { kind: 'lieutenant', route: lt.patrol ?? [], safeZone: lt.safeZone, oneTime: lt.oneTime ?? false, interceptGraph: lt.graph },
      })
    }
  }
  return defs
}
