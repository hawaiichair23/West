import Phaser from 'phaser'
import { addPanelTitle } from '../panelTitle'
import { COLORS, FONT, hexColor } from '../colors'
import { BUILDINGS, BUILDING_LIST, INVENTORY_SIZE, HOTBAR_SIZE, BASE_MAX_HEALTH, state, Terrain, type BuiltType } from '../game/state'
import type { EntityId } from '../game/sharedState'
import { submitIntent } from '../game/intents'
import { ITEMS, RARITY_LABEL, RARITY_COLOR, type ItemStack, type ItemType, type ItemDef, type Rarity } from '../items/types'
import { DragController } from '../ui/DragController'
import { DialogueBox, type DialogueLine } from '../ui/DialogueBox'
import { CursorController } from '../ui/CursorController'
import { attachSlotHover, attachSlotTooltip, slotTooltips } from '../ui/hover'
import { makeCountLabel, stackStamp } from '../ui/slotFactory'
import { isLockbox } from '../items/lootTables'
import { localRoll } from '../game/rng'
import { containerContents, crateInReach, type ContainerRef, type SlotRef } from '../game/slots'
import { outlineIcon } from '../ui/iconOutline'
import { getLocalPlayer, getPlayers, LOCAL_PEER_ID, playerTexture, type PlayerState } from '../game/playerState'
import { sharedState } from '../game/sharedState'
import { hostPeerId } from '../game/net/session'
import { pingBars } from '../game/net/netConfig'
import { PING_BAR_COUNT, pingTextureKey } from '../sprites/data'
import { formatGameTime } from '../game/worldSim'
import { isPostSpecies } from '../world/fences'
import { MALLET_CYCLE_KEY, MALLET_WIDTH_KEY, nextRiverWidth, malletModeName } from '../world/mallet'
import { CALL_KEY, CALL_PROMPT_RADIUS, cattleNear } from '../world/honse'
import type { Overworld } from './Overworld'


const BAR_HEIGHT = 40
export const GOLD_CHANGED_EVENT = 'gold-changed'
const HEART_SPACING = 28
const HEART_SCALE = 3
const HEARTS_GAP_X = 34

const PICKUP_TOAST_DURATION = 3000
const PICKUP_TOAST_FADE = 500
const PICKUP_TOAST_ROW_H = 36
const PICKUP_TOAST_RIGHT_PAD = 16
const PICKUP_TOAST_BOTTOM_PAD = 100
const PICKUP_TOAST_ICON_GAP = 10
const PICKUP_TOAST_DEPTH = 300

const DEATH_DEPTH = 20000
const DEATH_TITLE = 'Departed this life:'
const DEATH_BUTTON = 'Respawn'
const DEATH_TITLE_SIZE = 72
const DEATH_NAME_SIZE = 18
const DEATH_TEXT_SIZE = 20
const DEATH_BUTTON_SIZE = 24
const DEATH_TITLE_DY = -100
const DEATH_NAME_DY = -10
const DEATH_TIME_DY = 30
const DEATH_BUTTON_DY = 110

const PLAYER_LIST_DEPTH = 12000
const PLAYER_LIST_TOP = 16
const PLAYER_LIST_W = 380
const PLAYER_LIST_PAD = 16
const PLAYER_LIST_TITLE_H = 32
const PLAYER_LIST_ROW_H = 40
const PLAYER_LIST_ROW_GAP = 6
const PLAYER_LIST_ROW_INSET = 10
const PLAYER_LIST_AVATAR_SCALE = 3
const PLAYER_LIST_PING_SCALE = 3
const PLAYER_LIST_HOST_TAG = 'HOST'



function heartSpriteForFill(fill: number, kind: 'heal' | 'const' | 'temp' = 'heal'): string {
  const p = kind === 'const' ? 'heart_const_' : kind === 'temp' ? 'heart_temp_' : 'heart_'
  return fill >= 1 ? `${p}full`
    : fill >= 0.75 ? `${p}3q`
    : fill >= 0.5 ? `${p}half`
    : fill >= 0.25 ? `${p}1q`
    : `${p}empty`
}

function statLinesFor(def: ItemDef): string[] {
  const lines: string[] = []
  if (def.mining != null) lines.push(`Mining ${def.mining}`)
  if (def.chopping != null) lines.push(`Chopping ${def.chopping}`)
  if (def.digging != null) lines.push(`Digging ${def.digging}`)
  if (def.combat != null) lines.push(`Combat ${def.combat}`)
  if (def.maxHeartsBonus != null) lines.push('Permanently increases constitution.')
  if (def.tempHeartsBonus != null) lines.push('Temporarily boosts constitution.')
  return lines
}

export class UI extends Phaser.Scene {
  private goldText!: Phaser.GameObjects.Text
  private goldAmountText!: Phaser.GameObjects.BitmapText
  private drawnGold = 0
  private hearts: Phaser.GameObjects.Sprite[] = []
  private heartsStartX = 0
  private drawnHealth = Number.NaN
  private deathScreen: Phaser.GameObjects.Container | null = null
  private deathElapsed = 0
  private dragController!: DragController
  private cursorController!: CursorController

  private invIcons: (Phaser.GameObjects.Sprite | null)[] = []
  private invCounts: (Phaser.GameObjects.GameObject | null)[] = []
  private invSlotPos: { x: number; y: number }[] = []
  private invStamps: (string | undefined)[] = []
  private hotbarObjects: Phaser.GameObjects.GameObject[] = []

  private upperInvOpen = false
  private upperInvObjects: Phaser.GameObjects.GameObject[] = []

  private dockedInvOpen = false
  private dockedInvObjects: Phaser.GameObjects.GameObject[] = []
  private hotbarBarBg: Phaser.GameObjects.NineSlice | null = null

  private inspectBg!: Phaser.GameObjects.Rectangle
  private inspectBorder!: Phaser.GameObjects.Rectangle

  private inspectName!: Phaser.GameObjects.BitmapText
  private inspectAttr!: Phaser.GameObjects.BitmapText
  private inspectDesc!: Phaser.GameObjects.BitmapText
  private inspectRegion!: Phaser.GameObjects.BitmapText
  private inspectRarity!: Phaser.GameObjects.BitmapText
  private inspectStats: Phaser.GameObjects.BitmapText[] = []
  private inspectHearts: Phaser.GameObjects.Sprite[] = []
  private inspectHoveredType: string | null = null
  private inspectHoveredRarity: Rarity | null = null
  private topBar!: Phaser.GameObjects.Rectangle
  private selectionIndicator!: Phaser.GameObjects.Sprite
  private selectionLabel!: Phaser.GameObjects.BitmapText
  private selectionLabelBg!: Phaser.GameObjects.Rectangle
  private selectionLabelLineH = 0
  private selectionLabelTween: Phaser.Tweens.Tween | null = null

  private bagPanels: (BagPanel | null)[] = [null, null]

  private menuContainer!: Phaser.GameObjects.Container
  private menuShade!: Phaser.GameObjects.Rectangle
private menuPlotId: EntityId | null = null

  private openContainer: ContainerRef | null = null
  private lockboxId: EntityId | null = null
  private keyholePos: { x: number; y: number } | null = null
  private crateObjects: Phaser.GameObjects.GameObject[] = []
  private unlockEvents: Phaser.Time.TimerEvent[] = []
  private unlockParticles: Phaser.GameObjects.Rectangle[] = []
  private crateIcons: (Phaser.GameObjects.Sprite | null)[] = []
  private crateCounts: (Phaser.GameObjects.GameObject | null)[] = []
  private crateSlotPos: { x: number; y: number }[] = []
  private crateStamps: string[] = []
  private crateShade: Phaser.GameObjects.Rectangle | null = null
  private menuRowTexts: Record<string, Phaser.GameObjects.BitmapText[]> = {}

  private pickupToasts: {
    type: ItemType
    count: number
    container: Phaser.GameObjects.Container
    icon: Phaser.GameObjects.Sprite
    titleShadow: Phaser.GameObjects.BitmapText
    titleMain: Phaser.GameObjects.BitmapText
    expiresAt: number   // state.gameTime ms at which the fade begins
  }[] = []

  private tabKey!: Phaser.Input.Keyboard.Key
  private playerList!: Phaser.GameObjects.Container
  private playerListKey = ''
  private reloadHint: Phaser.GameObjects.Container | null = null

  private postModeHint: Phaser.GameObjects.Container | null = null
  private malletCycleHint: Phaser.GameObjects.Container | null = null
  private malletModeHint: Phaser.GameObjects.Container | null = null
  private riverWidthHint: Phaser.GameObjects.Container | null = null
  private callHint: Phaser.GameObjects.Container | null = null
  private hintBaseY = 0
  private hintRowH = 0
  private postModeHintText: Phaser.GameObjects.BitmapText | null = null
  private postModeHintShadow: Phaser.GameObjects.BitmapText | null = null

  private interactMenuBorder!: Phaser.GameObjects.Rectangle
  private interactMenuBg!: Phaser.GameObjects.Rectangle
  private interactMenuRowBgs: Phaser.GameObjects.Rectangle[] = []
  private interactMenuRowLabels: Phaser.GameObjects.BitmapText[] = []
  private interactMenuOptions: { label: string; act: () => void }[] = []
  private interactMenuVisible = false

  private dialogueBox!: DialogueBox

  constructor() {
    super('UI')
  }

  getDragController(): DragController {
    return this.dragController
  }

  getCursorController(): CursorController {
    return this.cursorController
  }

  isCrateOpen(): boolean {
    return this.openContainer !== null || this.lockboxId !== null
  }

  isMenuOpen(): boolean {
    return this.isCrateOpen() || this.upperInvOpen || this.menuContainer.visible || this.isDialogueOpen()
  }

  isBuildMenuOpen(): boolean {
    return this.menuContainer.visible
  }

  isPointerOverInventory(px: number, py: number): boolean {
    const h = this.scale.height
    if (this.upperInvOpen) return true
    if (py >= h - UI_BAR_HEIGHT - 34) return true
    for (const panel of this.bagPanels) {
      if (panel && panel.containsPoint(px, py)) return true
    }
    return false
  }

  preload() {
    this.load.bitmapFont('main', 'minecraftbm.png', 'minecraftbm.xml')
    this.load.bitmapFont('mainSmall', 'minecraftbmsmall.png', 'minecraftbmsmall.xml')
    this.load.image('menu-bg', 'menu.png')
    this.load.image('menu-slot', 'slot.png')
    this.load.image('menu-longslot', 'longslot.png')
  }

  create() {
    const w = this.cameras.main.width
    const h = this.cameras.main.height

    const trackedReg: Array<[string, Function]> = []
    const trackedScale: Array<[string, Function]> = []
    const origRegOn = this.registry.events.on.bind(this.registry.events)
    const origScaleOn = this.scale.on.bind(this.scale)
    this.registry.events.on = ((event: string, fn: any, ctx?: any) => {
      trackedReg.push([event, fn])
      return origRegOn(event, fn, ctx)
    }) as typeof this.registry.events.on
    this.scale.on = ((event: string, fn: any, ctx?: any) => {
      trackedScale.push([event, fn])
      return origScaleOn(event, fn, ctx)
    }) as typeof this.scale.on

    this.buildControlHints()

    this.dragController = new DragController(this)
    this.cursorController = new CursorController(this)

    this.topBar = this.add.rectangle(0, 0, w, BAR_HEIGHT, COLORS.uiBarBg).setOrigin(0, 0)
    const initialGold = getLocalPlayer().gold
    const goldLabelColor = hexColor(COLORS.uiText)
    this.goldText = this.add.text(12, BAR_HEIGHT / 2 + 2, `-GOLD-`, { fontFamily: 'Polaris', fontSize: '14px', color: goldLabelColor })
      .setOrigin(0, 0.5)
    const goldAmountX = this.goldText.x + this.goldText.width + 8
    this.goldAmountText = this.add.bitmapText(goldAmountX, BAR_HEIGHT / 2 - 2, 'everyday', `${initialGold}`, 14)
      .setOrigin(0, 0.5)
      .setTint(COLORS.uiText)

    this.drawnGold = getLocalPlayer().gold

    this.heartsStartX = this.goldAmountText.x + this.goldAmountText.width + HEARTS_GAP_X
    this.hearts = []
    this.drawnHealth = Number.NaN
    while (this.hearts.length < getLocalPlayer().maxHealth) this.addHeart()
    this.syncHearts()
    this.registry.events.on('changedata-inCombat', () => {
      if (getLocalPlayer().heartsRevealed) {
        for (const h of this.hearts) h.setVisible(true)
      }
    })

    this.registry.events.on('toggle-inventory', () => {
      if (this.upperInvOpen) this.closeUpperInventory()
      else this.openUpperInventory()
    })

    const INSPECT_DEPTH = 11000
    this.inspectBorder = this.add.rectangle(0, 0, 10, 10, 0x2D0054, 1)
      .setOrigin(0, 0).setDepth(INSPECT_DEPTH).setVisible(false)

    this.inspectBg = this.add.rectangle(0, 0, 10, 10, 0x100010, 0.94)
      .setOrigin(0, 0).setDepth(INSPECT_DEPTH + 3).setVisible(false)
    this.inspectName = this.add.bitmapText(0, 0, 'main', '', FONT.name)
      .setTint(COLORS.uiText).setDepth(INSPECT_DEPTH + 4).setVisible(false)
    this.inspectAttr = this.add.bitmapText(0, 0, 'main', '', FONT.desc)
      .setTint(0x6E6E6E).setDepth(INSPECT_DEPTH + 4).setVisible(false)
    this.inspectDesc = this.add.bitmapText(0, 0, 'main', '', FONT.desc)
      .setTint(0x999999).setDepth(INSPECT_DEPTH + 4).setVisible(false)
    this.inspectRegion = this.add.bitmapText(0, 0, 'main', '', FONT.desc)
      .setTint(0x6B6B6B).setDepth(INSPECT_DEPTH + 4).setVisible(false)
    this.inspectRarity = this.add.bitmapText(0, 0, 'main', '', FONT.desc)
      .setDepth(INSPECT_DEPTH + 4).setVisible(false)
    for (let i = 0; i < 3; i++) {
      this.inspectStats.push(
        this.add.bitmapText(0, 0, 'main', '', FONT.desc)
          .setTint(COLORS.statText).setDepth(INSPECT_DEPTH + 4).setVisible(false),
      )
    }
    for (let i = 0; i < BASE_MAX_HEALTH; i++) {
      this.inspectHearts.push(
        this.add.sprite(0, 0, 'heart_full')
          .setOrigin(0, 0.5).setScale(2).setDepth(INSPECT_DEPTH + 4).setVisible(false),
      )
    }

    this.buildInventoryBar(w, h)

    this.syncBagPanels()

    this.input.on('wheel', (p: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => {
      const block = this.registry.get('wheel-block-rect') as { x: number; y: number; w: number; h: number } | undefined
      if (block && p.x >= block.x && p.x <= block.x + block.w && p.y >= block.y && p.y <= block.y + block.h) return
      const dir = dy > 0 ? 1 : -1
      const next = (getLocalPlayer().selectedInventorySlot + dir + HOTBAR_SIZE) % HOTBAR_SIZE
      this.setSelectedSlot(next)
    })

    const kb = this.input.keyboard!
    const slotKeys = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']
    for (let i = 0; i < slotKeys.length; i++) {
      kb.on(`keydown-${slotKeys[i]}`, () => this.setSelectedSlot(i))
    }
    this.tabKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.TAB)
    this.events.on(Phaser.Scenes.Events.WAKE, () => this.tabKey.reset())
    this.playerList = this.add.container(0, 0).setDepth(PLAYER_LIST_DEPTH).setVisible(false)
    this.playerListKey = ''


    this.menuShade = this.add.rectangle(0, 0, w, h, COLORS.black, 0.4)
      .setOrigin(0, 0)
      .setInteractive()
      .setVisible(false)
    this.menuShade.on('pointerdown', () => this.closeMenu())

    this.input.keyboard!.on('keydown-ESC', () => {
      if (this.menuContainer.visible) this.closeMenu()
      else if (this.isCrateOpen()) this.closeCrate()
      else if (this.upperInvOpen) this.closeUpperInventory()
    })

    this.menuContainer = this.add.container(w / 2, h / 2).setVisible(false)

this.registry.events.on('open-build-menu', (plotId: EntityId) => {
      this.openMenu(plotId)
    })

    this.registry.events.on('open-crate', (crateId: EntityId) => {
      const crate = state.placedCrates.get(crateId)
      if (!crate) return
      if (isLockbox(crate.item) && !crate.unlocked) {
        this.openLockedLockbox(crateId)
        return
      }
      const title = ITEMS[crate.item ?? 'crate']?.name ?? 'Crate'
      this.openCrate({ kind: 'crate', id: crateId }, title, crate.item)
    })
    this.registry.events.on('open-body', (bodyId: EntityId) => {
      const body = state.banditBodies.get(bodyId)
      if (body) this.openCrate({ kind: 'body', id: bodyId }, body.name, 'crate')
    })
    this.registry.events.on('open-captive', (banditId: EntityId) => {
      const ba = state.bandits.get(banditId)
      if (ba) this.openCrate({ kind: 'captive', id: banditId }, ba.name, 'crate')
    })

    this.registry.events.on('interior-entered', () => {
      if (this.menuContainer.visible) this.closeMenu()
      if (this.isCrateOpen()) this.closeCrate()
      if (this.upperInvOpen) this.closeUpperInventory()
    })
    this.registry.events.on('interior-panel-ready', () => {
      this.showDockedInventory()
    })
    this.registry.events.on('interior-exited', () => {
      this.hideDockedInventory()
    })

    this.buildInteractMenu()
    this.dialogueBox = new DialogueBox(this)
    this.registry.events.on('open-dialogue', (lines: DialogueLine[]) => {
      this.dialogueBox.openLines(lines)
    })
    this.registry.events.on('close-dialogue', () => {
      this.dialogueBox.close()
    })
    this.input.on('pointerdown', () => {
      if (this.interactMenuVisible) {
        this.closeInteractMenu()
        this.registry.events.emit('interact-menu-dismissed')
      }
    })
    this.registry.events.on('open-interact-menu', (options: { label: string; act: () => void }[], sx: number, sy: number) => {
      this.openInteractMenu(options, sx, sy)
    })
    this.registry.events.on('close-interact-menu', () => {
      this.closeInteractMenu()
    })

    this.scale.on('resize', (gameSize: Phaser.Structs.Size) => {
      const nw = gameSize.width
      const nh = gameSize.height
      this.topBar.setSize(nw, BAR_HEIGHT)
      this.menuShade.setSize(nw, nh)
      this.menuContainer.setPosition(nw / 2, nh / 2)
      this.teardownInventoryBar()
      this.buildInventoryBar(nw, nh)
      for (let i = 0; i < this.bagPanels.length; i++) {
        this.bagPanels[i]?.destroy()
        this.bagPanels[i] = null
      }
      this.syncBagPanels()
      if (this.upperInvOpen) {
        this.teardownUpperInventory()
        this.buildUpperInventory(nw, nh)
      }
      this.layoutPickupToasts()
      if (this.deathScreen) this.showDeathScreen(this.deathElapsed)
    })

    this.registry.events.on('player-died', (elapsedMs: number) => {
      if (this.menuContainer.visible) this.closeMenu()
      if (this.isCrateOpen()) this.closeCrate()
      if (this.upperInvOpen) this.closeUpperInventory()
      this.dialogueBox.close()
      this.showDeathScreen(elapsedMs)
    })
    this.registry.events.on('player-respawned', () => this.hideDeathScreen())

    this.registry.events.on = origRegOn as typeof this.registry.events.on
    this.scale.on = origScaleOn as typeof this.scale.on
    const detachTracked = () => {
      for (const [e, f] of trackedReg) this.registry.events.off(e, f as any)
      for (const [e, f] of trackedScale) this.scale.off(e, f as any)
    }
    this.events.once('shutdown', detachTracked)
    this.events.once('destroy', detachTracked)
  }

  private showDeathScreen(elapsedMs: number) {
    this.deathElapsed = elapsedMs
    this.deathScreen?.destroy()
    const w = this.scale.width
    const h = this.scale.height
    const bg = this.add.rectangle(0, 0, w, h, COLORS.uiBarBg, 1).setOrigin(0, 0).setInteractive()
    const title = this.add.text(w / 2, h / 2 + DEATH_TITLE_DY, DEATH_TITLE, {
      fontFamily: 'Retrogression', fontSize: `${DEATH_TITLE_SIZE}px`, color: hexColor(COLORS.uiText),
    }).setOrigin(0.5)
    const name = this.add.text(w / 2, h / 2 + DEATH_NAME_DY, getLocalPlayer().name, {
      fontFamily: 'Polaris', fontSize: `${DEATH_NAME_SIZE}px`, color: hexColor(COLORS.uiText),
    }).setOrigin(0.5)
    const time = this.add.text(w / 2, h / 2 + DEATH_TIME_DY, formatGameTime(elapsedMs), {
      fontFamily: 'Polaris', fontSize: `${DEATH_TEXT_SIZE}px`, color: hexColor(COLORS.menuDisabled),
    }).setOrigin(0.5)
    const button = this.add.text(w / 2, h / 2 + DEATH_BUTTON_DY, DEATH_BUTTON, {
      fontFamily: 'Polaris', fontSize: `${DEATH_BUTTON_SIZE}px`, color: hexColor(COLORS.uiText),
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
    button.on('pointerover', () => button.setColor(hexColor(COLORS.uiGold)))
    button.on('pointerout', () => button.setColor(hexColor(COLORS.uiText)))
    button.on('pointerup', () => this.registry.events.emit('respawn-requested'))
    this.deathScreen = this.add.container(0, 0, [bg, title, name, time, button]).setDepth(DEATH_DEPTH)
  }

  private hideDeathScreen() {
    this.deathScreen?.destroy()
    this.deathScreen = null
  }

  private rebuildBuildMenu() {
    this.menuContainer.removeAll(true)
    this.menuRowTexts = {} as Record<BuiltType, Phaser.GameObjects.BitmapText[]>

    const unlocked = BUILDING_LIST.filter(t => getLocalPlayer().unlockedBuildings.has(t))
    const rowCount = Math.max(1, unlocked.length)

    const ICON_W = 48
    const NAME_W = 330
    const COST_W = 48
    const GAP = 4
    const ROW_W = ICON_W + GAP + NAME_W + GAP + COST_W
    const ROW_H = 48
    const ROW_GAP = 8

    const MENU_PAD_X = 24
    const MENU_PAD_Y = 24
    const TITLE_BAND = 36
    const rowStackH = rowCount * ROW_H + (rowCount - 1) * ROW_GAP
    const MENU_W = ROW_W + MENU_PAD_X * 2
    const MENU_H = TITLE_BAND + rowStackH + MENU_PAD_Y * 2

    const bg = this.add.nineslice(0, 0, 'menu-bg', undefined, MENU_W, MENU_H, 16, 16, 16, 16)
      .setInteractive()
    bg.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation()
    })
    this.menuContainer.add(bg)

    const topRowY = -((rowCount - 1) / 2) * (ROW_H + ROW_GAP)
    const title = addPanelTitle(this, 0, topRowY - ROW_H / 2 - 18, 'Build')
    this.menuContainer.add(title)

    const iconX = -ROW_W / 2 + ICON_W / 2
    const nameX = iconX + ICON_W / 2 + GAP + NAME_W / 2
    const costX = nameX + NAME_W / 2 + GAP + COST_W / 2

    unlocked.forEach((type, i) => {
      const def = BUILDINGS[type]
      const rowY = topRowY + i * (ROW_H + ROW_GAP)

      const iconSlot = this.add.image(iconX, rowY, 'menu-slot').setInteractive()
      const nameSlot = this.add.image(nameX, rowY, 'menu-longslot').setInteractive()
      const costSlot = this.add.image(costX, rowY, 'menu-slot').setInteractive()
      const iconHover = attachSlotHover(this, iconSlot, iconX, rowY, ICON_W, ROW_H)
      const nameHover = attachSlotHover(this, nameSlot, nameX, rowY, NAME_W, ROW_H)
      const costHover = attachSlotHover(this, costSlot, costX, rowY, COST_W, ROW_H)

      const icon = this.add.sprite(iconX, rowY, type).setScale(2)
      const labelX = nameX - NAME_W / 2 + 12
      const label = this.add.bitmapText(labelX, rowY - 8, 'main', def.name, 18)
        .setOrigin(0, 0.5)
        .setTint(COLORS.uiText)
      const desc = this.add.bitmapText(labelX, rowY + 10, 'mainSmall', def.description, 14)
        .setOrigin(0, 0.5)
        .setTint(COLORS.uiText)
      const cost = this.add.bitmapText(costX - 6, rowY + 3, 'main', `${def.cost}`, 16)
        .setOrigin(0.5, 0.5)
        .setTint(COLORS.uiText)
      const coin = this.add.sprite(costX + 12, rowY, 'gold_coin').setScale(2)

      this.menuRowTexts[type] = [label, desc, cost]
      this.menuContainer.add([iconSlot, nameSlot, costSlot, icon, label, desc, cost, coin, iconHover, nameHover, costHover])

      const onClick = (p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
        if (!p.leftButtonDown()) return        // buy on left-click only
        ev.stopPropagation()
        if (getLocalPlayer().gold < def.cost) return  // can't afford — block
        this.attemptBuy(type)
      }
      iconSlot.on('pointerdown', onClick)
      nameSlot.on('pointerdown', onClick)
      costSlot.on('pointerdown', onClick)
    })
  }

private openMenu(plotId: EntityId) {
this.menuPlotId = plotId
    this.rebuildBuildMenu()
    this.menuShade.setVisible(true)
    this.menuContainer.setVisible(true)
    this.refreshMenuAffordability()
  }

  private addHeart() {
    const heart = this.add.sprite(this.heartsStartX + this.hearts.length * HEART_SPACING, BAR_HEIGHT / 2, 'heart_full')
      .setOrigin(0, 0.5)
      .setScale(HEART_SCALE)
      .setVisible(getLocalPlayer().heartsRevealed)
    this.hearts.push(heart)
  }

  private syncGold() {
    const self = getLocalPlayer()
    if (self.gold === this.drawnGold) return
    this.drawnGold = self.gold
    this.goldAmountText.setText(`${self.gold}`)
    if (this.menuContainer && this.menuContainer.visible) this.refreshMenuAffordability()
    this.registry.events.emit(GOLD_CHANGED_EVENT)
  }

  private syncHearts() {
    const self = getLocalPlayer()
    const max = self.maxHealth
    if (max !== this.hearts.length) {
      const gained = max > this.hearts.length
      while (this.hearts.length < max) this.addHeart()
      while (this.hearts.length > max) this.hearts.pop()?.destroy()
      this.drawnHealth = Number.NaN
      if (gained) this.flashHearts()
    }
    if (self.health === this.drawnHealth) return
    this.drawnHealth = self.health
    for (let i = 0; i < this.hearts.length; i++) {
      const fill = Math.max(0, Math.min(1, self.health - i))
      this.hearts[i].setTexture(heartSpriteForFill(fill))
    }
  }

  private flashHearts() {
    for (const h of this.hearts) h.setVisible(true)
    let on = true
    const event = this.time.addEvent({
      delay: 500,
      repeat: 7,
      callback: () => {
        if (event.repeatCount === 0) {
          for (const h of this.hearts) h.setVisible(getLocalPlayer().heartsRevealed)
        } else {
          on = !on
          for (const h of this.hearts) h.setVisible(on)
        }
      },
    })
  }

  private refreshMenuAffordability() {
    const gold = getLocalPlayer().gold
    for (const type of Object.keys(this.menuRowTexts) as BuiltType[]) {
      const def = BUILDINGS[type]
      const tint = gold >= def.cost ? COLORS.uiText : COLORS.buildMenuDisabled
      for (const t of this.menuRowTexts[type]) t.setTint(tint)
    }
  }

  closeMenu() {
this.menuPlotId = null
    this.menuShade.setVisible(false)
    this.menuContainer.setVisible(false)
  }

  private attemptBuy(type: BuiltType) {
if (this.menuPlotId === null) return
this.registry.events.emit('buy-building', this.menuPlotId, type)
    this.closeMenu()
  }

  private buildInventoryBar(w: number, h: number) {
    const SLOT = 48
    const GAP = 4
    const PAD_X = 16
    const PAD_Y = 12
    const layoutW = HOTBAR_SIZE * SLOT + (HOTBAR_SIZE - 1) * GAP

    const barW = layoutW + PAD_X * 2
    const barH = SLOT + PAD_Y * 2
    const barY = h - barH / 2

    const barBg = this.add.nineslice(w / 2, barY, 'menu-bg', undefined, barW, barH, 16, 16, 16, 16).setDepth(150)
    this.hotbarBarBg = barBg
    this.hotbarObjects.push(barBg)

    const startX = w / 2 - layoutW / 2 + SLOT / 2
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const slotIndex = i
      const x = startX + i * (SLOT + GAP)
      const slotImg = this.add.image(x, barY, 'menu-slot').setInteractive().setDepth(200)
      const hoverObj = attachSlotHover(this, slotImg, x, barY)
      attachSlotTooltip(slotImg, () => getLocalPlayer().inventory[slotIndex])
      this.hotbarObjects.push(slotImg, hoverObj)

      this.invIcons[slotIndex] = null
      this.invCounts[slotIndex] = null
      this.invSlotPos[slotIndex] = { x, y: barY }

      slotImg.on('pointerdown', (p: Phaser.Input.Pointer) => this.clickInventorySlot(slotIndex, p))

      this.redrawInventorySlot(slotIndex, x, barY)
    }

    const SELECTION_DEPTH = 9999
    const first = this.invSlotPos[getLocalPlayer().selectedInventorySlot]
    this.selectionIndicator = this.add.sprite(first.x, first.y, 'select_frame')
      .setScale(2)
      .setTint(COLORS.white)
      .setDepth(SELECTION_DEPTH)

    this.selectionLabelBg = this.add.rectangle(first.x, first.y - 48, 10, 10, COLORS.black, 0.75)
      .setOrigin(0.5, 0.5)
      .setDepth(10000)
      .setVisible(false)
    this.selectionLabel = this.add.bitmapText(first.x, first.y - 48, 'main', '', FONT.desc)
      .setOrigin(0.5, 0.5)
      .setTint(COLORS.white)
      .setDepth(10001)
      .setVisible(false)
    this.selectionLabel.setMaxWidth(110)
    this.selectionLabel.setCenterAlign()
    this.selectionLabel.setText('X')
    this.selectionLabelLineH = this.selectionLabel.height
    this.selectionLabel.setText('')

    this.hotbarObjects.push(this.selectionIndicator, this.selectionLabelBg, this.selectionLabel)
  }

  private teardownInventoryBar() {
    for (const obj of this.hotbarObjects) obj.destroy()
    this.hotbarObjects = []
    for (const icon of this.invIcons) icon?.destroy()
    for (const count of this.invCounts) count?.destroy()
    this.invIcons = []
    this.invCounts = []
    this.invStamps = []
  }

  private syncBagPanels() {
    const bags = getLocalPlayer().getBags()
    for (let i = 0; i < this.bagPanels.length; i++) {
      const panel = this.bagPanels[i]
      if (panel && !bags.includes(panel.getBag())) {
        panel.destroy()
        this.bagPanels[i] = null
      }
    }
    const w = this.cameras.main.width
    const h = this.cameras.main.height
    for (const bag of bags) {
      const alreadyBound = this.bagPanels.some(p => p?.getBag() === bag)
      if (alreadyBound) continue
      const emptyIdx = this.bagPanels.findIndex(p => p === null)
      if (emptyIdx === -1) continue
      this.bagPanels[emptyIdx] = new BagPanel(this, emptyIdx, w, h, bag)
    }
  }

  private setSelectedSlot(i: number) {
    getLocalPlayer().selectedInventorySlot = i
    const pos = this.invSlotPos[i]
    this.selectionIndicator.setPosition(pos.x, pos.y)
    this.showSelectionLabel(i, pos)
  }

  private showSelectionLabel(slotIndex: number, pos: { x: number; y: number }) {
    const stack = getLocalPlayer().inventory[slotIndex]
    this.selectionLabelTween?.stop()
    this.selectionLabelTween = null

    const p = this.input.activePointer
    if (Math.abs(p.x - pos.x) < 24 && Math.abs(p.y - pos.y) < 24) {
      this.selectionLabel.setVisible(false)
      this.selectionLabelBg.setVisible(false)
      return
    }

    if (!stack) {
      this.selectionLabel.setVisible(false)
      this.selectionLabelBg.setVisible(false)
      return
    }

    const name = ITEMS[stack.type].name
    this.selectionLabel.setText(name)
    const grewBy = this.selectionLabel.height - this.selectionLabelLineH
    const labelY = pos.y - 48 - grewBy / 2
    this.selectionLabel.setPosition(pos.x, labelY)
    this.selectionLabel.setAlpha(1).setVisible(true)
    this.selectionLabelBg.setSize(this.selectionLabel.width + 12, this.selectionLabel.height + 6)
    this.selectionLabelBg.setPosition(pos.x, labelY)
    this.selectionLabelBg.setAlpha(1).setVisible(true)

    this.selectionLabelTween = this.tweens.add({
      targets: [this.selectionLabel, this.selectionLabelBg],
      alpha: 0,
      duration: 600,
      delay: 1000,
      onComplete: () => {
        this.selectionLabel.setVisible(false)
        this.selectionLabelBg.setVisible(false)
      },
    })
  }

  private makeHintLine(text: string): Phaser.GameObjects.Container {
    const shadow = this.add.bitmapText(2, 2, 'everyday', text, 14)
      .setOrigin(0, 0.5)
      .setTint(0x606060)
      .setBlendMode(Phaser.BlendModes.MULTIPLY)
    const main = this.add.bitmapText(0, 0, 'everyday', text, 14)
      .setOrigin(0, 0.5)
      .setTint(0xFFFFFF)
    return this.add.container(0, 0, [shadow, main])
  }

  private buildControlHints() {
    const LEFT_PAD = 16
    const ROW_H = 22
    const baseY = this.scale.height - UI_INVENTORY_BAR_HEIGHT - 16
    const DEPTH = 9000

    const invHint = this.makeHintLine('E - Inventory').setDepth(DEPTH)
    invHint.setPosition(LEFT_PAD, baseY)

    this.reloadHint = this.makeHintLine('R - Reload').setDepth(DEPTH)
    this.reloadHint.setPosition(LEFT_PAD, baseY - ROW_H).setVisible(false)

    this.postModeHint = this.makeHintLine('Shift - Toggle Diagonal').setDepth(DEPTH)
    this.postModeHint.setPosition(LEFT_PAD, baseY - ROW_H * 2).setVisible(false)
    this.postModeHintShadow = this.postModeHint.list[0] as Phaser.GameObjects.BitmapText
    this.postModeHintText = this.postModeHint.list[1] as Phaser.GameObjects.BitmapText

    this.malletCycleHint = this.makeHintLine(`${MALLET_CYCLE_KEY} - Cycle Terrain`).setDepth(DEPTH)
    this.malletCycleHint.setPosition(LEFT_PAD, baseY - ROW_H * 2).setVisible(false)
    this.malletModeHint = this.makeHintLine('').setDepth(DEPTH)
    this.malletModeHint.setPosition(LEFT_PAD, baseY - ROW_H * 3).setVisible(false)
    this.riverWidthHint = this.makeHintLine('').setDepth(DEPTH)
    this.riverWidthHint.setPosition(LEFT_PAD, baseY - ROW_H * 4).setVisible(false)
    this.callHint = this.makeHintLine(`${CALL_KEY} - Call`).setDepth(DEPTH)
    this.callHint.setPosition(LEFT_PAD, baseY - ROW_H).setVisible(false)
    this.hintBaseY = baseY
    this.hintRowH = ROW_H
  }

  private setHintText(hint: Phaser.GameObjects.Container, label: string) {
    for (const t of hint.list as Phaser.GameObjects.BitmapText[]) {
      if (t.text !== label) t.setText(label)
    }
  }

  private syncCallHint() {
    if (!this.callHint) return
    const self = getLocalPlayer()
    const show = !self.interior
      && self.inventory[self.selectedInventorySlot]?.type !== 'mallet'
      && cattleNear(state.honses, self.playerX, self.playerY, CALL_PROMPT_RADIUS).length > 0
    this.callHint.setVisible(show)
    if (!show) return
    const taken = [this.reloadHint, this.postModeHint].filter(h => h?.visible).map(h => h!.y)
    let row = 1
    while (taken.includes(this.hintBaseY - this.hintRowH * row)) row++
    this.callHint.setY(this.hintBaseY - this.hintRowH * row)
  }

  private syncMalletHints() {
    if (!this.malletCycleHint || !this.malletModeHint || !this.riverWidthHint) return
    const self = getLocalPlayer()
    const ow = this.scene.get('Overworld') as Overworld
    const holding = self.inventory[self.selectedInventorySlot]?.type === 'mallet'
    const river = holding && ow.malletMode === Terrain.Water
    this.malletCycleHint.setVisible(holding)
    this.malletModeHint.setVisible(holding)
    this.riverWidthHint.setVisible(river)
    if (holding) this.setHintText(this.malletModeHint, malletModeName(ow.malletMode))
    if (!river) return
    const next = nextRiverWidth(ow.malletRiverWidth)
    this.setHintText(this.riverWidthHint, next > ow.malletRiverWidth
      ? `${MALLET_WIDTH_KEY} - Increase width to ${next}`
      : `${MALLET_WIDTH_KEY} - Reset width to ${next}`)
  }

  private hasGunInInventory(): boolean {
    for (const slot of getLocalPlayer().inventory) {
      if (slot && ITEMS[slot.type]?.gunSpread != null) return true
    }
    return false
  }

  private buildInteractMenu() {
    const DEPTH = 12000
    const MAX_ROWS = 4
    const ROW_W = 120
    const ROW_H = 22

    const PAD = 6
    const BORDER = 2

    this.interactMenuBorder = this.add.rectangle(0, 0, ROW_W + PAD * 2 + BORDER * 2, 10, 0x2D0054, 1)
      .setOrigin(0.5, 1).setDepth(DEPTH).setVisible(false)
    this.interactMenuBg = this.add.rectangle(0, 0, ROW_W + PAD * 2, 10, 0x100010, 0.94)
      .setOrigin(0.5, 1).setDepth(DEPTH + 1).setVisible(false)

    for (let i = 0; i < MAX_ROWS; i++) {
      const rowBg = this.add.rectangle(0, 0, ROW_W, ROW_H, 0x1A001A, 0)
        .setOrigin(0.5, 0).setDepth(DEPTH + 2).setInteractive().setVisible(false)
      rowBg.on('pointerover', () => { if (this.interactMenuVisible) rowBg.setFillStyle(0x3A2040, 0.9) })
      rowBg.on('pointerout', () => rowBg.setFillStyle(0x1A001A, 0))
      rowBg.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation()
        const opt = this.interactMenuOptions[i]
        if (opt) {
          this.closeInteractMenu()
          this.registry.events.emit('interact-menu-dismissed')
          opt.act()
        }
      })
      this.interactMenuRowBgs.push(rowBg)

      const label = this.add.bitmapText(0, 0, 'main', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText).setDepth(DEPTH + 3).setVisible(false)
      this.interactMenuRowLabels.push(label)
    }
  }

  private openInteractMenu(options: { label: string; act: () => void }[], sx: number, sy: number) {
    this.interactMenuOptions = options
    this.interactMenuVisible = true

    const ROW_H = 22
    const ROW_GAP = 2
    const PAD = 6
    const BORDER = 2
    const ROW_W = 120

    const count = options.length
    const contentH = count * ROW_H + (count - 1) * ROW_GAP
    const totalH = contentH + PAD * 2 + BORDER * 2

    const w = this.scale.width
    const h = this.scale.height
    let mx = Math.max(ROW_W / 2 + PAD + BORDER, Math.min(sx, w - ROW_W / 2 - PAD - BORDER))
    let my = Math.max(totalH, Math.min(sy, h))

    this.interactMenuBorder.setPosition(mx, my).setSize(ROW_W + PAD * 2 + BORDER * 2, totalH).setVisible(true)
    this.interactMenuBg.setPosition(mx, my - BORDER).setSize(ROW_W + PAD * 2, contentH + PAD * 2).setVisible(true)

    for (let i = 0; i < this.interactMenuRowBgs.length; i++) {
      const rowBg = this.interactMenuRowBgs[i]
      const label = this.interactMenuRowLabels[i]
      if (i < count) {
        const rowY = my - totalH + BORDER + PAD + i * (ROW_H + ROW_GAP)
        rowBg.setPosition(mx, rowY).setSize(ROW_W, ROW_H).setVisible(true)
        rowBg.setFillStyle(0x1A001A, 0)
        label.setText(options[i].label).setPosition(mx, rowY + ROW_H / 2).setVisible(true)
      } else {
        rowBg.setVisible(false)
        label.setVisible(false)
      }
    }
  }

  private closeInteractMenu() {
    this.interactMenuVisible = false
    this.interactMenuOptions = []
    this.interactMenuBorder.setVisible(false)
    this.interactMenuBg.setVisible(false)
    for (const bg of this.interactMenuRowBgs) bg.setVisible(false)
    for (const label of this.interactMenuRowLabels) label.setVisible(false)
  }

  isInteractMenuOpen(): boolean { return this.interactMenuVisible }

  isDialogueOpen(): boolean { return this.dialogueBox?.isOpen() ?? false }
  dialogueInputConsumed(): boolean { return this.dialogueBox?.inputConsumedByClose() ?? false }

  advanceDialogue() { this.dialogueBox.advance() }

  update(_time: number, delta: number) {
    this.syncInventorySlots()
    this.syncBagPanels()
    for (const panel of this.bagPanels) panel?.sync()
    this.syncCratePanel()
    this.dragController.sync()
    const player = getLocalPlayer()
    for (const pk of player.itemPickups) this.showPickupToast(pk.type, pk.count)
    player.itemPickups.length = 0
    this.syncGold()
    this.syncHearts()
    this.cursorController.refresh()
    this.tickPickupToasts()
    this.tickInspectTooltip()
    this.dialogueBox.update(delta)
    if (this.reloadHint) this.reloadHint.setVisible(this.hasGunInInventory())
    this.syncMalletHints()
    this.syncCallHint()
    this.syncPlayerList()
    if (this.postModeHint && this.postModeHintText && this.postModeHintShadow) {
      const self = getLocalPlayer()
      const sel = self.inventory[self.selectedInventorySlot]
      const isPost = !!sel && isPostSpecies(sel.type)
      this.postModeHint.setVisible(isPost)
      if (isPost) {
        const ow = this.scene.get('Overworld') as any
        const label = ow.postDragDiagonal ? 'Shift - Toggle Box' : 'Shift - Toggle Diagonal'
        this.postModeHintText.setText(label)
        this.postModeHintShadow.setText(label)
      }
    }
  }

  private syncPlayerList() {
    const held = this.tabKey.isDown
    this.playerList.setVisible(held)
    if (!held) return
    const sessionHost = hostPeerId()
    const online = sessionHost !== null
    const hostId = sessionHost ?? LOCAL_PEER_ID
    const rows = [...getPlayers()].map(([id, p]) => ({
      p,
      isHost: id === hostId,
      bars: pingBars(p.pingMs, PING_BAR_COUNT),
    }))
    const key = [sharedState.worldName, online, ...rows.map(r => `${r.p.name}|${r.p.colorIndex}|${r.isHost}|${r.bars}`)].join('\n')
    if (key !== this.playerListKey) {
      this.playerListKey = key
      this.buildPlayerList(rows, online)
    }
    this.playerList.setPosition(this.scale.width / 2, BAR_HEIGHT + PLAYER_LIST_TOP)
  }

  private buildPlayerList(rows: { p: PlayerState; isHost: boolean; bars: number }[], online: boolean) {
    this.playerList.removeAll(true)
    const left = -PLAYER_LIST_W / 2
    const right = PLAYER_LIST_W / 2
    const rowsTop = PLAYER_LIST_PAD + PLAYER_LIST_TITLE_H + PLAYER_LIST_ROW_GAP
    const rowStride = PLAYER_LIST_ROW_H + PLAYER_LIST_ROW_GAP
    const h = rowsTop + rows.length * rowStride - PLAYER_LIST_ROW_GAP + PLAYER_LIST_PAD
    this.playerList.add(this.add.rectangle(left, 0, PLAYER_LIST_W, h, COLORS.uiBarBg).setOrigin(0, 0))
    this.playerList.add(this.add.bitmapText(0, PLAYER_LIST_PAD + PLAYER_LIST_TITLE_H / 2, 'main', sharedState.worldName, FONT.title)
      .setOrigin(0.5)
      .setTint(COLORS.uiText))
    rows.forEach((row, i) => {
      const top = rowsTop + i * rowStride
      const cy = top + PLAYER_LIST_ROW_H / 2
      const rowLeft = left + PLAYER_LIST_PAD
      const rowRight = right - PLAYER_LIST_PAD
      this.playerList.add(this.add.rectangle(rowLeft, top, rowRight - rowLeft, PLAYER_LIST_ROW_H, COLORS.playerListRow).setOrigin(0, 0))
      const avatar = this.add.sprite(rowLeft + PLAYER_LIST_ROW_INSET, cy, playerTexture(row.p))
        .setOrigin(0, 0.5)
        .setScale(PLAYER_LIST_AVATAR_SCALE)
      this.playerList.add(avatar)
      this.playerList.add(this.add.bitmapText(avatar.x + avatar.displayWidth + PLAYER_LIST_ROW_INSET, cy, 'main', row.p.name, FONT.name)
        .setOrigin(0, 0.5)
        .setTint(COLORS.uiText))
      let tagRight = rowRight - PLAYER_LIST_ROW_INSET
      if (online) {
        const ping = this.add.sprite(tagRight, cy, pingTextureKey(row.bars))
          .setOrigin(1, 0.5)
          .setScale(PLAYER_LIST_PING_SCALE)
        this.playerList.add(ping)
        tagRight -= ping.displayWidth + PLAYER_LIST_ROW_INSET
      }
      if (row.isHost) {
        this.playerList.add(this.add.bitmapText(tagRight, cy, 'main', PLAYER_LIST_HOST_TAG, FONT.desc)
          .setOrigin(1, 0.5)
          .setTint(COLORS.uiGold))
      }
    })
  }

  private showPickupToast(type: ItemType, count: number) {
    for (const t of this.pickupToasts) {
      if (t.type === type) {
        t.count += count
        this.applyPickupToastText(t)
        t.expiresAt = state.gameTime + PICKUP_TOAST_DURATION
        t.container.setAlpha(1)
        this.layoutPickupToasts()
        return
      }
    }

    const def = ITEMS[type]
    const container = this.add.container(0, 0).setDepth(PICKUP_TOAST_DEPTH)

    const titleShadow = this.add.bitmapText(2, 2, 'everyday', def.name, 14)
      .setOrigin(1, 0.5)
      .setTint(0x606060)
      .setBlendMode(Phaser.BlendModes.MULTIPLY)
    const titleMain = this.add.bitmapText(0, 0, 'everyday', def.name, 14)
      .setOrigin(1, 0.5)
      .setTint(0xFFFFFF)

    const icon = this.add.sprite(0, 0, def.sprite).setScale(def.scale)

    container.add([icon, titleShadow, titleMain])

    const toast = {
      type, count,
      container, icon, titleShadow, titleMain,
      expiresAt: state.gameTime + PICKUP_TOAST_DURATION,
    }
    this.pickupToasts.push(toast)
    this.applyPickupToastText(toast)
    this.layoutPickupToasts()
  }

  private applyPickupToastText(t: {
    type: ItemType
    count: number
    icon: Phaser.GameObjects.Sprite
    titleShadow: Phaser.GameObjects.BitmapText
    titleMain: Phaser.GameObjects.BitmapText
  }) {
    const label = t.count > 1 ? `${ITEMS[t.type].name} x${t.count}` : ITEMS[t.type].name
    t.titleMain.setText(label)
    t.titleShadow.setText(label)
    const titleW = t.titleMain.width
    t.icon.setX(-titleW - PICKUP_TOAST_ICON_GAP - t.icon.displayWidth / 2)
  }

  private layoutPickupToasts() {
    const anchorX = this.scale.width - PICKUP_TOAST_RIGHT_PAD
    const baseY = this.scale.height - PICKUP_TOAST_BOTTOM_PAD
    const N = this.pickupToasts.length
    for (let i = 0; i < N; i++) {
      this.pickupToasts[i].container.setPosition(anchorX, baseY - (N - 1 - i) * PICKUP_TOAST_ROW_H)
    }
  }

  private tickPickupToasts() {
    if (this.pickupToasts.length === 0) return
    const now = state.gameTime
    let removed = false
    for (let i = this.pickupToasts.length - 1; i >= 0; i--) {
      const t = this.pickupToasts[i]
      const sinceFadeStart = now - t.expiresAt
      if (sinceFadeStart <= 0) {
        t.container.setAlpha(1)
      } else if (sinceFadeStart < PICKUP_TOAST_FADE) {
        t.container.setAlpha(1 - sinceFadeStart / PICKUP_TOAST_FADE)
      } else {
        t.container.destroy()
        this.pickupToasts.splice(i, 1)
        removed = true
      }
    }
    if (removed) this.layoutPickupToasts()
  }

  private tickInspectTooltip() {
    const pointer = this.input.activePointer
    const px = pointer.x
    const py = pointer.y

    let foundType: ItemType | null = null
    let foundRarity: Rarity | null = null
    for (const entry of slotTooltips) {
      if (!entry.frame.visible) continue
      const b = entry.frame.getBounds()
      if (px >= b.left && px <= b.right && py >= b.top && py <= b.bottom) {
        const stack = entry.peek()
        if (stack) {
          foundType = stack.type
          foundRarity = stack.rarity ?? null
        }
        break
      }
    }

    if (!foundType) {
      this.hideInspectTooltip()
      return
    }

    const def = ITEMS[foundType]
    const PAD = 8
    const BORDER = 2

    const CURSOR_OFFSET_X = 14
    const CURSOR_OFFSET_Y = 14
    const HEART_SIZE = 16
    const HEART_GAP = 2
    const NAME_HEART_GAP = 8

    if (foundType !== this.inspectHoveredType || foundRarity !== this.inspectHoveredRarity) {
      this.inspectHoveredType = foundType
      this.inspectHoveredRarity = foundRarity
      this.inspectName.setText(def.name)
      this.inspectAttr.setText(def.attribute ?? '')
      this.inspectDesc.setText(def.desc ?? '')
      this.inspectRegion.setText(def.region ?? '')
      if (foundRarity) {
        this.inspectRarity.setText(RARITY_LABEL[foundRarity]).setTint(RARITY_COLOR[foundRarity])
      } else {
        this.inspectRarity.setText('')
      }
      const lines = statLinesFor(def)
      for (let i = 0; i < this.inspectStats.length; i++) {
        this.inspectStats[i].setText(i < lines.length ? lines[i] : '')
      }
    }

    const constBonus = def.maxHeartsBonus ?? 0
    const tempBonus = def.tempHeartsBonus ?? 0
    const healAmount = constBonus > 0 ? constBonus : tempBonus > 0 ? tempBonus : (def.healFull ? BASE_MAX_HEALTH : (def.healHearts ?? 0))
    const heartKind: 'heal' | 'const' | 'temp' = constBonus > 0 ? 'const' : tempBonus > 0 ? 'temp' : 'heal'
    const heartCount = healAmount > 0 ? Math.ceil(healAmount) : 0
    const heartsW = heartCount > 0
      ? NAME_HEART_GAP + heartCount * HEART_SIZE + (heartCount - 1) * HEART_GAP
      : 0

    const hasDesc = !!def.desc
    const hasRarity = !!foundRarity
    const statCount = statLinesFor(def).length
    const nameW = this.inspectName.width
    const nameH = this.inspectName.height
    const rarityW = hasRarity ? this.inspectRarity.width : 0
    const rarityH = hasRarity ? this.inspectRarity.height : 0
    const descW = hasDesc ? this.inspectDesc.width : 0
    const descH = hasDesc ? this.inspectDesc.height : 0
    const hasRegion = !!def.region
    const regionW = hasRegion ? this.inspectRegion.width : 0
    let statsW = 0
    let statsH = 0
    for (let i = 0; i < statCount; i++) {
      statsW = Math.max(statsW, this.inspectStats[i].width)
      statsH += this.inspectStats[i].height + (i > 0 ? 4 : 0)
    }
    const hasAttr = !!def.attribute
    const ATTR_GAP = 20
    const attrW = hasAttr ? ATTR_GAP + this.inspectAttr.width : 0
    const contentW = Math.max(nameW + attrW + heartsW, rarityW, regionW, descW, statsW)
    const contentH = nameH
      + (hasRarity ? 4 + rarityH : 0)
      + (hasRegion ? 6 + this.inspectRegion.height + 4 : 0)
      + (hasDesc ? 6 + descH : 0)
      + (statCount > 0 ? 6 + statsH : 0)
    const panelW = contentW + PAD * 2
    const panelH = contentH + PAD * 2

    let tx = px + CURSOR_OFFSET_X
    let ty = py + CURSOR_OFFSET_Y
    if (tx + panelW + BORDER * 2 > this.scale.width) tx = px - CURSOR_OFFSET_X - panelW - BORDER * 2
    if (ty + panelH + BORDER * 2 > this.scale.height) ty = py - CURSOR_OFFSET_Y - panelH - BORDER * 2

    this.inspectBorder.setPosition(tx, ty)
      .setSize(panelW + BORDER * 2, panelH + BORDER * 2)
      .setVisible(true)
    this.inspectBg.setPosition(tx + BORDER, ty + BORDER)
      .setSize(panelW, panelH)
      .setVisible(true)
    this.inspectName.setPosition(tx + BORDER + PAD, ty + BORDER + PAD)
      .setVisible(true)
    if (hasAttr) {
      const attrY = ty + BORDER + PAD + (nameH - this.inspectAttr.height) / 2
      const attrX = tx + BORDER + panelW - PAD - this.inspectAttr.width
      this.inspectAttr.setPosition(attrX, attrY).setVisible(true)
    } else {
      this.inspectAttr.setVisible(false)
    }

    for (let i = 0; i < this.inspectHearts.length; i++) {
      const heart = this.inspectHearts[i]
      if (i < heartCount) {
        const fill = Math.max(0, Math.min(1, healAmount - i))
        const hx = tx + BORDER + PAD + nameW + NAME_HEART_GAP + i * (HEART_SIZE + HEART_GAP)
        const hy = ty + BORDER + PAD + nameH / 2 - 2
        heart.setTexture(heartSpriteForFill(fill, heartKind)).setPosition(hx, hy).setVisible(true)
      } else {
        heart.setVisible(false)
      }
    }

    let cursorY = ty + BORDER + PAD + nameH
    if (hasRarity) {
      cursorY += 4
      this.inspectRarity.setPosition(tx + BORDER + PAD, cursorY)
        .setVisible(true)
      cursorY += rarityH
    } else {
      this.inspectRarity.setVisible(false)
    }
    if (hasRegion) {
      cursorY += 6
      this.inspectRegion.setPosition(tx + BORDER + PAD, cursorY)
        .setVisible(true)
      cursorY += this.inspectRegion.height + 4
    } else {
      this.inspectRegion.setVisible(false)
    }
    if (hasDesc) {
      cursorY += hasRegion ? 0 : 6
      this.inspectDesc.setPosition(tx + BORDER + PAD, cursorY)
        .setVisible(true)
      cursorY += descH
    } else {
      this.inspectDesc.setVisible(false)
    }
    for (let i = 0; i < this.inspectStats.length; i++) {
      const line = this.inspectStats[i]
      if (i < statCount) {
        cursorY += i === 0 ? 6 : 4
        line.setPosition(tx + BORDER + PAD, cursorY).setVisible(true)
        cursorY += line.height
      } else {
        line.setVisible(false)
      }
    }
  }

  private hideInspectTooltip() {
    if (this.inspectHoveredType === null) return
    this.inspectHoveredType = null
    this.inspectHoveredRarity = null
    this.inspectBg.setVisible(false)
    this.inspectBorder.setVisible(false)
    this.inspectName.setVisible(false)
    this.inspectAttr.setVisible(false)
    this.inspectDesc.setVisible(false)
    this.inspectRegion.setVisible(false)
    this.inspectRarity.setVisible(false)
    for (const line of this.inspectStats) line.setVisible(false)
    for (const heart of this.inspectHearts) heart.setVisible(false)
  }

  isUpperInventoryOpen(): boolean { return this.upperInvOpen }

  private openUpperInventory() {
    if (this.upperInvOpen) return
    this.upperInvOpen = true
    this.buildUpperInventory(this.scale.width, this.scale.height)
  }

  private closeUpperInventory() {
    if (!this.upperInvOpen) return
    this.upperInvOpen = false
    this.hideInspectTooltip()
    this.teardownUpperInventory()
  }

  private createUpperSlot(
    slotIndex: number,
    x: number,
    y: number,
    objects: Phaser.GameObjects.GameObject[],
  ) {
    const slotImg = this.add.image(x, y, 'menu-slot')
      .setInteractive()
      .setDepth(9002)
    const hoverObj = attachSlotHover(this, slotImg, x, y)
    hoverObj.setDepth(9003)
    attachSlotTooltip(slotImg, () => getLocalPlayer().inventory[slotIndex])
    objects.push(slotImg, hoverObj)

    this.invSlotPos[slotIndex] = { x, y }

    slotImg.on('pointerdown', (p: Phaser.Input.Pointer) => this.clickInventorySlot(slotIndex, p))

    this.redrawInventorySlot(slotIndex, x, y)
  }

  private showDockedInventory() {
    if (this.dockedInvOpen) return
    this.dockedInvOpen = true

    const COLS = 5
    const UPPER_SLOTS = INVENTORY_SIZE - HOTBAR_SIZE
    const ROWS = Math.ceil(UPPER_SLOTS / COLS)
    const SLOT = 48
    const SLOT_GAP = 4
    const PAD_X = 16   // match the hotbar bar padding
    const PAD_Y = 12
    const TITLE_H = 28

    const w = this.cameras.main.width
    const h = this.cameras.main.height

    const gridW = COLS * SLOT + (COLS - 1) * SLOT_GAP
    const gridH = ROWS * SLOT + (ROWS - 1) * SLOT_GAP
    const panelW = gridW + PAD_X * 2
    const panelH = gridH + TITLE_H + PAD_Y * 2

    const panelX = w / 2
    const panelBottom = h - UI_INVENTORY_BAR_HEIGHT + 10
    const panelY = panelBottom - panelH / 2

    const joinedTop = panelY - panelH / 2
    const joinedH = h - joinedTop
    const bg = this.add.nineslice(panelX, joinedTop + joinedH / 2, 'menu-bg', undefined, panelW, joinedH, 16, 16, 16, 16)
      .setInteractive()
      .setDepth(120)
    this.dockedInvObjects.push(bg)
    this.hotbarBarBg?.setVisible(false)

    const titleY = panelY - panelH / 2 + PAD_Y + TITLE_H / 2 - 4
    const title = addPanelTitle(this, panelX, titleY, 'Inventory')
      .setDepth(9002)
    this.dockedInvObjects.push(title)

    const gridLeft = panelX - gridW / 2 + SLOT / 2
    const gridTop = panelY - panelH / 2 + PAD_Y + TITLE_H + SLOT / 2
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const localIdx = r * COLS + c
        if (localIdx >= UPPER_SLOTS) break
        const slotIndex = HOTBAR_SIZE + localIdx
        const x = gridLeft + c * (SLOT + SLOT_GAP)
        const y = gridTop + r * (SLOT + SLOT_GAP)
        this.createUpperSlot(slotIndex, x, y, this.dockedInvObjects)
      }
    }
  }

  private hideDockedInventory() {
    if (!this.dockedInvOpen) return
    this.dockedInvOpen = false
    this.hotbarBarBg?.setVisible(true)
    for (const obj of this.dockedInvObjects) obj.destroy()
    this.dockedInvObjects.length = 0
    this.clearUpperSlotViews()
  }

  private buildUpperInventory(w: number, h: number) {
    const COLS = 5
    const UPPER_SLOTS = INVENTORY_SIZE - HOTBAR_SIZE   // 10
    const ROWS = Math.ceil(UPPER_SLOTS / COLS)         // 2
    const SLOT = 48
    const SLOT_GAP = 4
    const PANEL_PAD = 36
    const TITLE_H = 40

    const blockerH = h - UI_BAR_HEIGHT
    const shade = this.add.rectangle(0, UI_BAR_HEIGHT, w, blockerH, COLORS.black, 0.45)
      .setOrigin(0, 0)
      .setInteractive()
      .setDepth(100)
    shade.on('pointerdown', () => this.closeUpperInventory())
    this.upperInvObjects.push(shade)

    const gridW = COLS * SLOT + (COLS - 1) * SLOT_GAP
    const gridH = ROWS * SLOT + (ROWS - 1) * SLOT_GAP
    const panelW = gridW + PANEL_PAD * 2
    const panelH = PANEL_PAD + TITLE_H + gridH + PANEL_PAD - 12

    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - (h - this.invSlotPos[0].y + SLOT / 2 + 12)
    const panelX = w / 2
    const panelY = playAreaTop + playAreaH / 2

    const bg = this.add.nineslice(panelX, panelY, 'menu-bg', undefined, panelW, panelH, 16, 16, 16, 16)
      .setInteractive()
      .setDepth(9001)
    this.upperInvObjects.push(bg)

    const titleY = panelY - panelH / 2 + PANEL_PAD - 4
    const title = addPanelTitle(this, panelX, titleY, 'Inventory')
      .setDepth(9002)
    this.upperInvObjects.push(title)

    const gridTop = titleY + TITLE_H / 2 + SLOT_GAP
    const gridLeft = panelX - gridW / 2 + SLOT / 2

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const localIdx = r * COLS + c
        if (localIdx >= UPPER_SLOTS) break
        const slotIndex = HOTBAR_SIZE + localIdx
        const x = gridLeft + c * (SLOT + SLOT_GAP)
        const y = gridTop + SLOT / 2 + r * (SLOT + SLOT_GAP)
        this.createUpperSlot(slotIndex, x, y, this.upperInvObjects)
      }
    }
  }

  private teardownUpperInventory() {
    for (const obj of this.upperInvObjects) obj.destroy()
    this.upperInvObjects.length = 0
    this.clearUpperSlotViews()
  }

  private clearUpperSlotViews() {
    for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) {
      this.invIcons[i]?.destroy()
      this.invCounts[i]?.destroy()
      this.invIcons[i] = null
      this.invCounts[i] = null
      this.invStamps[i] = undefined
      delete this.invSlotPos[i]
    }
  }

  private tryEatSlotOnRightClick(slotIndex: number, p: Phaser.Input.Pointer): boolean {
    if (!p.rightButtonDown()) return false
    const stack = getLocalPlayer().inventory[slotIndex]
    if (!stack || !ITEMS[stack.type].edible) return false
    return submitIntent({ kind: 'eat', slot: slotIndex })
  }

  private clickInventorySlot(slotIndex: number, p: Phaser.Input.Pointer) {
    if (!(p.event as MouseEvent).shiftKey && this.tryEatSlotOnRightClick(slotIndex, p)) return
    this.clickSlotRef({ container: { kind: 'inventory' }, index: slotIndex }, p)
  }

  clickSlotRef(ref: SlotRef, p: Phaser.Input.Pointer) {
    if ((p.event as MouseEvent).shiftKey) this.shiftSend(ref)
    else submitIntent({ kind: 'slot-click', ref, right: p.rightButtonDown() })
  }

  private syncInventorySlots() {
    const inv = getLocalPlayer().inventory
    for (let i = 0; i < this.invSlotPos.length; i++) {
      const pos = this.invSlotPos[i]
      if (pos && stackStamp(inv[i]) !== this.invStamps[i]) this.redrawInventorySlot(i, pos.x, pos.y)
    }
  }

  private redrawInventorySlot(i: number, x: number, y: number) {
    const stack = getLocalPlayer().inventory[i]
    this.invStamps[i] = stackStamp(stack)
    this.invIcons[i]?.destroy()
    this.invCounts[i]?.destroy()
    this.invIcons[i] = null
    this.invCounts[i] = null
    if (!stack) return
    const isUpper = i >= HOTBAR_SIZE
    const iconDepth = isUpper ? 9003 : 200
    const countDepth = isUpper ? 9004 : 201
    this.invIcons[i] = this.add.sprite(x, y, ITEMS[stack.type].sprite).setScale(ITEMS[stack.type].scale).setDepth(iconDepth)
    if (stack.count > 1) {
      this.invCounts[i] = makeCountLabel(this, x, y, stack.count, countDepth)
    }
  }

  private openLockedLockbox(crateId: EntityId) {
    if (this.isCrateOpen()) this.closeCrate()
    if (this.menuContainer.visible) this.closeMenu()
    this.showDockedInventory()

    const crate = state.placedCrates.get(crateId)
    if (!crate) return
    const isGold = crate.item === 'gold_lockbox'
    const panelTint = isGold ? 0xB89A50 : 0xB0B0C4

    const w = this.cameras.main.width
    const h = this.cameras.main.height
    const SLOT = 48
    const PANEL_PAD = 36
    const TITLE_H = 40
    const panelW = 200
    const panelH = PANEL_PAD + TITLE_H + SLOT + PANEL_PAD

    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - (h - this.invSlotPos[0].y + SLOT / 2 + 12)
    const panelX = w / 2
    const panelY = playAreaTop + playAreaH / 2

    const blockerH = h - UI_BAR_HEIGHT
    this.crateShade = this.add.rectangle(0, UI_BAR_HEIGHT, w, blockerH, COLORS.black, 0.45)
      .setOrigin(0, 0).setInteractive().setDepth(100)
    this.crateShade.on('pointerdown', () => this.closeCrate())
    this.crateObjects.push(this.crateShade)

    const bg = this.add.nineslice(panelX, panelY, 'menu-bg', undefined, panelW, panelH, 16, 16, 16, 16)
      .setTint(panelTint).setInteractive().setDepth(9001)
    this.crateObjects.push(bg)

    const titleY = panelY - panelH / 2 + PANEL_PAD + 16
    const titleText = isGold ? 'Gold Lockbox' : 'Silver Lockbox'
    const title = addPanelTitle(this, panelX, titleY, titleText)
      .setDepth(9002)
    this.crateObjects.push(title)

    const slotY = titleY + TITLE_H / 2 + SLOT / 2 + 4

    const keyholeIcon = this.add.sprite(panelX, slotY, 'keyhole').setScale(4).setDepth(9003).setAlpha(0.35)
    this.crateObjects.push(keyholeIcon)

    const slotImg = this.add.image(panelX, slotY, 'menu-slot')
      .setTint(panelTint).setInteractive().setDepth(9002)
    const hoverObj = attachSlotHover(this, slotImg, panelX, slotY)
    hoverObj.setDepth(9003)
    this.crateObjects.push(slotImg, hoverObj)

    const lockedLabel = this.add.bitmapText(panelX, slotY + SLOT / 2 + 14, 'main', 'Locked', FONT.desc)
      .setOrigin(0.5, 0.5).setTint(0xCCCCCC).setDepth(9002)
    this.crateObjects.push(lockedLabel)

    this.lockboxId = crateId
    this.keyholePos = { x: panelX, y: slotY }
    slotImg.on('pointerdown', () => {
      submitIntent({ kind: 'unlock-lockbox', crateId, from: null })
    })
  }

  private playUnlock(crateId: EntityId, item: ItemType) {
    const pos = this.keyholePos
    if (!pos) return
    const isGold = item === 'gold_lockbox'
    const insertedSprite = isGold ? 'gold_key_inserted' : 'silver_key_inserted'
    const keyInserted = this.add.sprite(pos.x - 8, pos.y, insertedSprite)
      .setScale(2)
      .setDepth(9004)
    this.crateObjects.push(keyInserted)

    const sparkColor = isGold ? 0xFFD700 : 0xD0D0E0
    const sparkHi = isGold ? 0xFFF4AA : 0xFFFFFF
    const spawnBurst = (count: number, speedMul: number) => {
      for (let i = 0; i < count; i++) {
        const angle = localRoll() * Math.PI * 2
        const speed = (20 + localRoll() * 30) * speedMul
        const p = this.add.rectangle(pos.x, pos.y, 3, 3, localRoll() > 0.5 ? sparkColor : sparkHi)
          .setDepth(9010)
          .setBlendMode(Phaser.BlendModes.ADD)
        this.unlockParticles.push(p)
        this.tweens.add({
          targets: p,
          x: pos.x + Math.cos(angle) * speed,
          y: pos.y + Math.sin(angle) * speed,
          alpha: 0,
          duration: 500 + localRoll() * 300,
          ease: 'Quad.easeOut',
          onComplete: () => {
            const idx = this.unlockParticles.indexOf(p)
            if (idx !== -1) this.unlockParticles.splice(idx, 1)
            p.destroy()
          },
        })
      }
    }
    spawnBurst(6, 0.6)
    this.unlockEvents.push(this.time.delayedCall(600, () => spawnBurst(10, 0.8)))
    this.unlockEvents.push(this.time.delayedCall(1300, () => spawnBurst(16, 1.0)))
    this.unlockEvents.push(this.time.delayedCall(2000, () => {
      this.closeCrate()
      this.openCrate({ kind: 'crate', id: crateId }, ITEMS[item].name, item)
    }))
  }

  private openCrate(ref: ContainerRef, titleText: string, itemType: string) {
    const contents = containerContents(getLocalPlayer(), ref)
    if (!contents) return
    if (this.isCrateOpen()) this.closeCrate()
    if (this.menuContainer.visible) this.closeMenu()

    this.openContainer = ref
    this.showDockedInventory()

    const COLS = 6
    const SLOT_COUNT = contents.length
    const ROWS = Math.max(1, Math.ceil(SLOT_COUNT / COLS))
    const SLOT = 48
    const SLOT_GAP = 4
    const PANEL_PAD = 36
    const TITLE_H = 40

    const w = this.cameras.main.width
    const h = this.cameras.main.height

    const blockerH = h - UI_BAR_HEIGHT
    this.crateShade = this.add.rectangle(0, UI_BAR_HEIGHT, w, blockerH, COLORS.black, 0.45)
      .setOrigin(0, 0)
      .setInteractive()
      .setDepth(100)
    this.crateShade.on('pointerdown', () => this.closeCrate())
    this.crateObjects.push(this.crateShade)

    const gridW = COLS * SLOT + (COLS - 1) * SLOT_GAP
    const gridH = ROWS * SLOT + (ROWS - 1) * SLOT_GAP
    const panelW = gridW + PANEL_PAD * 2
    const panelH = PANEL_PAD + TITLE_H + gridH + PANEL_PAD

    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - (h - this.invSlotPos[0].y + SLOT / 2 + 12)
    const panelX = w / 2
    const DOCKED_CLEARANCE = 70
    const panelY = playAreaTop + playAreaH / 2 - DOCKED_CLEARANCE

    const panelTint = itemType === 'silver_lockbox' ? 0xB0B0C4
      : itemType === 'gold_lockbox' ? 0xB89A50
      : COLORS.interiorPanel
    const slotTint = itemType === 'silver_lockbox' ? 0x8A8A9E
      : itemType === 'gold_lockbox' ? 0x8C7438
      : COLORS.slotBg

    const bg = this.add.nineslice(panelX, panelY, 'menu-bg', undefined, panelW, panelH, 16, 16, 16, 16)
      .setTint(panelTint)
      .setDepth(9001)
    this.crateObjects.push(bg)

    const titleY = panelY - panelH / 2 + PANEL_PAD + 16
    const title = addPanelTitle(this, panelX, titleY, titleText)
      .setDepth(9002)
    this.crateObjects.push(title)

    const gridTop = titleY + TITLE_H / 2 + SLOT_GAP
    const gridLeft = panelX - gridW / 2 + SLOT / 2

    this.crateIcons = Array.from({ length: SLOT_COUNT }, () => null)
    this.crateCounts = Array.from({ length: SLOT_COUNT }, () => null)

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c
        if (i >= SLOT_COUNT) break   // last row may be partial for non-multiples of COLS
        const x = gridLeft + c * (SLOT + SLOT_GAP)
        const y = gridTop + SLOT / 2 + r * (SLOT + SLOT_GAP)

        const slotImg = this.add.image(x, y, 'menu-slot')
          .setTint(slotTint)
          .setInteractive()
          .setDepth(9002)
        const hoverObj = attachSlotHover(this, slotImg, x, y)
        hoverObj.setDepth(9003)
        attachSlotTooltip(slotImg, () => contents[i])
        this.crateObjects.push(slotImg, hoverObj)
        this.crateSlotPos[i] = { x, y }
        slotImg.on('pointerdown', (p: Phaser.Input.Pointer) => this.clickSlotRef({ container: ref, index: i }, p))
        this.redrawCrateSlot(i, contents)
      }
    }
  }

  closeCrate() {
    this.hideDockedInventory()
    for (const ev of this.unlockEvents) ev.remove(false)
    this.unlockEvents = []
    for (const p of this.unlockParticles) { this.tweens.killTweensOf(p); p.destroy() }
    this.unlockParticles = []
    for (const icon of this.crateIcons) icon?.destroy()
    for (const count of this.crateCounts) count?.destroy()
    this.crateIcons = []
    this.crateCounts = []
    for (const obj of this.crateObjects) obj.destroy()
    this.crateObjects = []
    this.crateShade = null
    this.openContainer = null
    this.lockboxId = null
    this.keyholePos = null
    this.crateSlotPos = []
    this.crateStamps = []
  }

  private redrawCrateSlot(i: number, contents: (ItemStack | null)[]) {
    this.crateIcons[i]?.destroy()
    this.crateCounts[i]?.destroy()
    this.crateIcons[i] = null
    this.crateCounts[i] = null
    const stack = contents[i]
    this.crateStamps[i] = stackStamp(stack)
    if (!stack) return
    const { x, y } = this.crateSlotPos[i]
    this.crateIcons[i] = outlineIcon(this.add.sprite(x, y, ITEMS[stack.type].sprite)
      .setScale(ITEMS[stack.type].scale)
      .setDepth(9003))
    if (stack.count > 1) {
      this.crateCounts[i] = makeCountLabel(this, x, y, stack.count, 9004)
    }
  }

  private syncCratePanel() {
    const player = getLocalPlayer()
    if (this.lockboxId !== null) {
      const crate = crateInReach(player, this.lockboxId)
      if (!crate) this.closeCrate()
      else if (crate.unlocked && this.unlockEvents.length === 0) this.playUnlock(crate.id, crate.item)
      return
    }
    if (!this.openContainer) return
    const contents = containerContents(player, this.openContainer)
    if (!contents) {
      this.closeCrate()
      return
    }
    for (let i = 0; i < this.crateSlotPos.length; i++) {
      if (stackStamp(contents[i]) !== this.crateStamps[i]) this.redrawCrateSlot(i, contents)
    }
  }

  private shiftSend(ref: SlotRef) {
    const from = ref.container.kind
    const player = getLocalPlayer()
    if (from === 'craft-output') {
      submitIntent({ kind: 'craft-all', plotId: ref.container.plotId })
    } else if (from !== 'inventory' && from !== 'bag') {
      submitIntent({ kind: 'slot-shift', ref, to: { kind: 'carried' } })
    } else if (this.lockboxId !== null) {
      submitIntent({ kind: 'unlock-lockbox', crateId: this.lockboxId, from: ref })
    } else if (this.openContainer) {
      submitIntent({ kind: 'slot-shift', ref, to: this.openContainer })
    } else if (player.openBuilding) {
      submitIntent({ kind: 'slot-shift', ref, to: { kind: 'building' } })
    } else if (this.upperInvOpen) {
      const toUpper = from === 'bag' || ref.index < HOTBAR_SIZE
      const to: ContainerRef = toUpper
        ? { kind: 'inventory', start: HOTBAR_SIZE, end: INVENTORY_SIZE }
        : { kind: 'inventory', start: 0, end: HOTBAR_SIZE }
      submitIntent({ kind: 'slot-shift', ref, to })
    }
  }
}

class BagPanel {
  private ui: UI
  private bag: ItemStack
  private objects: Phaser.GameObjects.GameObject[] = []
  private icons: (Phaser.GameObjects.Sprite | null)[] = []
  private counts: (Phaser.GameObjects.GameObject | null)[] = []
  private slotPos: { x: number; y: number }[] = []
  private stamps: string[] = []
  private topY = 0
  private bounds = { x: 0, y: 0, w: 0, h: 0 }
  containsPoint(px: number, py: number): boolean {
    const b = this.bounds
    return px >= b.x - b.w / 2 && px <= b.x + b.w / 2 && py >= b.y - b.h / 2 && py <= b.y + b.h / 2
  }

  constructor(ui: UI, panelIndex: number, w: number, h: number, bag: ItemStack) {
    this.ui = ui
    this.bag = bag

    const def = ITEMS[bag.type]
    const COLS = def.bagCols!
    const ROWS = def.bagRows!

    const SLOT = 48
    const GAP = 4
    const PAD_X = 12
    const PAD_Y = 10
    const panelW = COLS * SLOT + (COLS - 1) * GAP + PAD_X * 2
    const panelH = ROWS * SLOT + (ROWS - 1) * GAP + PAD_Y * 2

    const invLayoutW = HOTBAR_SIZE * SLOT + (HOTBAR_SIZE - 1) * GAP + 16 * 2
    const invLeft = w / 2 - invLayoutW / 2
    const invRight = w / 2 + invLayoutW / 2

    const panelCenterX = panelIndex === 0
      ? invLeft - 8 - panelW / 2
      : invRight + 8 + panelW / 2

    const barH = SLOT + 12 * 2
    const barY = h - barH / 2
    const panelCenterY = barY + barH / 2 - panelH / 2
    this.topY = panelCenterY - panelH / 2

    const scene = ui as unknown as Phaser.Scene
    const bg = scene.add.nineslice(panelCenterX, panelCenterY, 'menu-bg', undefined, panelW, panelH, 16, 16, 16, 16).setDepth(150)
    this.bounds = { x: panelCenterX, y: panelCenterY, w: panelW, h: panelH }
    bg.setInteractive()
    bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation()
    })
    this.objects.push(bg)

    const startX = panelCenterX - (COLS - 1) * (SLOT + GAP) / 2
    const startY = panelCenterY - (ROWS - 1) * (SLOT + GAP) / 2

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const i = row * COLS + col
        const x = startX + col * (SLOT + GAP)
        const y = startY + row * (SLOT + GAP)
        this.slotPos[i] = { x, y }
        this.icons[i] = null
        this.counts[i] = null

        const slotImg = scene.add.image(x, y, 'menu-slot').setInteractive().setDepth(200)
        const hoverObj = attachSlotHover(scene, slotImg, x, y)
        attachSlotTooltip(slotImg, () => this.peekSlot(i))
        this.objects.push(slotImg, hoverObj)

        slotImg.on('pointerdown', (p: Phaser.Input.Pointer) => {
          const bagSlot = getLocalPlayer().inventory.indexOf(this.bag)
          if (bagSlot >= 0) ui.clickSlotRef({ container: { kind: 'bag', bagSlot }, index: i }, p)
        })
      }
    }

    this.sync()
  }

  private peekSlot(i: number): ItemStack | null {
    if (!this.bag.contents) return null
    return this.bag.contents[i]
  }

  getBag(): ItemStack {
    return this.bag
  }

  getTopY(): number {
    return this.topY
  }

  sync() {
    for (let i = 0; i < this.slotPos.length; i++) {
      if (stackStamp(this.peekSlot(i)) !== this.stamps[i]) this.redrawSlot(i)
    }
  }

  private redrawSlot(i: number) {
    const stack = this.peekSlot(i)
    this.stamps[i] = stackStamp(stack)
    const pos = this.slotPos[i]
    this.icons[i]?.destroy()
    this.counts[i]?.destroy()
    this.icons[i] = null
    this.counts[i] = null
    if (!stack) return
    const scene = this.ui as unknown as Phaser.Scene
    this.icons[i] = scene.add.sprite(pos.x, pos.y, ITEMS[stack.type].sprite).setScale(ITEMS[stack.type].scale).setDepth(200)
    if (stack.count > 1) {
      this.counts[i] = makeCountLabel(scene, pos.x, pos.y, stack.count, 201)
    }
  }

  destroy() {
    for (const obj of this.objects) obj.destroy()
    for (const icon of this.icons) icon?.destroy()
    for (const count of this.counts) count?.destroy()
    this.objects = []
    this.icons = []
    this.counts = []
  }
}

export const UI_BAR_HEIGHT = BAR_HEIGHT
export const UI_INVENTORY_BAR_HEIGHT = 48 + 12 * 2
