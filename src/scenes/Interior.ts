import Phaser from 'phaser'
import { addPanelTitle } from '../panelTitle'
import { COLORS, FONT } from '../colors'
import { BUILDINGS, state, getUpgradeCost, getEffectiveTickMs, getStorageCap, getStorageSlotCount, STORAGE_COLS, WORLD_WELL_CAP, FIELD_COLS, FIELD_ROWS, DEPOT_SLOT_COUNT, type BuiltType, type PlotState } from '../game/state'
import { type EntityId } from '../game/sharedState'
import { runDialogue } from '../game/dialogue/runner'
import { ITEMS, type ItemStack } from '../items/types'
import { type WorldStructureType } from '../world/structures'
import { UI_BAR_HEIGHT, UI_INVENTORY_BAR_HEIGHT } from './UI'
import type { UI } from './UI'
import type { SlotVisual } from './InteriorTypes'
import { registerGrabbable } from '../ui/hover'
import { outlineIcon } from '../ui/iconOutline'
import { bindSlot, makeSlotImage, makeCountLabel } from '../ui/slotFactory'
import { interiorKey } from '../game/interiors'
import { buildProducerInterior } from './ProducerInterior'
import { buildSmelterInterior } from './SmelterInterior'
import { buildWorkshopInterior } from './WorkshopInterior'
import { buildGeneralStoreInterior } from './GeneralStoreInterior'
import { buildBuyMenu } from '../ui/buildBuyMenu'
import { isShopId } from '../items/shops'
import { WALKABLE_TYPES } from './RoomScene'
import { releasePresence, requestPresence } from '../game/rooms'
import { getLocalPlayer, type OpenBuilding } from '../game/playerState'
import { submitIntent } from '../game/intents'

export type InteriorData =
  | { source: 'plot'; buildingType: BuiltType; plotId: EntityId }
  | { source: 'worldWell'; wellIndex: number }
  | { source: 'world'; buildingType: WorldStructureType; structureIndex: number; flipX?: boolean }

const PANEL_W = 440
const PANEL_PAD = 24
const SLOT = 48
const SLOT_GAP = 4

export class Interior extends Phaser.Scene {
  private interiorData!: InteriorData
  private enterAt = 0
  private panelBuilt = false

  getInteriorData(): InteriorData {
    return this.interiorData
  }

  private rebuildPanel: (() => void) | null = null
  private panelObjects: Phaser.GameObjects.GameObject[] = []
  private slotVisuals: SlotVisual[] = []
  private moduleUpdates: (() => void)[] = []
  private moduleCleanups: (() => void)[] = []

  constructor() { super('Interior') }

  init(data: InteriorData) {
    this.interiorData = data
    this.slotVisuals = []
    this.moduleUpdates = []
    this.moduleCleanups = []
    this.panelBuilt = false
  }

  preload() {
    if (!this.cache.bitmapFont.exists('main')) {
      this.load.bitmapFont('main', 'minecraftbm.png', 'minecraftbm.xml')
    }
    if (!this.cache.bitmapFont.exists('mainSmall')) {
      this.load.bitmapFont('mainSmall', 'minecraftbmsmall.png', 'minecraftbmsmall.xml')
    }
    if (!this.textures.exists('menu-bg')) this.load.image('menu-bg', 'menu.png')
    if (!this.textures.exists('menu-slot')) this.load.image('menu-slot', 'slot.png')
    if (!this.textures.exists('menu-longslot')) this.load.image('menu-longslot', 'longslot.png')
  }

  private requirePlot(id: EntityId): PlotState {
    const plot = state.plots.get(id)
    if (!plot) throw new Error(`Interior opened for missing plot ${id}`)
    return plot
  }

  create() {
    const w = this.cameras.main.width
    const h = this.cameras.main.height
    const building = openBuildingFor(this.interiorData)
    if (building) submitIntent({ kind: 'enter-building', building })

    if (this.interiorData.source === 'plot') {
      if (this.interiorData.buildingType === 'field') {
const fieldPlotId = this.interiorData.plotId
const fieldPlot = this.requirePlot(fieldPlotId)
        const fieldCells = fieldPlot.fieldCells ?? []

        const playArea = h - UI_BAR_HEIGHT - UI_INVENTORY_BAR_HEIGHT
        this.add.rectangle(w / 2, UI_BAR_HEIGHT + playArea / 2, w, playArea, COLORS.worldBg)

        const baseTex = this.textures.get('field_bg')
        const srcW = baseTex.getSourceImage().width
        const srcH = baseTex.getSourceImage().height
        const scale = Math.min(w / srcW, playArea / srcH) * 0.85
        const cx = w / 2
        const cy = UI_BAR_HEIGHT + playArea / 2

        this.add.image(cx, cy, 'field_bg_patched').setScale(scale)
        const sproutImg = this.add.image(cx, cy, 'field_sprouts').setScale(scale)
        const growingImg = this.add.image(cx, cy, 'field_growing').setScale(scale)
        const matureImg = this.add.image(cx, cy, 'field_mature').setScale(scale)
        const topImg = this.add.image(cx, cy, 'field_bg').setScale(scale)

        const cellNativeStartX = 600 - 80 / scale
        const cellNativeStartY = 415 + 10 / scale
        const cellNativeStep   = 95
        const fieldLeftScreen = cx - (srcW * scale) / 2
        const fieldTopScreen  = cy - (srcH * scale) / 2
        const cellW = 90 * scale
        const cellH = 100 * scale
        const cellPositions: { x: number; y: number; w: number; h: number }[] = []
        for (let r = 0; r < FIELD_ROWS; r++) {
          for (let c = 0; c < FIELD_COLS; c++) {
            const cellScreenX = fieldLeftScreen + (cellNativeStartX + c * cellNativeStep) * scale
            const cellScreenY = fieldTopScreen  + (cellNativeStartY + r * cellNativeStep) * scale
            cellPositions.push({
              x: cellScreenX - cellW / 2,
              y: cellScreenY - cellH / 2,
              w: cellW, h: cellH,
            })
          }
        }

        const maskG = this.add.graphics()
        maskG.setVisible(false)
        const sproutMaskG = this.add.graphics()
        sproutMaskG.setVisible(false)
        const growingMaskG = this.add.graphics()
        growingMaskG.setVisible(false)
        const matureMaskG = this.add.graphics()
        matureMaskG.setVisible(false)
        let maskStamp = ''
        const syncMask = () => {
          const stamp = fieldCells.map(c => c.state).join()
          if (stamp === maskStamp) return
          maskStamp = stamp
          rebuildMask()
        }
        const rebuildMask = () => {
          maskG.clear()
          maskG.fillStyle(0xffffff, 1)
          sproutMaskG.clear()
          sproutMaskG.fillStyle(0xffffff, 1)
          growingMaskG.clear()
          growingMaskG.fillStyle(0xffffff, 1)
          matureMaskG.clear()
          matureMaskG.fillStyle(0xffffff, 1)
          for (let i = 0; i < cellPositions.length; i++) {
            if (fieldCells[i].state === 'empty') continue
            const p = cellPositions[i]
            maskG.fillRect(p.x, p.y, p.w, p.h)
            if (fieldCells[i].state === 'sprouting') {
              sproutMaskG.fillRect(p.x, p.y, p.w, p.h)
            }
            if (fieldCells[i].state === 'growing') {
              growingMaskG.fillRect(p.x, p.y, p.w, p.h)
            }
            if (fieldCells[i].state === 'mature') {
              matureMaskG.fillRect(p.x, p.y - 15, p.w, p.h)
            }
          }
        }
        topImg.enableFilters()
        topImg.filters!.external.addMask(maskG, true)
        sproutImg.enableFilters()
        sproutImg.filters!.external.addMask(sproutMaskG, false)
        growingImg.enableFilters()
        growingImg.filters!.external.addMask(growingMaskG, false)
        matureImg.enableFilters()
        matureImg.filters!.external.addMask(matureMaskG, false)

        const cellHits: Phaser.GameObjects.Rectangle[] = []
        for (let i = 0; i < cellPositions.length; i++) {
          const p = cellPositions[i]
          const hit = this.add.rectangle(p.x + p.w / 2, p.y + p.h / 2, p.w, p.h, 0xFF00FF, 0)
            .setInteractive()
          cellHits.push(hit)
          hit.on('pointerdown', () => {
            submitIntent({ kind: 'field-cell', plotId: fieldPlotId, index: i })
          })
        }
        syncMask()
        this.moduleUpdates.push(syncMask)
      }
    }

    const isWalkable = this.interiorData.source === 'world' && WALKABLE_TYPES.has(this.interiorData.buildingType)
    if (!isWalkable) {
      if (this.interiorData.source !== 'plot' && this.interiorData.source !== 'worldWell') {
        const back = this.add.rectangle(50, UI_BAR_HEIGHT + 30, 80, 32, COLORS.uiBarBg)
          .setInteractive()
        registerGrabbable(back)
        this.add.bitmapText(50, UI_BAR_HEIGHT + 30, 'main', 'Back', FONT.desc)
          .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
        back.on('pointerdown', () => this.exit())
      }
      this.input.keyboard!.on('keydown-ESC', () => this.exit())
      this.input.keyboard!.on('keydown-E', () => this.exit())
    }

    if (this.interiorData.source === 'plot') {
      if (this.interiorData.buildingType !== 'field') {
        this.enterAt = state.gameTime
      }
    } else if (this.interiorData.source === 'worldWell') {
      this.enterAt = state.gameTime
    } else if (this.interiorData.buildingType === 'general_store') {
      const storeIndex = this.interiorData.structureIndex
      const handle = buildGeneralStoreInterior(this, storeIndex, getLocalPlayer().getGeneralStoreSlots(storeIndex))
      this.slotVisuals.push(...handle.slotVisuals)
      this.moduleUpdates.push(handle.update)
    } else if (isShopId(this.interiorData.buildingType)) {
      const handle = buildBuyMenu(this, this.interiorData.buildingType)
      this.moduleCleanups.push(handle.onCleanup)
    }

    if (this.interiorData.source === 'world' && isWalkable) {
      const structureIndex = this.interiorData.structureIndex
      const key = interiorKey(this.interiorData.buildingType, structureIndex)
      requestPresence(this.game, key, {
        npcInteractions: {
          trooper: () => this.trooperDialogue(),
          sheriff: () => this.sheriffDialogue(structureIndex),
        },
        onExit: () => this.exit(),
      })
      this.moduleCleanups.push(() => releasePresence(this.game, key))
    }

    this.events.on('shutdown', () => this.cleanup())

    const gated =
      (this.interiorData.source === 'plot' && this.interiorData.buildingType !== 'field') ||
      this.interiorData.source === 'worldWell'
    const isField = this.interiorData.source === 'plot' && this.interiorData.buildingType === 'field'
    const noInventory = this.interiorData.source === 'world' && this.interiorData.buildingType === 'charter_office'
    if (!gated && !isWalkable && !isField && !noInventory) {
      this.registry.events.emit('interior-panel-ready')
    }
  }

  private buildPlotPanel(w: number, h: number, activeTabIndex: number = 0) {
    const beforeCount = this.children.list.length
if (this.interiorData.source !== 'plot') return
const { buildingType, plotId } = this.interiorData
    const plot = this.requirePlot(plotId)
    const def = BUILDINGS[buildingType]

    const TAB_BAR_H = 36
    const TITLE_H = 54
    let CONTENT_H = 160
    if (buildingType === 'storage') {
      const slotCount = getStorageSlotCount(plot.level)
      const rows = Math.ceil(slotCount / STORAGE_COLS)
      CONTENT_H = rows * SLOT + (rows - 1) * SLOT_GAP + 24
    } else if (buildingType === 'depot') {
      const rows = Math.ceil(DEPOT_SLOT_COUNT / STORAGE_COLS)
      CONTENT_H = rows * SLOT + (rows - 1) * SLOT_GAP + 24
    } else if (buildingType === 'smelter' || buildingType === 'blast_furnace') {
      CONTENT_H = 220
    }
    const panelH = PANEL_PAD + TITLE_H + TAB_BAR_H + CONTENT_H + PANEL_PAD

    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - UI_INVENTORY_BAR_HEIGHT
    const panelX = w / 2
    const panelY = playAreaTop + playAreaH / 2 - 70

    this.add.nineslice(panelX, panelY, 'menu-bg', undefined, PANEL_W, panelH, 16, 16, 16, 16)
      .setTint(COLORS.interiorPanel)
      .setInteractive()

    const titleY = panelY - panelH / 2 + PANEL_PAD + 14
    addPanelTitle(this, panelX, titleY, def.name, COLORS.worldBg)
    this.add.bitmapText(panelX, titleY + 22, 'mainSmall', buildingType === 'depot' ? '' : `Level ${plot.level}`, FONT.desc)
      .setOrigin(0.5, 0.5).setTint(COLORS.uiText)

    const tabNames = buildingType === 'workshop'
      ? ['Production', 'Upgrades', 'Info']
      : buildingType === 'storage'
      ? ['Storage', 'Upgrades', 'Info']
      : buildingType === 'depot'
      ? ['Depot', 'Info']
      : ['Production', 'Upgrades', 'Info']
    const tabY = panelY - panelH / 2 + PANEL_PAD + TITLE_H + TAB_BAR_H / 2
    const tabW = (PANEL_W - PANEL_PAD * 2) / tabNames.length
    const tabLabels: Phaser.GameObjects.BitmapText[] = []
    const tabUnderlines: Phaser.GameObjects.Rectangle[] = []
    const tabHitZones: Phaser.GameObjects.Rectangle[] = []
    const tabContainers: Phaser.GameObjects.Container[] = []

    const contentY = tabY + TAB_BAR_H / 2 + CONTENT_H / 2

    const tabStartX = panelX - PANEL_W / 2 + PANEL_PAD + tabW / 2
    for (let i = 0; i < tabNames.length; i++) {
      const tx = tabStartX + i * tabW
      const hitZone = this.add.rectangle(tx, tabY, tabW, TAB_BAR_H, 0x000000, 0)
        .setInteractive()
      registerGrabbable(hitZone)
      tabHitZones.push(hitZone)
      const label = this.add.bitmapText(tx, tabY, 'mainSmall', tabNames[i], FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
      tabLabels.push(label)
      const underline = this.add.rectangle(tx, tabY + 12, tabW - 8, 2, COLORS.uiGold)
        .setVisible(false)
      tabUnderlines.push(underline)
    }

    const productionContainer = this.add.container(0, 0)
    tabContainers.push(productionContainer)
    if (buildingType === 'workshop') {
      const handle = buildWorkshopInterior(this, plot, panelX, contentY, productionContainer)
      this.slotVisuals.push(...handle.slotVisuals)
      this.moduleUpdates.push(handle.update)
    } else if (buildingType === 'mill' || buildingType === 'well') {
      const handle = buildProducerInterior(this, buildingType, plot, panelX, contentY, productionContainer)
      this.slotVisuals.push(...handle.slotVisuals)
      this.moduleUpdates.push(handle.update)
    } else if (buildingType === 'storage' || buildingType === 'depot') {
      const getSlotCount = () => buildingType === 'depot'
        ? DEPOT_SLOT_COUNT
        : getStorageSlotCount(plot.level)
      const getSlotArray = (): (ItemStack | null)[] => buildingType === 'depot'
        ? plot.depotContents!
        : plot.storageContents!

      const buildSlotGrid = () => {
        const slotCount = getSlotCount()
        const cols = STORAGE_COLS
        const rows = Math.ceil(slotCount / cols)
        const gridW = cols * SLOT + (cols - 1) * SLOT_GAP
        const gridH = rows * SLOT + (rows - 1) * SLOT_GAP
        const gridStartX = panelX - gridW / 2 + SLOT / 2
        const gridStartY = contentY - gridH / 2 + SLOT / 2

        for (let i = 0; i < slotCount; i++) {
          const col = i % cols
          const row = Math.floor(i / cols)
          const slotX = gridStartX + col * (SLOT + SLOT_GAP)
          const slotY = gridStartY + row * (SLOT + SLOT_GAP)
          const getStack = () => getSlotArray()[i] ?? null
          const slotImg = makeSlotImage(this, { x: slotX, y: slotY, peek: getStack, tooltipOffsetY: -44 })
          const sv: SlotVisual = { x: slotX, y: slotY, getStack, icon: null, count: null, lastType: null, lastCount: 0, container: productionContainer }
          this.slotVisuals.push(sv)
          productionContainer.add(slotImg)
          bindSlot(this, slotImg, { container: { kind: 'plot-storage', plotId: plot.id }, index: i })
        }
      }

      buildSlotGrid()
    } else if (BUILDINGS[buildingType].smelting) {
      const handle = buildSmelterInterior(this, plot, BUILDINGS[buildingType].smelting!, panelX, contentY, productionContainer)
      this.slotVisuals.push(...handle.slotVisuals)
      this.moduleUpdates.push(handle.update)
    }

    if (buildingType !== 'depot') {
    {
      const upgradesContainer = this.add.container(0, 0).setVisible(false)
      tabContainers.push(upgradesContainer)
      const contentTop = contentY - CONTENT_H / 2
      const lineH = 26
      const startY = contentTop + 20

      const levelText = this.add.bitmapText(panelX, startY, 'mainSmall', '', FONT.name)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiGold)
      const levelNextText = this.add.bitmapText(panelX, startY, 'mainSmall', '', FONT.name)
        .setOrigin(0.5, 0.5).setTint(COLORS.upgradeGreen)

      const speedStatText = this.add.bitmapText(panelX, startY + lineH + 5, 'mainSmall', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
      const speedNextText = this.add.bitmapText(panelX, startY + lineH + 5, 'mainSmall', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.upgradeGreen)

      const storageStatText = this.add.bitmapText(panelX, startY + lineH * 2 + 5, 'mainSmall', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
      const storageNextText = this.add.bitmapText(panelX, startY + lineH * 2 + 5, 'mainSmall', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.upgradeGreen)

      const btnY = startY + lineH * 3 + 32
      const btn = this.add.rectangle(panelX, btnY, 200, 36, COLORS.uiBarBg).setInteractive().setDepth(0)
      registerGrabbable(btn)
      const btnLabel = this.add.bitmapText(panelX, btnY - 3, 'everyday', 'UPGRADE', 14)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiGold).setDepth(1)
      const costText = this.add.bitmapText(panelX, btnY - 3, 'everyday', '', 14)
        .setOrigin(0, 0.5).setTint(COLORS.uiGold).setDepth(1)
      const coinSprite = this.add.sprite(panelX, btnY - 3, 'gold_coin').setScale(2).setDepth(1)

      const levelArrow = this.add.sprite(panelX, startY, 'arrow_small').setScale(2).setTint(COLORS.upgradeGreen)
      const speedArrow = this.add.sprite(panelX, startY + lineH + 5, 'arrow_small').setScale(2).setTint(COLORS.upgradeGreen)
      const storageArrow = this.add.sprite(panelX, startY + lineH * 2 + 5, 'arrow_small').setScale(2).setTint(COLORS.upgradeGreen)

      const bonusText = this.add.bitmapText(panelX, startY + lineH * 3 + 5, 'mainSmall', '', FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText).setVisible(false)

      upgradesContainer.add([
        levelText, levelArrow, levelNextText, speedStatText, speedArrow, speedNextText,
        storageStatText, storageArrow, storageNextText, bonusText, btn, btnLabel, costText, coinSprite,
      ])

      if (buildingType === 'blast_furnace' || buildingType === 'storage') {
        speedStatText.setVisible(false)
        speedArrow.setVisible(false)
        speedNextText.setVisible(false)
        const shiftY = -(lineH + 5)
        storageStatText.y += shiftY
        storageArrow.y += shiftY
        storageNextText.y += shiftY
        bonusText.y += shiftY
        if (buildingType === 'storage') {
          btn.y += shiftY
          btnLabel.y += shiftY
          costText.y += shiftY
          coinSprite.y += shiftY
        }
      }

      const refreshUpgradeText = () => {
        const lvl = plot.level
        const next = lvl + 1

        if (buildingType === 'workshop' && lvl >= 2) {
          levelText.setText(`Level ${lvl}`).setOrigin(0.5, 0.5).setX(panelX)
          levelNextText.setText('')
          levelArrow.setVisible(false)
          speedStatText.setText('All upgrades owned').setOrigin(0.5, 0.5).setX(panelX)
          speedNextText.setText('')
          speedArrow.setVisible(false)
          storageStatText.setText('')
          storageNextText.setText('')
          storageArrow.setVisible(false)
          bonusText.setVisible(false)
          btnLabel.setText('Unlocked').setOrigin(0.5, 0.5).setX(panelX)
          costText.setText('')
          coinSprite.setVisible(false)
          return
        }

        if (buildingType === 'smelter') {
          levelText.setText(`Level ${lvl}  `)
          levelNextText.setText(`  ${next}`)
          const levelTotalW = levelText.width + 10 + levelNextText.width
          const sx = panelX - levelTotalW / 2
          levelText.setOrigin(0, 0.5).setX(sx)
          levelArrow.setX(sx + levelText.width + 5)
          levelNextText.setOrigin(0, 0.5).setX(sx + levelText.width + 10)

          const curCap = getStorageCap(lvl)
          const nextCap = getStorageCap(next)
          speedArrow.setVisible(true)
          speedStatText.setOrigin(0, 0.5).setText(`Storage: ${curCap}  `)
          speedNextText.setOrigin(0, 0.5).setText(`  ${nextCap}`)
          const storageTotalW = speedStatText.width + 10 + speedNextText.width
          const storageSx = panelX - storageTotalW / 2
          speedStatText.setX(storageSx)
          speedArrow.setX(storageSx + speedStatText.width + 5)
          speedNextText.setX(storageSx + speedStatText.width + 10)

          storageArrow.setVisible(false)
          storageStatText.setText('Adds a second output slot').setOrigin(0.5, 0.5).setX(panelX)
          storageNextText.setText('')

          bonusText.setVisible(false)

          const cost = getUpgradeCost(lvl, buildingType)
          costText.setText(`${cost}`)
          const gap = 8
          const coinW = 16
          const totalW = btnLabel.width + gap + costText.width + 4 + coinW
          const startX = panelX - totalW / 2
          btnLabel.setOrigin(0, 0.5).setX(startX)
          costText.setX(startX + btnLabel.width + gap)
          coinSprite.setX(startX + btnLabel.width + gap + costText.width + 4 + coinW / 2)
          return
        }

        levelText.setText(`Level ${lvl}  `)
        levelNextText.setText(`  ${next}`)
        const levelTotalW = levelText.width + 10 + levelNextText.width
        const sx = panelX - levelTotalW / 2
        levelText.setOrigin(0, 0.5).setX(sx)
        levelArrow.setX(sx + levelText.width + 5)
        levelNextText.setOrigin(0, 0.5).setX(sx + levelText.width + 10)

        const baseTickMs = def.itemTickMs ?? def.tickMs
        const curSpeed = (getEffectiveTickMs(baseTickMs, lvl) / 1000).toFixed(1)
        const nextSpeed = (getEffectiveTickMs(baseTickMs, next) / 1000).toFixed(1)
        speedStatText.setText(`${buildingType === 'workshop' ? 'Auto Craft Speed' : 'Speed'}: ${curSpeed}s  `)
        speedNextText.setText(`  ${nextSpeed}s`)
        const speedTotalW = speedStatText.width + 10 + speedNextText.width
        const speedSx = panelX - speedTotalW / 2
        speedStatText.setOrigin(0, 0.5).setX(speedSx)
        speedArrow.setX(speedSx + speedStatText.width + 5)
        speedNextText.setOrigin(0, 0.5).setX(speedSx + speedStatText.width + 10)

        const curCap = buildingType === 'storage' ? getStorageSlotCount(lvl) : getStorageCap(lvl)
        const nextCap = buildingType === 'storage' ? getStorageSlotCount(next) : getStorageCap(next)
        if (buildingType === 'workshop') {
          storageStatText.setText('Unlocks 2x2 crafting').setOrigin(0.5, 0.5).setX(panelX)
          storageNextText.setText('')
          storageArrow.setVisible(false)
        } else {
          storageArrow.setVisible(true)
          storageStatText.setOrigin(0, 0.5).setText(`Storage: ${curCap}  `)
          storageNextText.setOrigin(0, 0.5).setText(`  ${nextCap}`)
          const storageTotalW = storageStatText.width + 10 + storageNextText.width
          const storageSx = panelX - storageTotalW / 2
          storageStatText.setX(storageSx)
          storageArrow.setX(storageSx + storageStatText.width + 5)
          storageNextText.setX(storageSx + storageStatText.width + 10)
        }

        if (buildingType === 'blast_furnace' && lvl === 1) {
          bonusText.setText('Unlocks two output slots').setVisible(true)
        } else {
          bonusText.setVisible(false)
        }

        const cost = getUpgradeCost(lvl, buildingType)
        costText.setText(`${cost}`)
        const gap = 8
        const coinW = 16
        const totalW = btnLabel.width + gap + costText.width + 4 + coinW
        const startX = panelX - totalW / 2
        btnLabel.setOrigin(0, 0.5).setX(startX)
        costText.setX(startX + btnLabel.width + gap)
        coinSprite.setX(startX + btnLabel.width + gap + costText.width + 4 + coinW / 2)
      }

      refreshUpgradeText()

      btn.on('pointerdown', () => {
        if (submitIntent({ kind: 'upgrade-plot', plotId: plot.id })) this.rebuildPanel?.()
      })
    }

    }

    const infoContainer = this.add.container(0, 0).setVisible(false)
    tabContainers.push(infoContainer)
    {
      const contentTop = contentY - CONTENT_H / 2
      const lineH = 24
      const startY = contentTop + 16

      const artSprite = this.add.sprite(panelX, startY + 22, buildingType).setScale(4)
      infoContainer.add(artSprite)

      const descY = startY + 76
      const descText = this.add.bitmapText(panelX, descY, 'mainSmall', def.description, FONT.desc)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiText).setMaxWidth(PANEL_W - PANEL_PAD * 2 - 24)
      infoContainer.add(descText)

      if (def.itemTickMs) {
        const cycleText = this.add.bitmapText(panelX, descY + lineH, 'mainSmall',
          `Cycle Time: ${(getEffectiveTickMs(def.itemTickMs, plot.level) / 1000).toFixed(1)}s`, FONT.desc)
          .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
        infoContainer.add(cycleText)
        this.moduleUpdates.push(() => {
          const ms = getEffectiveTickMs(def.itemTickMs!, plot.level)
          cycleText.setText(`Cycle Time: ${(ms / 1000).toFixed(1)}s`)
        })
      }

      if (buildingType !== 'storage' && buildingType !== 'depot') {
        const storageCount = () => (buildingType === 'workshop' ? plot.craftOutput?.count : plot.output?.count) ?? 0
        const storageCap = () => getStorageCap(plot.level)
        const storageText = this.add.bitmapText(panelX, descY + lineH * 2, 'mainSmall',
          `Storage: ${storageCount()}/${storageCap()}`, FONT.desc)
          .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
        infoContainer.add(storageText)
        this.moduleUpdates.push(() => {
          storageText.setText(`Storage: ${storageCount()}/${storageCap()}`)
        })
      }
    }

    let currentTabIdx = activeTabIndex
    const setActiveTab = (idx: number) => {
      currentTabIdx = idx
      for (let i = 0; i < tabNames.length; i++) {
        tabContainers[i].setVisible(i === idx)
        tabUnderlines[i].setVisible(i === idx)
        tabLabels[i].setTint(i === idx ? COLORS.uiGold : COLORS.uiText)
      }
    }
    for (let i = 0; i < tabNames.length; i++) {
      tabHitZones[i].on('pointerdown', () => setActiveTab(i))
    }
    setActiveTab(activeTabIndex)

    this.panelObjects = this.children.list.slice(beforeCount)
    this.rebuildPanel = () => {
      const tabToRestore = currentTabIdx
      this.slotVisuals = []
      for (const fn of this.moduleCleanups) fn()
      this.moduleCleanups = []
      this.moduleUpdates = []
      for (const obj of this.panelObjects) obj.destroy()
      this.panelObjects = []

      this.buildPlotPanel(w, h, tabToRestore)
    }
  }

  private trooperDialogue() {
    const ui = this.scene.get('UI') as UI
    if (ui.isDialogueOpen()) return
    runDialogue(this.registry.events, 'barracks_trooper_inside')
  }

  private sheriffDialogue(structureIndex: number) {
    const ui = this.scene.get('UI') as UI
    if (ui.isDialogueOpen()) return
    if (!getLocalPlayer().deputized) {
      this.registry.events.emit('open-dialogue', [
        { text: 'Stranger. You look like a man who could hold his own.', speaker: 'Sheriff' },
        { text: 'I could use a hand bringing outlaws in alive. Deputize you on the spot. Interested?', speaker: 'Sheriff', options: [
          { label: 'Yes', act: () => {
            if (!submitIntent({ kind: 'accept-deputy', structureIndex })) return
            this.registry.events.emit('open-dialogue', [
              { text: 'Good man. Take these manacles. Bring me the ones with prices on their heads.', speaker: 'Sheriff' },
            ])
          }},
          { label: 'No', act: () => {
            this.registry.events.emit('open-dialogue', [
              { text: 'Suit yourself.', speaker: 'Sheriff' },
            ])
          }},
        ]},
      ])
    } else {
      this.registry.events.emit('open-dialogue', [
        { text: 'Deputy. Bring me any outlaws you catch.', speaker: 'Sheriff' },
      ])
    }
  }

  private buildWorldWellPanel(w: number, h: number, wellIndex: number) {
    const TITLE_H = 44
    const CONTENT_H = 96
    const panelH = PANEL_PAD + TITLE_H + CONTENT_H + PANEL_PAD

    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - UI_INVENTORY_BAR_HEIGHT
    const panelX = w / 2
    const panelY = playAreaTop + playAreaH / 2 - 50

    this.add.nineslice(panelX, panelY, 'menu-bg', undefined, PANEL_W, panelH, 16, 16, 16, 16)
      .setTint(COLORS.interiorPanel)
      .setInteractive()

    const titleY = panelY - panelH / 2 + PANEL_PAD + 14
    this.add.bitmapText(panelX, titleY, 'main', 'Well', FONT.title)
      .setOrigin(0.5, 0.5).setTint(COLORS.uiText)

    const centerY = titleY + TITLE_H / 2 + CONTENT_H / 2

    const GAP = 16
    const SYMBOL = 16
    const layoutW = SLOT * 2 + GAP * 2 + SYMBOL
    const startX = panelX - layoutW / 2
    const buildingX = startX + SLOT / 2
    const arrowX = buildingX + SLOT / 2 + GAP + SYMBOL / 2
    const outputX = arrowX + SYMBOL / 2 + GAP + SLOT / 2

    this.add.image(buildingX, centerY, 'menu-slot').setTint(COLORS.interiorPanel)
    this.add.sprite(buildingX, centerY, 'well').setScale(2)
    const producerArrow = this.add.sprite(arrowX, centerY, 'arrow_right').setScale(2)

    const getStack = (): ItemStack | null => {
      const wl = state.worldWells[wellIndex]
      return wl.water > 0 ? { type: 'water', count: wl.water } : null
    }
    const slotImg = makeSlotImage(this, { x: outputX, y: centerY, peek: getStack, tooltipOffsetY: -38 })
    this.slotVisuals.push({
      x: outputX, y: centerY, getStack,
      icon: null, count: null, lastType: null, lastCount: 0,
      container: undefined,
    })
    bindSlot(this, slotImg, { container: { kind: 'well', index: wellIndex }, index: 0 })

    const wellTick = BUILDINGS.well.itemTickMs!
    this.moduleUpdates.push(() => {
      const wl = state.worldWells[wellIndex]
      const frac = wl.water >= WORLD_WELL_CAP ? 1 : ((state.gameTime - wl.lastTickAt) % wellTick) / wellTick
      const r = Math.floor(Phaser.Math.Linear(0x55, 0xFF, frac))
      const g = Math.floor(Phaser.Math.Linear(0x4a, 0xD7, frac))
      const b = Math.floor(Phaser.Math.Linear(0x3e, 0x00, frac))
      producerArrow.setTint((r << 16) | (g << 8) | b)
    })
  }

  private redrawAllCraftSlots() {
    for (const v of this.slotVisuals) {
      const stack = v.getStack()
      const curType = stack?.type ?? null
      const curCount = stack?.count ?? 0
      if (curType === v.lastType && curCount === v.lastCount) continue

      v.icon?.destroy(); v.count?.destroy()
      v.icon = null; v.count = null
      v.lastType = curType
      v.lastCount = curCount

      if (!stack) continue
      v.icon = this.add.sprite(v.x, v.y, ITEMS[stack.type].sprite).setScale(ITEMS[stack.type].scale)
      outlineIcon(v.icon)
      v.container?.add(v.icon)
      if (stack.count > 1) {
        v.count = makeCountLabel(this, v.x, v.y, stack.count)
        v.container?.add(v.count)
      }
    }
  }

  update() {
    if (
      !this.panelBuilt &&
      (
        (this.interiorData.source === 'plot' && this.interiorData.buildingType !== 'field') ||
        this.interiorData.source === 'worldWell'
      ) &&
      state.gameTime - this.enterAt >= 150
    ) {
      this.panelBuilt = true
      const w = this.cameras.main.width
      const h = this.cameras.main.height
      const shade = this.add.rectangle(0, UI_BAR_HEIGHT, w, h - UI_BAR_HEIGHT, COLORS.black, 0.45)
        .setOrigin(0, 0)
        .setInteractive()
        .setDepth(0)
      shade.on('pointerdown', () => this.exit())
      if (this.interiorData.source === 'worldWell') {
        this.buildWorldWellPanel(w, h, this.interiorData.wellIndex)
      } else {
        this.buildPlotPanel(w, h)
      }
      this.registry.events.emit('interior-panel-ready')
    }
    this.redrawAllCraftSlots()
    for (const fn of this.moduleUpdates) fn()
  }

  private cleanup() {
    submitIntent({ kind: 'leave-building' })
    this.slotVisuals = []
    for (const fn of this.moduleCleanups) fn()
    this.moduleCleanups = []
    this.moduleUpdates = []
  }

  private exit() {
    this.registry.events.emit('interior-exited')
    this.scene.stop('Interior')
  }
}

function openBuildingFor(data: InteriorData): OpenBuilding | null {
  if (data.source === 'plot') return { kind: 'plot', plotId: data.plotId }
  if (data.source === 'worldWell') return { kind: 'well', index: data.wellIndex }
  if (data.buildingType === 'general_store') return { kind: 'store', index: data.structureIndex }
  return null
}
