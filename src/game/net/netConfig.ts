export const NET_SYNC_HZ = 10
export const NET_TRANSFORM_HZ = 20
export const NET_TRANSFORM_PRECISION = 100
export const NET_INTERP_DELAY_MS = 2 * (1000 / NET_TRANSFORM_HZ)
export const NET_SNAP_DISTANCE = 160
export const NET_PING_INTERVAL_MS = 2000
export const NET_PING_BAR_LIMITS_MS = [50, 100, 175, 300]

export function pingBars(pingMs: number, maxBars: number): number {
  const exceeded = NET_PING_BAR_LIMITS_MS.filter(limit => pingMs > limit).length
  return Math.max(1, maxBars - exceeded)
}
export const MAX_PLAYERS = 4
export const LOBBY_HEARTBEAT_MS = 10000

export function relayUrl(): string {
  const url = import.meta.env.VITE_RELAY_URL as string | undefined
  if (!url) throw new Error('VITE_RELAY_URL is not set')
  return url
}
