export interface WorldBox {
  x: number
  y: number
  w: number
  h: number
  kind: string
}

export interface WorldQuery {
  obstacles(): readonly WorldBox[]
}

let current: WorldQuery | null = null

export function setWorldQuery(query: WorldQuery | null): void {
  current = query
}

export function worldObstacles(): readonly WorldBox[] | null {
  return current ? current.obstacles() : null
}

export function boxesOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x + a.w > b.x && a.x < b.x + b.w && a.y + a.h > b.y && a.y < b.y + b.h
}
