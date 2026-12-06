export interface PostPoint {
  x: number
  y: number
}

export function postLinePoints(x1: number, y1: number, x2: number, y2: number, spacing: number): PostPoint[] {
  const dx = x2 - x1
  const dy = y2 - y1
  if (dx === 0 && dy === 0) return [{ x: x1, y: y1 }]
  const steps = Math.max(1, Math.round(Math.hypot(dx, dy) / spacing))
  const points: PostPoint[] = []
  for (let i = 0; i <= steps; i++) {
    points.push({ x: Math.round(x1 + (dx * i) / steps), y: Math.round(y1 + (dy * i) / steps) })
  }
  return points
}

export function postRectPoints(left: number, top: number, right: number, bottom: number, spacing: number): PostPoint[] {
  return [
    ...postLinePoints(left, top, right, top, spacing),
    ...postLinePoints(left, bottom, right, bottom, spacing),
    ...postLinePoints(left, top, left, bottom, spacing),
    ...postLinePoints(right, top, right, bottom, spacing),
  ]
}
