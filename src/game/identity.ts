const PLAYER_NAME_KEY = 'west:playerName'
const PLAYER_ID_KEY = 'west:playerId'
export const DEFAULT_PLAYER_NAME = 'Traveler'

export function getPlayerName(): string {
  try { return localStorage.getItem(PLAYER_NAME_KEY) ?? '' } catch { return '' }
}

export function setPlayerName(name: string): void {
  try { localStorage.setItem(PLAYER_NAME_KEY, name) } catch {}
}

export function getPlayerId(): string {
  try {
    const stored = localStorage.getItem(PLAYER_ID_KEY)
    if (stored) return stored
    const id = crypto.randomUUID()
    localStorage.setItem(PLAYER_ID_KEY, id)
    return id
  } catch {
    return crypto.randomUUID()
  }
}
