// Data-driven world settings schema.
//
// Everything about creating a new world — seed, density knobs, enemy frequency,
// gameplay toggles — lives here. The menu reads this list and renders itself,
// save files store the resolved values alongside state, and (eventually) the
// network layer ships the same object to joining peers. Adding a new setting
// is ONE entry in WORLD_SETTINGS plus wherever gen.ts reads the value.
//
// Rules:
//   • Never read a knob as a hardcoded constant in gen.ts / gameplay files.
//     Everything tunable goes here.
//   • The resolver (`resolveSettings`) fills in defaults for any missing keys,
//     so old save files load cleanly after a new setting is added.

export type SettingType = 'seed' | 'toggle' | 'choice' | 'text'

interface BaseSettingDef {
  id: string
  label: string
  help?: string
  editableAfterCreate?: boolean
  hiddenInForm?: boolean
  enabledWhen?: { setting: string; not: string }
}

export interface ChoiceSettingDef extends BaseSettingDef {
  type: 'choice'
  default: string
  options: readonly string[]
}

export interface ToggleSettingDef extends BaseSettingDef {
  type: 'toggle'
  default: boolean
}

export interface SeedSettingDef extends BaseSettingDef {
  type: 'seed'
  default: string
}

export interface TextSettingDef extends BaseSettingDef {
  type: 'text'
  default: string
}

export type SettingDef = ChoiceSettingDef | ToggleSettingDef | SeedSettingDef | TextSettingDef

export interface SettingCategory {
  id: string
  label: string
  settings: SettingDef[]
}

// Shared option vocabularies. Keep these small — more buckets = more tuning
// per setting in gen.ts. "default" is always the neutral middle.
export const DENSITY   = ['none', 'few', 'default', 'lots', 'tons'] as const
export const FREQUENCY = ['none', 'rare', 'default', 'often', 'relentless'] as const
export const SIZE      = ['small', 'medium', 'large'] as const
export const ONLINE_MODES = ['off', 'public', 'private'] as const
export type HostVisibility = typeof ONLINE_MODES[number]

// Numeric multipliers each bucket maps to. gen.ts multiplies its base density
// or frequency by this — so a setting's effect is a single table lookup, not a
// chain of ifs scattered across the codebase.
export const DENSITY_MULT: Record<string, number> = {
  none: 0, few: 0.4, default: 1, lots: 1.75, tons: 3,
}
export const FREQUENCY_MULT: Record<string, number> = {
  none: 0, rare: 0.35, default: 1, often: 2, relentless: 4,
}
export const SIZE_MULT: Record<string, number> = {
  small: 0.6, medium: 1, large: 1.6,
}
export const HILL_HEIGHT = ['none', 'low', 'default', 'high'] as const
export const HILL_SIZE = ['small', 'default', 'large'] as const
export const HILL_HEIGHT_LEVELS: Record<string, number> = {
  none: 0, low: 1, default: 2, high: 5,
}
export const HILL_SIZE_TILES: Record<string, number> = {
  small: 15, default: 20, large: 25,
}

// The schema. Extend here, UI/save/network pick it up automatically.
export const WORLD_SETTINGS: SettingCategory[] = [
  {
    id: 'world',
    label: 'World',
    settings: [
      { id: 'seed', label: 'Seed', type: 'seed', default: '',
        help: 'Leave blank for a random seed.' },
      { id: 'size', label: 'World Size', type: 'choice', default: 'medium',
        options: SIZE },
      { id: 'deathChest', label: 'Death Chest', type: 'toggle', default: true, editableAfterCreate: true,
        help: 'If on, your items are left in a chest at your grave.' },
      { id: 'online', label: 'Online', type: 'choice', default: 'off', options: ONLINE_MODES, editableAfterCreate: true, hiddenInForm: true },
      { id: 'password', label: 'Password', type: 'text', default: '', editableAfterCreate: true },

    ],
  },
  {
    id: 'terrain',
    label: 'Terrain',
    settings: [
      { id: 'rocks', label: 'Rocks',      type: 'choice', default: 'default', options: DENSITY },
      { id: 'trees', label: 'Tree Cover', type: 'choice', default: 'default', options: DENSITY },
      { id: 'grass', label: 'Grass',      type: 'choice', default: 'default', options: DENSITY },
      { id: 'hillHeight', label: 'Hill Height', type: 'choice', default: 'default', options: HILL_HEIGHT },
      { id: 'hillSize',   label: 'Hill Size',   type: 'choice', default: 'default', options: HILL_SIZE, enabledWhen: { setting: 'hillHeight', not: 'none' } },
    ],
  },
  {
    id: 'enemies',
    label: 'Enemies',
    settings: [
      { id: 'peaceful', label: 'Peaceful Mode', type: 'toggle', default: false, editableAfterCreate: true,
        help: 'Affects violent story events.' },
      { id: 'bandits',  label: 'Bandits',  type: 'choice', default: 'default', options: FREQUENCY },
      { id: 'coyotes',  label: 'Coyotes',  type: 'choice', default: 'default', options: FREQUENCY },
    ],
  },
]

// A flat key/value map of every setting's resolved value for a world.
// Stored verbatim on save files and (later) sent to joiners.
export type WorldSettings = Record<string, string | boolean>

// Fill in defaults for any missing keys. Call this on load so old saves — from
// before a setting existed — don't crash gen.ts with undefined.
export function resolveSettings(partial?: Partial<WorldSettings>): WorldSettings {
  const out: WorldSettings = {}
  for (const cat of WORLD_SETTINGS) {
    for (const s of cat.settings) {
      out[s.id] = partial?.[s.id] ?? s.default
    }
  }
  return out
}

// Hash a string seed to a 32-bit int for mulberry32-style RNGs. Empty string
// -> a random 32-bit int (so "" means "roll one for me" at create time).
const MAX_SEED = 0xFFFFFFFF

export function seedToInt(seed: string): number {
  if (!seed) return crypto.getRandomValues(new Uint32Array(1))[0]
  if (/^\d+$/.test(seed) && Number(seed) <= MAX_SEED) return Number(seed)
  let h = 2166136261 >>> 0
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
