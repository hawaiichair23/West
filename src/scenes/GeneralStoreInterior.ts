import Phaser from 'phaser'
import { addPanelTitle } from '../panelTitle'
import { COLORS } from '../colors'
import { getStackValue, type ItemStack } from '../items/types'
import { submitIntent } from '../game/intents'
import { bindSlot, makeSlotImage } from '../ui/slotFactory'
import type { SlotVisual } from './InteriorTypes'
import { UI_BAR_HEIGHT, UI_INVENTORY_BAR_HEIGHT } from './UI'
import { registerGrabbable } from '../ui/hover'
import { buildInteriorBackdrop, INTERIOR_PALETTES } from './InteriorBackdrop'

export interface GeneralStoreInteriorHandle {
    slotVisuals: SlotVisual[]
    update: () => void
}

const COLS = 6
const ROWS = 3
const SLOT = 48
const SLOT_GAP = 4
const PANEL_PAD = 20
const TITLE_H = 36
const TOTAL_H = 28
const SELL_BTN_H = 44
const SECTION_GAP = 12

export function buildGeneralStoreInterior(
    scene: Phaser.Scene,
    storeIndex: number,
    slots: (ItemStack | null)[],
): GeneralStoreInteriorHandle {
    buildInteriorBackdrop(scene, INTERIOR_PALETTES.generalStore)

    const slotVisuals: SlotVisual[] = []

    const w = scene.cameras.main.width
    const h = scene.cameras.main.height
    const playAreaTop = UI_BAR_HEIGHT
    const playAreaH = h - UI_BAR_HEIGHT - UI_INVENTORY_BAR_HEIGHT

    const gridW = COLS * SLOT + (COLS - 1) * SLOT_GAP
    const gridH = ROWS * SLOT + (ROWS - 1) * SLOT_GAP
    const panelW = gridW + PANEL_PAD * 2
    const panelH = PANEL_PAD + TITLE_H + SECTION_GAP + TOTAL_H + SECTION_GAP + gridH + SECTION_GAP + SELL_BTN_H + PANEL_PAD

    const panelX = w / 2
    const panelY = playAreaTop + playAreaH / 2 - 30

    scene.add.nineslice(panelX, panelY, 'menu-bg', undefined, panelW, panelH, 16, 16, 16, 16)
        .setTint(COLORS.interiorPanel)

    const titleY = panelY - panelH / 2 + PANEL_PAD + 16
    addPanelTitle(scene, panelX, titleY, 'General Store')

    const totalY = panelY - panelH / 2 + PANEL_PAD + TITLE_H + SECTION_GAP + TOTAL_H / 2
    const totalText = scene.add.bitmapText(panelX, totalY, 'mainSmall', '', 20)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiGold)

    let shownTotal = -1
    const update = () => {
        let total = 0
        for (const st of slots) if (st) total += getStackValue(st)
        if (total === shownTotal) return
        shownTotal = total
        totalText.setText(`Total: ${total}g`)
    }
    update()

    const gridTop = totalY + TOTAL_H / 2 + SECTION_GAP
    const gridLeft = panelX - gridW / 2 + SLOT / 2

    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            const i = r * COLS + c
            const x = gridLeft + c * (SLOT + SLOT_GAP)
            const y = gridTop + SLOT / 2 + r * (SLOT + SLOT_GAP)

            const getStack = () => slots[i]
            const slotImg = makeSlotImage(scene, { x, y, peek: getStack, tooltipOffsetY: -44 })
            slotVisuals.push({ x, y, getStack, icon: null, count: null, lastType: null, lastCount: 0 })
            bindSlot(scene, slotImg, { container: { kind: 'store', index: storeIndex }, index: i })
        }
    }

    const btnY = gridTop + gridH + SECTION_GAP + SELL_BTN_H / 2
    const btn = scene.add.rectangle(panelX, btnY, 200, SELL_BTN_H, COLORS.uiBarBg).setInteractive()
    registerGrabbable(btn)
    scene.add.bitmapText(panelX, btnY - 3, 'everyday', 'SELL ALL', 14)
        .setOrigin(0.5, 0.5).setTint(COLORS.uiGold)

    btn.on('pointerdown', () => {
        submitIntent({ kind: 'sell-all', storeIndex })
    })

    return { slotVisuals, update }
}
