import { ITEMS, type ItemStack } from '../items/types'
import type { EntityId } from '../game/sharedState'
import { blockedPointOnLine, slideMove, steerToward, type Mover } from './sightline'
import { homeFocus, nearestTarget, type AiFocus, type AiTarget } from '../game/aiTargets'
import type { PeerId } from '../game/playerState'

const BANDIT_STEER_PROBE = 24

export interface Bandit extends Mover {
  id: EntityId
  facingRight: boolean
  facingLockedUntil: number
  active: boolean
  lastInRangeAt: number
  returningHome: boolean
  lastPlayerSide: number
  targetPeer: PeerId | null
  wakeDelayUntil: number
  lastFireAt: number
  fireDelay: number
  ammo: number
  reloadUntil: number
  homeX: number
  homeY: number
  stuckFrames: number
  health: number
  hurtUntil: number
  knockbackUntil: number
  dodgeUntil: number
  nextDodgeAt: number
  dodgeX: number
  dodgeY: number
  retreatUntil: number
  retreatX: number
  retreatY: number
  dying: boolean
  manacled: boolean
  contents: (ItemStack | null)[] | null
  name: string
  bounty: number
  interiorKey?: string
}

export const BANDIT_MAX_HEALTH = 20
// Time between individual shots within a magazine — the base interval. Each shot
// adds up to BANDIT_FIRE_JITTER_MS of random extra delay so his cadence isn't a
// metronome.
export const BANDIT_FIRE_COOLDOWN_MS = 900
export const BANDIT_FIRE_JITTER_MS = 700
// Bandit only shoots when the player is within this distance.
export const BANDIT_RANGE = 520
// He stays dormant at his spawn until the player first crosses this radius (or he
// takes a hit). Tighter than BANDIT_RANGE so he lets you approach before engaging.
export const BANDIT_AGGRO_RANGE = 250
// After waking by the player crossing his vertical line, he holds for this long
// (does nothing) before he starts moving/shooting — a beat as he commits to the chase.
const LINE_WAKE_DELAY_MS = 900
// Max distance at which slipping past his vertical line (crossing his X) still
// wakes him. Beyond this the ambush doesn't trigger — you can cross far out.
const LINE_WAKE_MAX_DIST = 420
// Once active, if the player stays beyond BANDIT_RANGE (out of contact) for
// this long, he gives up the chase and walks back to his spawn, going dormant
// on arrival. Keeps him a territorial guard instead of an endless pursuer.
const GIVE_UP_MS = 4000
// How close to home counts as "arrived" when returning, so he re-dormants
// instead of jittering on the exact spawn pixel.
const HOME_ARRIVE_DIST = 24
// The lead solver stays exact; this hand-shake is what makes the bandit beatable.
export const BANDIT_SPREAD = 0.4
// A bandit holds his ground — a hit staggers him a step, it doesn't launch him.
// Much lighter than the coyote's dart-back knockback.
export const BANDIT_KNOCKBACK = 130
export const BANDIT_KNOCKBACK_MS = 120

// Magazine + reload: fires this many rounds, then is exposed for a long reload
// during which he wants to be behind cover.
export const BANDIT_MAG_SIZE = 5
export const BANDIT_RELOAD_MS = 5000

// Movement.
const WALK_SPEED = 120
// Preferred firing distance: holds a ring this far from the player, like the
// coyote's standoff. Closes in if farther, backs off if closer.
const STANDOFF = 300
const STANDOFF_BAND = 40    // dead zone around STANDOFF so he isn't twitchy
const STRAFE_SPEED = 70     // sideways drift while holding the ring (keeps a live angle)
const ARRIVE = 8            // close enough to a steer target
const STUCK_LIMIT = 6
const FACING_LOCK_MS = 120


// When hunting for cover, sample this many directions around the bandit at this
// radius and test whether standing there would put an obstacle on the line to
// the player.
const COVER_SCAN_DIRS = 8
const COVER_SCAN_DIST = 120
// How close he must be to his chosen cover spot before he'll stop and hold there.
// Small, so he presses right up against the obstacle rather than loitering near it.
const COVER_HUG_DIST = 14

// Dodging player bullets. He sidesteps shots whose path is bearing at his body —
// but only when the player is far enough away. Up close, shots cross the gap too
// fast to react to, so rushing him denies the dodge entirely.
const DODGE_MIN_PLAYER_DIST = 350  // player nearer than this → no dodge (rush him)
const DODGE_TRIGGER_DIST = 130     // bullet must close to within this of him before he reacts (no flinching at the muzzle)
const DODGE_THREAT_RADIUS = 16     // how near the bullet's path must come to count as aimed
const DODGE_SPEED = 130        // sidestep speed
const DODGE_COMMIT_MS = 180    // once he commits to a sidestep, he holds it this long
const DODGE_COOLDOWN_MS = 650  // after a sidestep, he won't dodge again for this long (one decisive step per threat, no stutter)
const DODGE_CHANCE = 0.85      // fraction of dodgeable threats he actually reacts to

// Melee retreat: a swing at him sends him scrambling away under his own power
// (he steers, so he rounds obstacles) — distinct from the brief knockback shove.
const MELEE_RETREAT_MS = 450    // how long he commits to backing off after a swing
const MELEE_RETREAT_SPEED = 120 // a deliberate backpedal away from the axe

// Muzzle height above the bandit's center (px). Bullets spawn here AND the lead
// solver aims from here — one source of truth so the spawn point and the aim
// origin can never disagree (which biased every shot by this offset before).
export const BANDIT_MUZZLE_DY = -8

export const BANDIT_MANACLE_ICON_DY = -18

export const BODY_LOOT_RANGE = 80
export const MANACLED_INTERACT_RANGE = 80
export const BANDIT_BULLET_DAMAGE = 1


const NAME_POOLS = {

  anglo: {
    first: [
      'Jesse', 'Frank', 'Bill', 'Clay', 'Zeke', 'Cyrus', 'Silas',
      'Amos', 'Ezra', 'Eli', 'Ike', 'Levi', 'Jed', 'Hank', 'Nate',
      'Wade', 'Abner', 'Reuben', 'Caleb', 'Josiah', 'Hiram', 'Asa',
      'Micah', 'Mordecai', 'Ambrose', 'Absalom', 'Elias', 'Isaiah',
      'Solomon',
    ],
    last: [
      'McCoy', 'Grady', 'Barlow', 'Kane', 'Shaw', 'Colter', 'Vance',
      'Everett', 'Callahan', 'Whitaker', 'Hollister', 'Lockwood',
      'Cobb', 'Boone', 'Pickett', 'Rutledge', 'Tunstall', 'Purvis',
      'Blackburn', 'Slaughter', 'Renfro', 'Yeager', 'Kimbrough',
      'Wooten', 'Doss', 'Mabry', 'Threadgill', 'Suggs', 'Ivey',
      'Beasley', 'Farris', 'Gault', 'Meacham', 'Peveler',
    ],
  },

  scotsIrish: {
    first: [
      'Angus', 'Duncan', 'Lachlan', 'Malcolm', 'Ewan',
    ],
    last: [
      'McTavish', 'Buchanan', 'Ferguson', 'Kincaid', 'Sinclair',
      'MacLeod', 'Craig',
    ],
  },

  irish: {
    first: [
      'Seamus', 'Paddy', 'Liam', 'Declan', 'Cormac', 'Fergus',
      'Eamon', 'Niall', 'Ruari', 'Brendan', 'Kieran', 'Rory',
      'Padraig', 'Mick', 'Sean', 'Owen', 'Cathal',
    ],
    last: [
      "O'Connell", "O'Rourke", 'Rourke', 'Flannery', 'Delaney',
      'Gallagher', 'Doherty', 'Reilly', 'Kavanagh', 'Mulligan',
      'Brennan', 'Sullivan', 'Fitzgerald', 'Kearney', 'Hogan',
      'Boyle', 'Donnelly', 'Molloy', 'Rafferty', 'McBride',
      'McGrath', 'Larkin',
    ],
  },

  german: {
    first: [
      'Klaus', 'Otto', 'Hans', 'Kurt', 'Wilhelm', 'Fritz',
      'Heinrich', 'Dietrich', 'Ludwig', 'Friedrich', 'Ernst',
      'Konrad', 'Rudolph', 'Gottfried', 'Reinhard', 'Jurgen',
    ],
    last: [
      'Schroeder', 'Meyer', 'Kaufmann', 'Weber', 'Kruger', 'Bauer',
      'Hoffmann', 'Bergmann', 'Wetzel', 'Zimmermann', 'Rothstein',
      'Steinbrenner', 'Vogel', 'Muller', 'Stahl', 'Kirsch',
      'Ehrlich', 'Dressler', 'Neumann', 'Reinhardt',
    ],
  },

  tejano: {
    first: [
      'Juan', 'Jose', 'Ramon', 'Miguel', 'Antonio', 'Francisco',
      'Diego', 'Rafael', 'Emilio', 'Esteban', 'Ignacio', 'Manuel',
      'Salvador', 'Guadalupe', 'Vicente', 'Cipriano', 'Anselmo',
      'Nicanor', 'Bernabe', 'Feliciano', 'Trinidad', 'Prudencio',
      'Casimiro',
    ],
    last: [
      'Cortina', 'Seguin', 'Navarro', 'De Leon', 'Menchaca', 'Ruiz',
      'Zavala', 'Benavides', 'Salinas', 'Villareal', 'Guerra',
      'Ramirez', 'Pena', 'Cavazos', 'Vela', 'Canales', 'Trevino',
      'Longoria', 'Saenz', 'Vidaurri', 'Cardenas', 'Escobar',
      'Montalvo', 'Zamora', 'Arocha', 'Delgado',
    ],
  },

  black: {
    first: [
      'Moses', 'Isaac', 'Abraham', 'Peter', 'Isham', 'Titus',
      'Cuffee', 'Sampson', 'Nelson',
    ],
    last: [
      'Freeman', 'Bourne', 'Cato', 'Lincoln', 'Hayes', 'Jubilee',
    ],
  },

  cajun: {
    first: [
      'Alcide', 'Etienne', 'Beauregard', 'Emile', 'Theo', 'Gaston',
      'Sylvester', 'Leon',
    ],
    last: [
      'Boudreaux', 'Thibodeaux', 'LeBlanc', 'Fontenot', 'Doucet',
      'Broussard', 'Guidry', 'Landry', 'Hebert', 'Roussel',
      'Prejean', 'Comeaux',
    ],
  },

}

const ORIGIN_WEIGHTS = {
  anglo: 35,
  tejano: 20,
  irish: 15,
  scotsIrish: 10,
  german: 10,
  black: 5,
  cajun: 5,
}

export const BASE_BANDIT_BOUNTY = 25
const FAMOUS_BANDIT_CHANCE = 0.03

const FAMOUS_BANDITS: { name: string; bounty: number }[] = [
  { name: 'Wild Bill Hickok',   bounty: 5000 },
  { name: 'Jesse James',        bounty: 5000 },
  { name: 'Frank James',        bounty: 4000 },
  { name: 'Butch Cassidy',      bounty: 4000 },
  { name: 'Billy the Kid',      bounty: 4000 },
  { name: 'John Wesley',        bounty: 3500 },
  { name: 'Doc Holliday',       bounty: 3000 },
  { name: 'Cole Younger',       bounty: 3000 },
  { name: 'Black Bart',         bounty: 2500 },
  { name: 'Sam Bass',           bounty: 2500 },
  { name: 'Cherokee Bill',      bounty: 2500 },
  { name: 'King Fisher',        bounty: 2000 },
  { name: 'Johnny Ringo',       bounty: 2000 },
  { name: 'Curly Bill',         bounty: 1500 },
  { name: 'Kid Curry',          bounty: 1500 },
  { name: 'Ben Thompson',       bounty: 1500 },
]

export function generateBanditName(rng: () => number): { name: string; bounty: number } {
  if (rng() < FAMOUS_BANDIT_CHANCE) {
    const pick = FAMOUS_BANDITS[Math.floor(rng() * FAMOUS_BANDITS.length)]
    return { name: pick.name, bounty: pick.bounty }
  }
  const origins = Object.keys(ORIGIN_WEIGHTS) as NameOrigin[]
  let total = 0
  for (const o of origins) total += ORIGIN_WEIGHTS[o]
  let r = rng() * total
  let picked: NameOrigin = origins[origins.length - 1]
  for (const o of origins) {
    r -= ORIGIN_WEIGHTS[o]
    if (r < 0) { picked = o; break }
  }
  const pool = NAME_POOLS[picked]
  const first = pool.first[Math.floor(rng() * pool.first.length)]
  const last = pool.last[Math.floor(rng() * pool.last.length)]
  return { name: `${first} ${last}`, bounty: BASE_BANDIT_BOUNTY }
}

export type NameOrigin = keyof typeof NAME_POOLS

export function generateBanditLoot(rng: () => number): (ItemStack | null)[] {
  const rounds = Math.floor(rng() * 26)
  return [
    { type: 'derringer', count: 1 },
    rounds > 0 ? { type: 'colt_ammo', count: rounds } : null,
    null, null, null, null,
  ]
}

// Where a thrown rope catches the bandit and how the leash constrains him. Mirrors
// the coyote's rope model: a pull toward the tether once the rope goes taut, capped
// so it's a tug, not a yank. Velocity only — no teleporting a roped body.
const BANDIT_CATCH_OFFSET_Y = -6   // rope wraps just above center (chest/neck)
const ROPE_TAUT_DIST = 60
const ROPE_PULL_PER_PX = 1.2
const ROPE_PULL_MAX = 70
const ROPED_FLEE_SPEED = 150   // how hard a roped bandit bolts from the player
const ROPED_LEASH_MAX = 160    // never travels past this from the tether
export function getBanditNeckAnchor(b: Bandit): { x: number; y: number } {
  return { x: b.x, y: b.y + BANDIT_CATCH_OFFSET_Y }
}
export function getBanditRopePull(
  b: Bandit,
  tether: { x: number; y: number } | null,
): { vx: number; vy: number } {
  if (!tether) return { vx: 0, vy: 0 }
  const a = getBanditNeckAnchor(b)
  const dx = tether.x - a.x
  const dy = tether.y - a.y
  const dist = Math.sqrt(dx * dx + dy * dy)
  if (dist <= ROPE_TAUT_DIST || dist <= 0.0001) return { vx: 0, vy: 0 }
  const pull = Math.min((dist - ROPE_TAUT_DIST) * ROPE_PULL_PER_PX, ROPE_PULL_MAX)
  return { vx: (dx / dist) * pull, vy: (dy / dist) * pull }
}




// Body box for melee/bullet hit-testing and shove. Roughly the standing man's
// footprint; centered on x, dropped slightly so it sits over the feet/torso.
export function getBanditBodyAABB(b: Bandit): { x: number; y: number; w: number; h: number } {
  const W = 12
  const H = 18
  return { x: b.x - W / 2, y: b.y - H / 2, w: W, h: H }
}

export function createBandit(id: EntityId, x: number, y: number, name: string, bounty: number, interiorKey?: string): Bandit {
  return {
    id,
    x, y, vx: 0, vy: 0,
    steerSide: 1,
    slideDirX: 0, slideDirY: 0, slideUntil: 0, lift: 0,
    facingRight: true, facingLockedUntil: 0,
    active: false,
    lastInRangeAt: 0,
    returningHome: false,
    lastPlayerSide: 0,
    targetPeer: null,
    wakeDelayUntil: 0,
    lastFireAt: 0,
    fireDelay: BANDIT_FIRE_COOLDOWN_MS,
    ammo: BANDIT_MAG_SIZE,
    reloadUntil: 0,
    homeX: x, homeY: y,
    stuckFrames: 0,
    health: BANDIT_MAX_HEALTH,
    hurtUntil: 0,
    knockbackUntil: 0,
    dodgeUntil: 0, nextDodgeAt: 0, dodgeX: 0, dodgeY: 0,
    retreatUntil: 0, retreatX: 0, retreatY: 0,
    dying: false,
    manacled: false,
    contents: null,
    name,
    bounty,
    interiorKey,
  }
}

// Kick off a melee retreat: he commits to moving directly away from the attacker
// for MELEE_RETREAT_MS. Wakes him too — getting swung at is provocation. The AI
// loop honors retreatUntil and steers him along this held direction.
export function startBanditRetreat(b: Bandit, fromX: number, fromY: number, gameTime: number) {
  let rx = b.x - fromX
  let ry = b.y - fromY
  const len = Math.sqrt(rx * rx + ry * ry) || 1
  b.retreatX = rx / len
  b.retreatY = ry / len
  b.retreatUntil = gameTime + MELEE_RETREAT_MS
  b.active = true
  b.returningHome = false   // re-provoked mid-return → abort walk-back, re-engage
}

// Intercept solve: given a shooter at (bx,by), a target at (px,py) moving at
// (pvx,pvy), and a bullet of fixed speed `s`, return the unit aim direction that
// makes the bullet and the target arrive at the same point at the same time.
// Returns null when no real positive solution exists (target outrunning the
// bullet directly away) — caller should hold fire or aim at the current spot.
//
// Derivation: we want time t > 0 where |(P - B) + Vp*t| = s*t. Squaring gives a
// quadratic a*t^2 + b*t + c = 0 with:
//   a = Vp·Vp - s^2
//   b = 2 * (D·Vp)        (D = P - B)
//   c = D·D
// The earliest positive root is the soonest intercept.
export function computeLeadDir(
  bx: number, by: number,
  px: number, py: number,
  pvx: number, pvy: number,
  s: number,
): { x: number; y: number } | null {
  const dx = px - bx
  const dy = py - by

  const a = pvx * pvx + pvy * pvy - s * s
  const b = 2 * (dx * pvx + dy * pvy)
  const c = dx * dx + dy * dy

  let t: number
  if (Math.abs(a) < 1e-6) {
    // Target speed ~= bullet speed: quadratic collapses to linear b*t + c = 0.
    if (Math.abs(b) < 1e-6) return null
    t = -c / b
  } else {
    const disc = b * b - 4 * a * c
    if (disc < 0) return null
    const sq = Math.sqrt(disc)
    const t1 = (-b - sq) / (2 * a)
    const t2 = (-b + sq) / (2 * a)
    // smallest strictly-positive root
    t = Math.min(
      t1 > 0 ? t1 : Infinity,
      t2 > 0 ? t2 : Infinity,
    )
    if (!isFinite(t)) return null
  }
  if (t <= 0) return null

  // Future target position, then the unit direction to it.
  const aimX = px + pvx * t
  const aimY = py + pvy * t
  const ax = aimX - bx
  const ay = aimY - by
  const len = Math.sqrt(ax * ax + ay * ay)
  if (len < 1e-6) return null
  return { x: ax / len, y: ay / len }
}



// Does standing at (x,y) put an obstacle between that spot and the player?
export function hasCoverAt(
  x: number, y: number,
  player: { x: number; y: number },
  collidesAt: (px: number, py: number) => boolean,
): boolean {
  return blockedPointOnLine(x, y, player.x, player.y, collidesAt) !== null
}

// Given a cover point (an obstacle sample between bandit and player), the spot to
// stand is just past it on the side away from the player.
// Given a cover point (an obstacle sample on the line between bandit and player),
// return the spot to stand: pressed up against the obstacle's far face, hugging it
// to cut off the player's angle — the way a person actually takes cover, rather
// than loitering near it. We step from the obstacle surface back toward the
// bandit's own side just enough to clear the obstacle, then probe outward to sit
// as close to it as he can without being inside it.
function behindSpot(
  coverX: number, coverY: number,
  player: { x: number; y: number },
  collidesAt: (px: number, py: number) => boolean,
): { x: number; y: number } {
  // direction from player toward the obstacle (the "away from player" axis)
  let ax = coverX - player.x
  let ay = coverY - player.y
  const alen = Math.sqrt(ax * ax + ay * ay) || 1
  ax /= alen; ay /= alen

  // Walk outward from the obstacle surface, away from the player, and stop at the
  // first clear spot — that's the closest standable point hugging the far face.
  for (let d = 4; d <= 40; d += 4) {
    const sx = coverX + ax * d
    const sy = coverY + ay * d
    if (!collidesAt(sx, sy)) return { x: sx, y: sy }
  }
  // Fallback: a fixed step past the obstacle if the whole sweep was blocked.
  return { x: coverX + ax * 16, y: coverY + ay * 16 }
}

// Pick a cover destination: prefer cover already between us; otherwise scan a
// ring of directions for a standable spot that WOULD give cover. Returns the spot
// to move to, or null when nothing usable is near (caller falls back to home).
function findCoverSpot(
  b: Bandit,
  player: { x: number; y: number },
  collidesAt: (px: number, py: number) => boolean,
  los: (px: number, py: number) => boolean,
): { x: number; y: number } | null {
  // Already shielded? Tuck behind the obstacle that's doing it. (LOS ignores honses.)
  const onLine = blockedPointOnLine(b.x, b.y, player.x, player.y, los)
  if (onLine) return behindSpot(onLine.x, onLine.y, player, collidesAt)

  // Otherwise look around for a spot that would put something on the line.
  for (let i = 0; i < COVER_SCAN_DIRS; i++) {
    const a = (i / COVER_SCAN_DIRS) * Math.PI * 2
    const sx = b.x + Math.cos(a) * COVER_SCAN_DIST
    const sy = b.y + Math.sin(a) * COVER_SCAN_DIST
    if (collidesAt(sx, sy)) continue            // can't stand inside an obstacle (honse included)
    if (hasCoverAt(sx, sy, player, los)) return { x: sx, y: sy }
  }
  return null
}

// A bullet threat the bandit can see: position + velocity, straight-line travel.
export interface Threat {
  x: number
  y: number
  vx: number
  vy: number
}

// Decide whether the bandit should dodge an incoming bullet, and which way to
// step. Returns a unit sidestep direction, or null if nothing warrants a dodge.
//
// For each threat we work in the bullet's frame: the bandit's position relative
// to the bullet, and his closing along the bullet's travel direction. The closest
// the bullet's path comes to him (perp distance) tells us if it's aimed at him;
// the along-track distance tells us how far out it still is (his reaction gate)
// and when it would arrive (lookahead). The dodge is perpendicular to the
// bullet's travel, toward whichever side he already is relative to its line.
function pickDodge(
  b: Bandit,
  threats: Threat[],
  rng: () => number,
): { x: number; y: number } | null {
  for (const t of threats) {
    const speed = Math.sqrt(t.vx * t.vx + t.vy * t.vy)
    if (speed < 1e-3) continue
    const dirX = t.vx / speed
    const dirY = t.vy / speed

    // bandit relative to the bullet
    const rx = b.x - t.x
    const ry = b.y - t.y

    // along-track: how far ahead of the bullet he is (negative = behind it, safe)
    const along = rx * dirX + ry * dirY
    if (along <= 0) continue                      // bullet already past him
    // Don't react until the bullet has actually closed in. `along` is how far the
    // bullet still has to travel to reach his level — a fresh shot from across the
    // map has a huge `along`, so this stops him flinching the instant you fire.
    if (along > DODGE_TRIGGER_DIST) continue

    // perpendicular miss distance of the bullet's path from his body
    const perp = rx * (-dirY) + ry * (dirX)
    if (Math.abs(perp) > DODGE_THREAT_RADIUS) continue   // it'll miss anyway

    // It's aimed at him and he has time. Maybe react.
    if (rng() > DODGE_CHANCE) continue

    // Step perpendicular to the bullet, away from its line (toward his side).
    let sx = -dirY
    let sy = dirX
    if (perp < 0) { sx = -sx; sy = -sy }   // flip to push him further off the line
    return { x: sx, y: sy }
  }
  return null
}

// Steer the bandit toward (tx,ty) at `speed`, with axis-separated collision and
// stuck detection. Returns whether it actually moved this frame.
function steerTo(
  b: Bandit,
  tx: number, ty: number,
  speed: number,
  step: number,
  collidesAt: (px: number, py: number) => boolean,
): boolean {
  const dx = tx - b.x
  const dy = ty - b.y
  if (dx * dx + dy * dy <= ARRIVE * ARRIVE) { b.vx = 0; b.vy = 0; return false }
  return steerToward(b, tx, ty, speed, step, BANDIT_STEER_PROBE, collidesAt, b.interiorKey === undefined)
}

function updateFacing(b: Bandit, gameTime: number, towardX: number) {
  if (gameTime < b.facingLockedUntil) return
  const want = towardX >= b.x
  if (want !== b.facingRight) {
    b.facingRight = want
    b.facingLockedUntil = gameTime + FACING_LOCK_MS
  }
}

export function updateBandits(
  bandits: Iterable<Bandit>,
  dt: number,
  gameTime: number,
  collidesAt: (px: number, py: number) => boolean,
  blocksLineOfSight: (px: number, py: number) => boolean,
  targets: readonly AiTarget[],
  bulletSpeed: number,
  fire: (bandit: Bandit, dirX: number, dirY: number) => void,
  threats: Threat[],
  rng: () => number,
  getTetherAnchor: (bandit: Bandit) => { x: number; y: number } | null,
  ignoreRange = false,
) {
  const step = dt / 1000
  for (const b of bandits) {
    if (b.dying) continue
    const target = nearestTarget(targets, b.x, b.y, t => !t.safe) ?? nearestTarget(targets, b.x, b.y)
    if (target?.peerId !== b.targetPeer) {
      b.targetPeer = target?.peerId ?? null
      b.lastPlayerSide = 0
    }
    const player: AiFocus = target ?? homeFocus(b.homeX, b.homeY)
    const playerSafe = player.safe
    if (b.manacled) { b.vx = 0; b.vy = 0; continue }
    const hasGun = b.contents !== null && b.contents.some(s => s && ITEMS[s.type]?.gunSpread != null)
    const hasAmmo = b.contents !== null && b.contents.some(s => s && (s.type === 'ammo' || s.type === 'colt_ammo'))
    const disarmed = b.contents !== null && (!hasGun || !hasAmmo)
    if (disarmed) {
      const fdx = b.x - player.x
      const fdy = b.y - player.y
      const fdist = Math.sqrt(fdx * fdx + fdy * fdy) || 0.0001
      const vx = (fdx / fdist) * WALK_SPEED
      const vy = (fdy / fdist) * WALK_SPEED
      if (vx !== 0) { const nx = b.x + vx * step; if (!collidesAt(nx, b.y)) b.x = nx }
      if (vy !== 0) { const ny = b.y + vy * step; if (!collidesAt(b.x, ny)) b.y = ny }
      b.vx = vx; b.vy = vy
      updateFacing(b, gameTime, b.x + fdx)
      continue
    }

    if (gameTime < b.knockbackUntil) {
      slideMove(b, b.vx * step, b.vy * step, collidesAt, b.interiorKey === undefined)
      continue
    }

    const tether = getTetherAnchor(b)
    if (tether) {
      const fdx = b.x - player.x
      const fdy = b.y - player.y
      const fdist = Math.sqrt(fdx * fdx + fdy * fdy) || 0.0001
      let vx = (fdx / fdist) * ROPED_FLEE_SPEED
      let vy = (fdy / fdist) * ROPED_FLEE_SPEED
      const pull = getBanditRopePull(b, tether)
      vx += pull.vx
      vy += pull.vy
      if (vx !== 0) {
        const nx = b.x + vx * step
        if (!collidesAt(nx, b.y)) b.x = nx
      }
      if (vy !== 0) {
        const ny2 = b.y + vy * step
        if (!collidesAt(b.x, ny2)) b.y = ny2
      }
      const rx = b.x - tether.x
      const ry = b.y - tether.y
      const dsq = rx * rx + ry * ry
      if (dsq > ROPED_LEASH_MAX * ROPED_LEASH_MAX) {
        const d = Math.sqrt(dsq)
        b.x = tether.x + (rx / d) * ROPED_LEASH_MAX
        b.y = tether.y + (ry / d) * ROPED_LEASH_MAX
      }
      updateFacing(b, gameTime, player.x)
      continue
    }

    if (playerSafe) {
      if (b.active) b.returningHome = true
      else {
        b.vx = 0; b.vy = 0
        updateFacing(b, gameTime, player.x)
        continue
      }
    }

    const dx = player.x - b.x
    const dy = player.y - b.y
    const dist = Math.sqrt(dx * dx + dy * dy)

    if (!b.active) {
      const side = Math.sign(dx)
      const crossedLine = b.lastPlayerSide !== 0 && side !== 0 && side !== b.lastPlayerSide && dist <= LINE_WAKE_MAX_DIST
      b.lastPlayerSide = side
      if (dist <= BANDIT_AGGRO_RANGE || crossedLine) {
        b.active = true
        if (crossedLine && dist > BANDIT_AGGRO_RANGE) b.wakeDelayUntil = gameTime + LINE_WAKE_DELAY_MS
      } else {
        updateFacing(b, gameTime, player.x)
        b.vx = 0; b.vy = 0
        continue
      }
    }

    if (!playerSafe && (ignoreRange || dist <= BANDIT_RANGE)) {
      b.lastInRangeAt = gameTime
      b.returningHome = false
    } else if (!b.returningHome && gameTime - b.lastInRangeAt > GIVE_UP_MS) {
      b.returningHome = true
    }

    if (b.returningHome) {
      const hdx = b.homeX - b.x
      const hdy = b.homeY - b.y
      if (hdx * hdx + hdy * hdy <= HOME_ARRIVE_DIST * HOME_ARRIVE_DIST) {
        b.active = false
        b.returningHome = false
        b.lastPlayerSide = 0
        b.vx = 0; b.vy = 0
        updateFacing(b, gameTime, player.x)
        continue
      }
      updateFacing(b, gameTime, b.homeX)
      steerTo(b, b.homeX, b.homeY, WALK_SPEED, step, collidesAt)
      continue
    }

    if (gameTime < b.wakeDelayUntil) {
      b.vx = 0; b.vy = 0
      continue
    }

    if (gameTime < b.retreatUntil) {
      updateFacing(b, gameTime, player.x)
      const tx = b.x + b.retreatX * 1000
      const ty = b.y + b.retreatY * 1000
      steerTo(b, tx, ty, MELEE_RETREAT_SPEED, step, collidesAt)
      continue
    }

    if (gameTime >= b.dodgeUntil && gameTime >= b.nextDodgeAt && dist > DODGE_MIN_PLAYER_DIST) {
      const d = pickDodge(b, threats, rng)
      if (d) {
        b.dodgeX = d.x; b.dodgeY = d.y
        b.dodgeUntil = gameTime + DODGE_COMMIT_MS
        b.nextDodgeAt = gameTime + DODGE_COMMIT_MS + DODGE_COOLDOWN_MS
      }
    }
    if (gameTime < b.dodgeUntil) {
      updateFacing(b, gameTime, player.x)
      const nx = b.x + b.dodgeX * DODGE_SPEED * step
      if (!collidesAt(nx, b.y)) b.x = nx
      const ny = b.y + b.dodgeY * DODGE_SPEED * step
      if (!collidesAt(b.x, ny)) b.y = ny
      continue
    }

    if (b.reloadUntil !== 0) {
      if (gameTime >= b.reloadUntil) {
        b.reloadUntil = 0
        b.ammo = BANDIT_MAG_SIZE
      } else {
        updateFacing(b, gameTime, player.x)
        const spot = findCoverSpot(b, player, collidesAt, blocksLineOfSight)
        const target = spot ?? { x: b.homeX, y: b.homeY }
        const tdx = target.x - b.x
        const tdy = target.y - b.y
        const atCover = (tdx * tdx + tdy * tdy) <= COVER_HUG_DIST * COVER_HUG_DIST
        if (!(atCover && hasCoverAt(b.x, b.y, player, blocksLineOfSight))) {
          const moved = steerTo(b, target.x, target.y, WALK_SPEED, step, collidesAt)
          if (!moved && (b.vx !== 0 || b.vy !== 0)) {
            if (++b.stuckFrames >= STUCK_LIMIT) b.stuckFrames = 0
          } else {
            b.stuckFrames = 0
          }
        } else {
          b.vx = 0; b.vy = 0
        }
        continue
      }
    }

    const inRange = ignoreRange || dist <= BANDIT_RANGE
    if (!inRange) {
      updateFacing(b, gameTime, player.x)
      steerTo(b, player.x, player.y, WALK_SPEED, step, collidesAt)
      continue
    }

    updateFacing(b, gameTime, player.x)
    if (dist > STANDOFF + STANDOFF_BAND) {
      steerTo(b, player.x, player.y, WALK_SPEED, step, collidesAt)
    } else if (dist < STANDOFF - STANDOFF_BAND) {
      const tx = b.x - (dx / (dist || 1)) * 50
      const ty = b.y - (dy / (dist || 1)) * 50
      steerTo(b, tx, ty, WALK_SPEED, step, collidesAt)
    } else {
      const nx = -(dy / (dist || 1))
      const ny = (dx / (dist || 1))
      const tx = b.x + nx * STRAFE_SPEED
      const ty = b.y + ny * STRAFE_SPEED
      const moved = steerTo(b, tx, ty, STRAFE_SPEED, step, collidesAt)
      if (!moved) { b.vx = 0; b.vy = 0 }
    }

    if (b.manacled) continue
    if (disarmed) continue
    if (gameTime - b.lastFireAt < b.fireDelay) continue
    if (hasCoverAt(b.x, b.y, player, blocksLineOfSight)) continue
    const dir = computeLeadDir(b.x, b.y + BANDIT_MUZZLE_DY, player.x, player.y, player.vx, player.vy, bulletSpeed)
    if (!dir) continue

    b.lastFireAt = gameTime
    b.fireDelay = BANDIT_FIRE_COOLDOWN_MS + rng() * BANDIT_FIRE_JITTER_MS
    b.ammo -= 1
    fire(b, dir.x, dir.y)
    if (b.ammo <= 0) b.reloadUntil = gameTime + BANDIT_RELOAD_MS
  }
}
