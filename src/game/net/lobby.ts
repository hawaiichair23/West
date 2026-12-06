import { LOCAL_PEER_ID, type PeerId } from '../playerState'
import { LOBBY_HEARTBEAT_MS, relayUrl } from './netConfig'
import { WebRtcTransport } from './webrtcTransport'
import type { TransportFactory } from './session'
import type { Signaler, SignalPayload } from './transport'

export interface RoomInfo {
  name: string
  hostName: string
  players: number
  maxPlayers: number
  locked: boolean
}

export interface RoomListing extends RoomInfo {
  roomId: string
  hostId: PeerId
}

export interface HostedRoom {
  createTransport: TransportFactory
  publish(info: RoomInfo): void
  close(): void
}

export interface JoinedRoom {
  createTransport: TransportFactory
  hostId: PeerId
  close(): void
}

export interface LobbyDirectory {
  list(): Promise<RoomListing[]>
  host(info: RoomInfo, onLost: () => void): Promise<HostedRoom>
  join(listing: RoomListing, onLost: () => void): Promise<JoinedRoom>
}

const PONG = 'pong'


function relayEndpoint(path: string): URL {
  return new URL(path, relayUrl())
}

function roomSocketUrl(roomId: string, role: 'host' | 'client'): string {
  const url = relayEndpoint(`/room/${roomId}`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('peer', LOCAL_PEER_ID)
  url.searchParams.set('role', role)
  return url.toString()
}

async function fetchIceServers(): Promise<RTCIceServer[]> {
  const res = await fetch(relayEndpoint('/ice'))
  if (!res.ok) throw new Error(`relay /ice ${res.status}`)
  const body = await res.json() as { iceServers: RTCIceServer[] }
  return body.iceServers
}

class RelaySocket implements Signaler {
  private ws: WebSocket
  private outbox: string[] = []
  private handler: ((from: PeerId, payload: SignalPayload) => void) | null = null
  private heartbeat: number | null = null
  private closedByUs = false

  constructor(roomId: string, role: 'host' | 'client', onLost: () => void) {
    this.ws = new WebSocket(roomSocketUrl(roomId, role))
    this.ws.onopen = () => {
      for (const msg of this.outbox.splice(0)) this.ws.send(msg)
    }
    this.ws.onmessage = (e) => {
      const raw = String(e.data)
      if (raw === PONG) return
      const msg = JSON.parse(raw) as { t: string; from: PeerId; payload: SignalPayload }
      if (msg.t === 'signal') this.handler?.(msg.from, msg.payload)
    }
    this.ws.onclose = () => {
      this.stopHeartbeat()
      if (!this.closedByUs) onLost()
    }
  }

  send(to: PeerId, payload: SignalPayload): void {
    this.post(JSON.stringify({ t: 'signal', to, payload }))
  }

  onSignal(handler: (from: PeerId, payload: SignalPayload) => void): void {
    this.handler = handler
  }

  publish(info: RoomInfo) {
    this.post(JSON.stringify({ t: 'listing', ...info }))
  }

  keepAlive(beat: () => void) {
    this.stopHeartbeat()
    this.heartbeat = window.setInterval(beat, LOBBY_HEARTBEAT_MS)
  }

  close(): void {
    this.closedByUs = true
    this.stopHeartbeat()
    this.ws.close()
  }

  private post(msg: string) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(msg)
    else if (this.ws.readyState === WebSocket.CONNECTING) this.outbox.push(msg)
  }

  private stopHeartbeat() {
    if (this.heartbeat === null) return
    window.clearInterval(this.heartbeat)
    this.heartbeat = null
  }
}

export const relayLobby: LobbyDirectory = {
  async list() {
    const res = await fetch(relayEndpoint('/rooms'))
    if (!res.ok) throw new Error(`relay /rooms ${res.status}`)
    const body = await res.json() as { rooms: RoomListing[] }
    return body.rooms
  },

  async host(info, onLost) {
    const iceServers = await fetchIceServers()
    const socket = new RelaySocket(crypto.randomUUID(), 'host', onLost)
    let latest = info
    socket.publish(latest)
    socket.keepAlive(() => socket.publish(latest))
    return {
      createTransport: (handlers) => new WebRtcTransport(LOCAL_PEER_ID, socket, iceServers, handlers),
      publish: (next) => {
        latest = next
        socket.publish(next)
      },
      close: () => socket.close(),
    }
  },

  async join(listing, onLost) {
    const iceServers = await fetchIceServers()
    const socket = new RelaySocket(listing.roomId, 'client', onLost)
    return {
      createTransport: (handlers) => new WebRtcTransport(LOCAL_PEER_ID, socket, iceServers, handlers),
      hostId: listing.hostId,
      close: () => socket.close(),
    }
  },
}
