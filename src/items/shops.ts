import type { ItemType } from './types'
import type { BuiltType } from '../game/state'
import type { PlayerState } from '../game/playerState'
import type { INTERIOR_PALETTES } from '../scenes/InteriorBackdrop'

export const DEFAULT_BULK_QTY = 10

export type ShopRequirement = 'hasCraftedRope' | 'hasCraftedPost' | 'hasCraftedBag' | 'hasPipeUnlock'
export type ShopUnlock = BuiltType | 'pipe'

export interface ShopItemRow {
  kind: 'item'
  type: ItemType
  price: number
  singleQty?: number
  bulkQty?: number
  requires?: ShopRequirement
  once?: boolean
}

export interface ShopUnlockRow {
  kind: 'unlock'
  unlock: ShopUnlock
  price: number
  name?: string
  description?: string
  sprite?: string
}

export interface ShopHeaderRow {
  kind: 'header'
  label: string
  singleLabel?: string
  bulkLabel?: string
}

export type ShopBuyRow = ShopItemRow | ShopUnlockRow
export type ShopRow = ShopBuyRow | ShopHeaderRow

export interface ShopDef {
  title: string
  palette: keyof typeof INTERIOR_PALETTES
  rows: ShopRow[]
}

const item = (type: ItemType, price: number, extra: Partial<ShopItemRow> = {}): ShopItemRow => ({ kind: 'item', type, price, ...extra })
const unlock = (target: ShopUnlock, price: number, extra: Partial<ShopUnlockRow> = {}): ShopUnlockRow => ({ kind: 'unlock', unlock: target, price, ...extra })
const header = (label: string, extra: Partial<ShopHeaderRow> = {}): ShopHeaderRow => ({ kind: 'header', label, ...extra })

const PIPE_UNLOCK = unlock('pipe', 200, { name: 'Pipes', description: 'Unlocks Pipes from the Tool Shop.', sprite: 'item_pipe' })

export const SHOPS = {
  shop: {
    title: 'Tool Shop',
    palette: 'toolShop',
    rows: [
      item('shovel', 100),
      item('axe', 500),
      item('pickaxe', 800),
      item('rope', 75, { requires: 'hasCraftedRope' }),
      item('post', 50, { requires: 'hasCraftedPost' }),
      item('bag', 280, { requires: 'hasCraftedBag' }),
      item('pipe', 35, { requires: 'hasPipeUnlock' }),
      item('fence_gate', 60, { requires: 'hasCraftedPost' }),
    ],
  },
  saloon: {
    title: 'Saloon',
    palette: 'saloon',
    rows: [
      item('whiskey', 100),
      item('widower', 5000, { once: true }),
    ],
  },
  gunsmith: {
    title: 'Gunsmith',
    palette: 'nursery',
    rows: [
      header('Firearms'),
      item('derringer', 600),
      item('colt', 1200),
      header('Ammo', { singleLabel: 'x25', bulkLabel: 'x50' }),
      item('colt_ammo', 10, { singleQty: 25, bulkQty: 50 }),
    ],
  },
  land_office: {
    title: 'Land Office',
    palette: 'landOffice',
    rows: [
      header('Las Salinas'),
      item('quarter_deed', 8000),
      item('modest_deed', 16000),
      item('proper_deed', 32000),
      item('grand_deed', 64000),
      header('Fort Worth'),
      item('fw_quarter_deed', 10000),
      item('fw_modest_deed', 20000),
      item('fw_proper_deed', 40000),
      item('fw_grand_deed', 80000),
    ],
  },
  livery: {
    title: 'Livery',
    palette: 'nursery',
    rows: [
      header('Equipment'),
      item('saddle', 800),
      item('quirt', 200),
      item('rope', 25),
      item('brand', 150),
      header('Consumables'),
      item('hay', 8),
      item('water', 5),
    ],
  },
  mercantile: {
    title: 'Mercantile',
    palette: 'nursery',
    rows: [
      header('Storage'),
      item('crate', 35),
      item('chest', 70),
      item('bag', 180),
      item('medium_bag', 360),
      item('sack', 500),
      item('barrel', 6),
      header('Materials'),
      item('twine', 18),
      item('canvas', 48),
      header('Consumables'),
      item('snake_oil', 250),
      header('Keys'),
      item('silver_key', 800),
      item('gold_key', 1200),
    ],
  },
  nursery: {
    title: 'Nursery',
    palette: 'nursery',
    rows: [
      item('hemp_seed', 10),
      item('cottonwood_sapling', 30),
    ],
  },
  tanner: {
    title: 'Tanner',
    palette: 'nursery',
    rows: [
      item('leather', 35),
    ],
  },
  charter_office: {
    title: 'Charter Office',
    palette: 'charterOffice',
    rows: [
      header('Plots'),
      unlock('field', 300),
      unlock('storage', 400),
      unlock('smelter', 500),
      header('Tools'),
      PIPE_UNLOCK,
    ],
  },
  fw_charter_office: {
    title: 'Charter Office',
    palette: 'charterOffice',
    rows: [
      header('Plots'),
      unlock('field', 300),
      unlock('storage', 400),
      unlock('smelter', 500),
      unlock('blast_furnace', 2000),
      header('Tools'),
      PIPE_UNLOCK,
    ],
  },
} satisfies Record<string, ShopDef>

export type ShopId = keyof typeof SHOPS

export function isShopId(key: string): key is ShopId {
  return key in SHOPS
}

export function shopRowKey(row: ShopBuyRow): string {
  return row.kind === 'item' ? row.type : row.unlock
}

export function findShopRow(shopId: ShopId, key: string): ShopBuyRow | null {
  for (const row of (SHOPS[shopId] as ShopDef).rows) {
    if (row.kind !== 'header' && shopRowKey(row) === key) return row
  }
  return null
}

export function shopOnceFlag(shopId: ShopId, row: ShopItemRow): string {
  return `shop_bought:${shopId}:${row.type}`
}

export function shopRowVisible(player: PlayerState, row: ShopRow): boolean {
  return row.kind !== 'item' || !row.requires || player[row.requires]
}

export function shopRowOwned(player: PlayerState, shopId: ShopId, row: ShopBuyRow): boolean {
  if (row.kind === 'unlock') return row.unlock === 'pipe' ? player.hasPipeUnlock : player.unlockedBuildings.has(row.unlock)
  return row.once === true && player.flags.has(shopOnceFlag(shopId, row))
}
