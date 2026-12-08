// Named colors used throughout the game. Hex numbers Phaser wants, not strings.
// Font sizes. Centralized so the look changes in one place — change a value
// here and every label using it updates. Tuned for the current bitmap font.
export const FONT = {
  desc: 14,    // item descriptions
  cost: 16,    // cost / price numbers
  name: 18,    // item names, row labels
  title: 24,   // panel titles
  count: 20,   // stack-count numbers on slots
  gold: 19,    // gold amount in the top bar
} as const

export const COLORS = {
  // player
  playerShirt: 0xCC2222,    // matches RD in the player sprite; used for the hurt flash
  peerShirt2: 0x2E6BE0,
  peerShirt3: 0x3BC045,
  peerShirt4: 0x9340CC,
  // world & background
  worldBg: 0xF0EBDC,
  worldBorder: 0xC8C0AA,    // warm grey

  // plots
  plotFill: 0xE8E0CC,       // slightly darker cream
  plotBorder: 0xC8C0AA,     // warm grey
  plotPriceTag: 0x6B5D4F,   // dark warm gray, for "$" on empty plots
  craftSymbol: 0x9A8B7A,    // lighter gray than $, for + and arrow in crafter panel

  // ui (placeholders for later)
  uiBarBg: 0x1A110A,        // dark brown — shared by the top HUD bar, Phaser canvas backdrop, and the main-menu left panel
  uiBarFill: 0xFFD700,      // gold
  uiText: 0xF5F0E1,         // light cream text
  uiGold: 0xDAA520,         // dark gold, for the gold counter

  // progress bar on a building plot
  progressBg: 0x333333,     // dark track
  progressFill: 0xDAA520,   // gold fill

  // tooltip tool stat line (mining, etc.)
  statText: 0x4E43E9,

  // menu — disabled (unaffordable) row text
  menuDisabled: 0x8A8270,   // muted dark gray-cream — clearly "off" vs uiText (dark interior panels)
  buildMenuDisabled: 0xD8D2C0,   // light gray-cream — build menu's lighter panel

  // slot hover color
  slotHover: 0xFFFFE8,

  // menu slot + container panel tint — neutral mid gray, light enough for items
  // to contrast against it without the warm cream cast
  interiorPanel: 0x6B7388,

  // slot background — darker than the panel for contrast within the panel
  slotBg: 0x5E6577,

  // generic
  black: 0x000000,          // bars, shades, overlays
  white: 0xFFFFFF,          // selection outline, plain white text
  countShadow: 0xB0B0B0,    // multiply drop-shadow behind stack counts
  upgradeGreen: 0x44CC44,   // "next level" stat preview text

  // world detail
  dirtDig: [0x5A3D1F, 0x7A5230, 0x3D2A14, 0x8B5A2B], // shovel-dug dirt debris
  honseFootprint: 0x6B5438, // faint tracks left by honses
  treeShadow: 0x000000,     // soft shadow cast under trees

  elevationShadeSalt: 0x8B6A45,
  elevationShadeGrass: 0x3F6A4E,
  elevationLightGrass: 0xD8E86A,

  pingGood: 0x5BC236,
  pingOk: 0xE8C33A,
  pingBad: 0xCC4444,
  pingOff: 0x3A2E24,
  playerListRow: 0x2B1E14,

  elevationGrid: 0x000000,
}



export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 0xFF) + ((((b >> shift) & 0xFF) - ((a >> shift) & 0xFF)) * t))
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

export function hexColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`
}

export const PLAYER_SHIRT_COLORS = [COLORS.playerShirt, COLORS.peerShirt2, COLORS.peerShirt3, COLORS.peerShirt4] as const
