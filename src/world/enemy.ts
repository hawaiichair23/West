export interface Enemy {
  x: number
  y: number
  vx: number
  vy: number
  facingRight: boolean
  health: number
  hurtUntil: number
  knockbackUntil: number
  dying: boolean
}

export type EnemyKind = 'coyote' | 'bandit'

export interface EnemyRef {
  enemy: Enemy
  kind: EnemyKind
  body: { x: number; y: number; w: number; h: number }
}
