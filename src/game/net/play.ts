import Phaser from 'phaser'
import { getPlayers } from '../playerState'
import { DEFAULT_PLAYER_NAME, getPlayerName } from '../identity'
import { enterJoinedWorld, exitToMenu, pauseWorldBehindMenu } from '../sceneFlow'
import { MAX_PLAYERS } from './netConfig'
import { relayLobby, type HostedRoom, type RoomInfo, type RoomListing } from './lobby'
import { currentRole, endSession, joinHost, startHosting } from './session'
import type { RejectReason } from './protocol'
import type { HostVisibility } from '../worldSettings'

export type HostingPhase = 'starting' | 'live' | 'failed' | 'listing-lost'

export interface HostingStatus {
  visibility: Exclude<HostVisibility, 'off'>
  password: string | null
  phase: HostingPhase
  info: RoomInfo
}

interface Hosting extends HostingStatus {
  room: HostedRoom | null
}

const REJECT_TEXT: Record<RejectReason, string> = {
  'wrong-password': 'Wrong password.',
  full: 'That game is full.',
  duplicate: 'You are already in that game.',
}

let hosting: Hosting | null = null

function playerName(): string {
  return getPlayerName() || DEFAULT_PLAYER_NAME
}

export function hostPassword(visibility: HostVisibility, password: string): string | null {
  return visibility === 'private' ? password.trim() : null
}

export function hostingStatus(): Readonly<HostingStatus> | null {
  return hosting
}

export async function beginHosting(worldName: string, visibility: Exclude<HostVisibility, 'off'>, password: string) {
  stopHosting()
  const required = hostPassword(visibility, password)
  const current: Hosting = {
    visibility,
    password: required,
    phase: 'starting',
    info: { name: worldName, hostName: playerName(), players: getPlayers().size, maxPlayers: MAX_PLAYERS, locked: required !== null },
    room: null,
  }
  hosting = current
  let room: HostedRoom
  try {
    room = await relayLobby.host(current.info, () => {
      if (hosting === current) current.phase = 'listing-lost'
    })
  } catch (e) {
    console.error('hosting failed:', e)
    if (hosting === current) current.phase = 'failed'
    return
  }
  if (hosting !== current) {
    room.close()
    return
  }
  current.room = room
  startHosting(room.createTransport, {
    password: current.password,
    onPlayersChanged: (count) => {
      current.info.players = count
      room.publish(current.info)
    },
  })
  current.phase = 'live'
}

export function stopHosting() {
  if (!hosting) return
  const ending = hosting
  hosting = null
  if (currentRole() === 'host') endSession()
  else ending.room?.close()
}

export function shutdownNetworking() {
  stopHosting()
  endSession()
}

export function stopHostingBehindMenu(game: Phaser.Game) {
  if (!hosting) return
  stopHosting()
  pauseWorldBehindMenu(game)
}

export function setOffline(game: Phaser.Game) {
  stopHostingBehindMenu(game)
}

export async function joinRoom(game: Phaser.Game, listing: RoomListing, password: string | null, onFailed: (message: string) => void) {
  stopHosting()
  endSession()
  let welcomed = false
  let failed = false
  const fail = (message: string) => {
    if (welcomed || failed) return
    failed = true
    endSession()
    onFailed(message)
  }
  let room
  try {
    room = await relayLobby.join(listing, () => fail('Lost connection to the server list.'))
  } catch (e) {
    console.error('join failed:', e)
    onFailed("Couldn't reach the server list.")
    return
  }
  if (failed) {
    room.close()
    return
  }
  joinHost(room.createTransport, room.hostId, password === null ? null : password.trim(), playerName(), {
    onWelcome: () => {
      welcomed = true
      enterJoinedWorld(game)
    },
    onReject: (reason) => fail(REJECT_TEXT[reason]),
    onClosed: () => {
      if (welcomed) exitToMenu(game, 'Disconnected from the host.')
      else fail("Couldn't connect to the host.")
    },
  })
}

export function leaveGame(game: Phaser.Game) {
  const role = currentRole()
  if (role === 'client') {
    endSession()
    exitToMenu(game, null)
    return
  }
  stopHostingBehindMenu(game)
}
