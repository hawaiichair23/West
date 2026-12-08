import type { Intent } from '../intents'
import type { ItemType } from '../../items/types'
import type { EntityId } from '../sharedState'
import type { PeerId } from '../playerState'

export type Channel = 'reliable' | 'fast'

export interface PresenceState {
  playerX: number
  playerY: number
  vx: number
  vy: number
  moveDirX: number
  moveDirY: number
  playerInWorld: boolean
  interior: { key: string; x: number; y: number } | null
  mount: TransformTuple | null
  mountFacingRight: boolean | null
  selectedInventorySlot: number
}

export type RejectReason = 'wrong-password' | 'full' | 'duplicate'

export interface EntryChanges {
  set: [string | number, unknown][]
  removed: (string | number)[]
}

export interface StateDelta {
  fields: Record<string, unknown>
  entries: Record<string, EntryChanges>
  terrain: [number, number][]
  wood: [number, number][]
  players: [PeerId, Record<string, unknown>][]
  departed: PeerId[]
  depotPayouts: EntityId[]
}

export type TransformTuple = [id: string | number, x: number, y: number, vx: number, vy: number, space?: string | null]

export interface PeerEvents {
  itemPickups: { type: ItemType; count: number }[]
  coinPickups: { x: number; y: number; reward: number }[]
  dialogueStarts: { graphId: string; npcX: number; npcY: number }[]
}

export type ClientMessage =
  | { t: 'hello'; playerId: PeerId; name: string; password: string | null }
  | { t: 'intent'; intent: Intent }
  | { t: 'presence'; presence: PresenceState }
  | { t: 'pong'; id: number }

export type HostMessage =
  | { t: 'welcome'; snapshot: StateDelta }
  | { t: 'reject'; reason: RejectReason }
  | { t: 'delta'; tick: number; delta: StateDelta }
  | { t: 'transforms'; tick: number; collection: string; list: TransformTuple[] }
  | { t: 'events'; events: PeerEvents }
  | { t: 'ping'; id: number }
