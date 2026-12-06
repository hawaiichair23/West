import type { PeerId } from '../playerState'
import type { Channel } from './protocol'

export const FAST_MAX_CHARS = 8192

export type SignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: RTCIceCandidateInit }

export interface Signaler {
  send(to: PeerId, payload: SignalPayload): void
  onSignal(handler: (from: PeerId, payload: SignalPayload) => void): void
  close(): void
}

export interface TransportHandlers {
  onMessage(from: PeerId, channel: Channel, data: string): void
  onPeerOpen(peerId: PeerId): void
  onPeerClose(peerId: PeerId): void
}

export interface Transport {
  readonly selfId: PeerId
  connect(peerId: PeerId): void
  send(peerId: PeerId, channel: Channel, data: string): boolean
  broadcast(channel: Channel, data: string): void
  disconnect(peerId: PeerId): void
  close(): void
}
