import Phaser from 'phaser'
import { getLocalPlayer, getPlayers } from './playerState'
import { isSimulating } from './net/session'
import { RoomScene, type RoomSceneData } from '../scenes/RoomScene'
import type { Presence, PresenceOptions } from '../scenes/WalkableInterior'

const ROOM_SCENE_PREFIX = 'room:'
const pendingPresence: Map<string, PresenceOptions> = new Map()
const adding: Set<string> = new Set()

function sceneKey(roomKey: string): string {
  return ROOM_SCENE_PREFIX + roomKey
}

function roomScenes(game: Phaser.Game): RoomScene[] {
  return game.scene.getScenes(false).filter((s): s is RoomScene => s instanceof RoomScene)
}

function findRoom(game: Phaser.Game, roomKey: string): RoomScene | null {
  const s = game.scene.getScene(sceneKey(roomKey))
  return s instanceof RoomScene ? s : null
}

function onRoomCreated(room: RoomScene) {
  adding.delete(room.roomKey)
  const opts = pendingPresence.get(room.roomKey)
  if (!opts) return
  pendingPresence.delete(room.roomKey)
  room.attachPresence(opts)
}

function ensureRoom(game: Phaser.Game, roomKey: string) {
  if (adding.has(roomKey) || findRoom(game, roomKey)) return
  adding.add(roomKey)
  const data: RoomSceneData = { roomKey, onCreated: onRoomCreated }
  game.scene.add(sceneKey(roomKey), RoomScene, true, data)
}

function removeRoom(game: Phaser.Game, room: RoomScene) {
  room.teardown()
  game.scene.remove(room.scene.key)
}

export function prepareRoom(game: Phaser.Game, roomKey: string) {
  ensureRoom(game, roomKey)
}

export function requestPresence(game: Phaser.Game, roomKey: string, opts: PresenceOptions) {
  const room = findRoom(game, roomKey)
  if (room && room.isReady()) {
    room.attachPresence(opts)
    return
  }
  pendingPresence.set(roomKey, opts)
  ensureRoom(game, roomKey)
}

export function releasePresence(game: Phaser.Game, roomKey: string) {
  pendingPresence.delete(roomKey)
  findRoom(game, roomKey)?.detachPresence()
}

export function syncRooms(game: Phaser.Game) {
  const wanted = new Set<string>(pendingPresence.keys())
  const occupants = isSimulating() ? [...getPlayers().values()] : [getLocalPlayer()]
  for (const p of occupants) if (p.interior) wanted.add(p.interior.key)
  for (const key of wanted) ensureRoom(game, key)
  for (const room of roomScenes(game)) {
    if (wanted.has(room.roomKey) || !room.isReady()) continue
    removeRoom(game, room)
  }
}

export function localPresence(game: Phaser.Game): Presence | null {
  for (const room of roomScenes(game)) {
    const presence = room.presence()
    if (presence) return presence
  }
  return null
}

export function localRoomScene(game: Phaser.Game): Phaser.Scene | null {
  for (const room of roomScenes(game)) if (room.presence()) return room
  return null
}

export function pauseRooms(game: Phaser.Game) {
  for (const room of roomScenes(game)) game.scene.pause(room.scene.key)
}

export function resumeRooms(game: Phaser.Game) {
  for (const room of roomScenes(game)) game.scene.resume(room.scene.key)
}

export function removeAllRooms(game: Phaser.Game) {
  pendingPresence.clear()
  adding.clear()
  for (const room of roomScenes(game)) removeRoom(game, room)
}
