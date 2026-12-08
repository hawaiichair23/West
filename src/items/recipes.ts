import type { PlotState, PlayerState } from '../game/state'
import { type ItemType, type ItemStack } from './types'

export interface Recipe {
  inputs: { type: ItemType; count: number }[]
  pattern?: (ItemType | null)[]
  mirror?: boolean
  output: ItemType
  outputCount?: number
}

export const RECIPES: Recipe[] = [
  { inputs: [{ type: 'flour', count: 2 }, { type: 'water', count: 1 }], output: 'bread' },
  { inputs: [{ type: 'bread', count: 1 }, { type: 'sausage', count: 1 }], output: 'kolache' },
  { inputs: [{ type: 'canvas', count: 1 }, { type: 'canvas', count: 1 }, { type: 'twine', count: 1 }, { type: 'twine', count: 1 }], output: 'bag' },
  { inputs: [{ type: 'leather', count: 1 }, { type: 'twine', count: 1 }], output: 'quirt' },
  { inputs: [{ type: 'gold_bar', count: 1 }, { type: 'gold_bar', count: 1 }], output: 'bell' },
  { inputs: [{ type: 'sugar_cane', count: 1 }, { type: 'sugar_cane', count: 1 }], output: 'sugar', outputCount: 2 },
  { inputs: [{ type: 'crate', count: 1 }, { type: 'crate', count: 1 }], output: 'chest' },
  { inputs: [{ type: 'plank', count: 1 }, { type: 'iron_bar', count: 1 }], output: 'barrel' },
  { inputs: [{ type: 'sugar', count: 1 }, { type: 'bread', count: 1 }], output: 'tart' },
  { inputs: [{ type: 'hemp', count: 1 }, { type: 'hemp', count: 1 }], output: 'twine', outputCount: 2 },
  { inputs: [{ type: 'twine', count: 1 }, { type: 'twine', count: 1 }], output: 'rope' },
  { inputs: [{ type: 'iron_bar', count: 1 }, { type: 'wood', count: 1 }], output: 'brand' },
  { inputs: [{ type: 'iron_bar', count: 1 }, { type: 'clay', count: 1 }], output: 'pipe' },
  { inputs: [{ type: 'iron_bar', count: 1 }, { type: 'post', count: 1 }], output: 'iron_post' },
  {
    inputs: [{ type: 'iron_bar', count: 4 }],
    pattern: ['iron_bar', 'iron_bar', 'iron_bar', 'iron_bar'],
    output: 'manacles',
  },
  { inputs: [{ type: 'steel', count: 1 }, { type: 'pickaxe', count: 1 }], output: 'tempered_pick' },
  { inputs: [{ type: 'steel', count: 1 }, { type: 'axe', count: 1 }], output: 'tempered_axe' },
  { inputs: [{ type: 'steel', count: 1 }, { type: 'shovel', count: 1 }], output: 'tempered_shovel' },
  { inputs: [{ type: 'wood', count: 1 }, { type: 'wood', count: 1 }], output: 'post', outputCount: 2 },
  {
    inputs: [{ type: 'wood', count: 4 }],
    pattern: ['wood', 'wood', 'wood', 'wood'],
    output: 'plank',
    outputCount: 8,
  },
  { inputs: [{ type: 'plank', count: 1 }, { type: 'stone', count: 1 }], output: 'wheel' },
  {
    inputs: [{ type: 'twine', count: 4 }],
    pattern: ['twine', 'twine', 'twine', 'twine'],
    output: 'canvas',
  },
  {
    inputs: [{ type: 'canvas', count: 4 }],
    pattern: ['canvas', 'canvas', 'canvas', 'canvas'],
    output: 'sack',
  },
  {
    inputs: [{ type: 'plank', count: 2 }, { type: 'wheel', count: 2 }],
    pattern: ['plank', 'plank', 'wheel', 'wheel'],
    output: 'crafting_cart',
  },
  {
    inputs: [{ type: 'plank', count: 4 }],
    pattern: ['plank', 'plank', 'plank', 'plank'],
    output: 'crate',
  },
  {
    inputs: [{ type: 'stone', count: 4 }],
    pattern: ['stone', 'stone', 'stone', 'stone'],
    output: 'flagstone',
    outputCount: 4,
  },
  {
    inputs: [{ type: 'clay', count: 4 }],
    pattern: ['clay', 'clay', 'clay', 'clay'],
    output: 'sandstone',
    outputCount: 4,
  },
]

interface RecipeMatch {
  recipe: Recipe
  consume: Map<number, number>
}

function mirrorPattern(pattern: (ItemType | null)[]): (ItemType | null)[] {
  const n = Math.round(Math.sqrt(pattern.length))
  if (n * n !== pattern.length) return pattern
  const out: (ItemType | null)[] = new Array(pattern.length).fill(null)
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      out[r * n + c] = pattern[r * n + (n - 1 - c)]
    }
  }
  return out
}

function matchShaped(recipe: Recipe, stacks: (ItemStack | null)[], pattern: (ItemType | null)[]): RecipeMatch | null {
  if (pattern.length !== stacks.length) return null
  const consume = new Map<number, number>()
  for (let i = 0; i < stacks.length; i++) {
    const want = pattern[i]
    const have = stacks[i]
    if (want === null) {
      if (have !== null && have.count > 0) return null
    } else {
      if (!have || have.count < 1 || have.type !== want) return null
      consume.set(i, 1)
    }
  }
  return { recipe, consume }
}

function matchShapeless(recipe: Recipe, stacks: (ItemStack | null)[]): RecipeMatch | null {
  const filledIdx = stacks
    .map((s, i) => ({ s, i }))
    .filter((e): e is { s: ItemStack; i: number } => e.s !== null && e.s.count > 0)
  if (filledIdx.length !== recipe.inputs.length) return null

  const consume = new Map<number, number>()
  const usedSlot = new Set<number>()
  for (const input of recipe.inputs) {
    const hit = filledIdx.find(e => !usedSlot.has(e.i) && e.s.type === input.type && e.s.count >= input.count)
    if (!hit) return null
    usedSlot.add(hit.i)
    consume.set(hit.i, (consume.get(hit.i) ?? 0) + input.count)
  }
  return { recipe, consume }
}

function findMatch(stacks: (ItemStack | null)[]): RecipeMatch | null {
  for (const recipe of RECIPES) {
    if (recipe.pattern) {
      const m = matchShaped(recipe, stacks, recipe.pattern)
      if (m) return m
      if (recipe.mirror) {
        const fm = matchShaped(recipe, stacks, mirrorPattern(recipe.pattern))
        if (fm) return fm
      }
    } else {
      const m = matchShapeless(recipe, stacks)
      if (m) return m
    }
  }
  return null
}

export function previewCraft(plot: PlotState): ItemStack | null {
  if (plot.built !== 'workshop') return null
  const inputs = plot.craftInputs
  if (!inputs) return null
  const match = findMatch(inputs)
  if (!match) return null
  return { type: match.recipe.output, count: match.recipe.outputCount ?? 1 }
}

export function consumeCraft(plot: PlotState, player: PlayerState | undefined): ItemStack | null {
  if (plot.built !== 'workshop') return null
  const inputs = plot.craftInputs
  if (!inputs) return null
  const match = findMatch(inputs)
  if (!match) return null

  for (const [slot, amount] of match.consume) {
    const stack = inputs[slot]
    if (!stack) continue
    stack.count -= amount
    if (stack.count <= 0) inputs[slot] = null
  }

  const output = { type: match.recipe.output, count: match.recipe.outputCount ?? 1 }

  if (player) {
    if (output.type === 'rope') player.hasCraftedRope = true
    if (output.type === 'post') player.hasCraftedPost = true
    if (output.type === 'bag') player.hasCraftedBag = true
  }
  return output
}
