import Phaser from 'phaser'
import { localState } from '../game/state'
import { sharedState } from '../game/sharedState'
import {
  WORLD_SETTINGS,
  resolveSettings,
  seedToInt,
  type WorldSettings,
  type SettingDef,
  type SettingCategory,
  type HostVisibility,
  ONLINE_MODES,
} from '../game/worldSettings'
import { populateInitialState } from '../world/gen'
import {
  listWorlds,
  createWorld,
  deleteWorld,
  renameWorld,
  setWorldSetting,
  type WorldSlot,
} from '../game/save'
import { DEFAULT_PLAYER_NAME, getPlayerName, setPlayerName } from '../game/identity'
import { loadSprites } from '../sprites/loader'
import { CURSOR_TEXT } from '../sprites/data'
import { dismissMenuOverlay, isTransitioning, loadIntoOverworld, playWorld, presentMenuBackground, switchMenuScreen } from '../game/sceneFlow'
import { COLORS, hexColor } from '../colors'
import { HOURGLASS_SPRITE, HOURGLASS_WHITE_SPRITE, HOURGLASS_SCALE, hourglassRotation } from '../ui/hourglass'
import { isGrassAtScreen } from '../ui/terrainUnder'
import { beginHosting, hostingStatus, hostPassword, joinRoom, leaveGame, setOffline, stopHostingBehindMenu } from '../game/net/play'
import { relayLobby, type RoomListing } from '../game/net/lobby'
import { currentRole, endSession } from '../game/net/session'

type Screen = 'main' | 'start' | 'join' | 'options' | 'name'

const MENU = {
  bg:        0x1E1A15,
  leftPanel: COLORS.uiBarBg,
  panel:     COLORS.uiBarBg,
  panelLine: 0x4A3F30,
  inputLine: 0x6A5F40,
  accent:    0xDAA520,
  text:      0xF5F0E1,
  textMuted: 0x8A8270,
  danger:    0xCC4444,
}

const LEFT_PANEL_W = 380
const MENU_BACKDROP_KEY = 'menu_backdrop'
export const MENU_BACKDROP_FILE = 'menu_backdrop.png'
const MENU_BACKDROP_DEPTH = -1
const LOGO_FONT_SIZE = 120
const LOGO_Y = 76
const SUBTITLE_Y = 216
const MENU_ROW_FONT_SIZE = 20
const MENU_CURSOR_SCALE = 2
const MENU_CURSOR_TINT = 0xD4A017
const TEXT_CURSOR_Z = 1000
const SAVE_ICON_PAD = 32
const SAVE_ICON_DEPTH = 999998
const SAVE_ICON_MS = 2000
const MAIN_STATUS_GAP = 24
const MAIN_STATUS_FONT_SIZE = 14
const MAIN_STATUS_LINE_SPACING = 8
const VISIBILITY_LABELS: Record<HostVisibility, string> = { off: 'Off', public: 'Public', private: 'Private' }


type StatusLine = { text: string } | { label: string; value: string }


export class MenuScene extends Phaser.Scene {
  private screen: Screen = 'main'
  private layer!: Phaser.GameObjects.Container
  private promptLayer!: Phaser.GameObjects.Container
  promptCamera!: Phaser.Cameras.Scene2D.Camera
  private domRoot!: HTMLDivElement

  private selectedWorldId: string | null = null
  private draftSettings: WorldSettings = resolveSettings()
  private activeCategory: string = WORLD_SETTINGS[0].id
  private confirmDeleteId: string | null = null
  private draftName: string = ''
  private worldListScroll: number = 0
  private settingsScroll = 0
  private settingsMaxTop = 0
  private settingsPanelRect = { x: 0, y: 0, w: 0, h: 0 }
  private menuCursor?: Phaser.GameObjects.Sprite
  private saveIcon?: Phaser.GameObjects.Sprite



  private saveIconStart = 0
  private notice: string | null = null

  private rooms: RoomListing[] | null = null
  private roomScroll = 0
  private joinStatus: string | null = null
  private pendingRoom: RoomListing | null = null
  private joinPassword = ''

  private overTextInput = false
  private textCursorEl?: HTMLCanvasElement
  uiCamera!: Phaser.Cameras.Scene2D.Camera

  constructor() {
    super({ key: 'MenuScene' })
  }

  preload() {
    loadSprites(this)
    this.load.image(MENU_BACKDROP_KEY, MENU_BACKDROP_FILE)
  }

  create(data?: { justSaved?: boolean; notice?: string | null }) {
    this.screen = getPlayerName() ? 'main' : 'name'
    this.notice = data?.notice ?? null

    this.rooms = null
    this.roomScroll = 0
    this.joinStatus = null
    this.pendingRoom = null
    this.joinPassword = ''

    this.selectedWorldId = null
    this.confirmDeleteId = null
    this.draftSettings = resolveSettings()
    this.activeCategory = WORLD_SETTINGS[0].id
    this.draftName = ''
    this.worldListScroll = 0
    this.settingsScroll = 0

    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown[], _dx: number, dy: number) => {
      const dir = dy > 0 ? 1 : dy < 0 ? -1 : 0
      if (dir === 0) return
      if (this.screen === 'join') {
        const maxRoomTop = Math.max(0, (this.rooms?.length ?? 0) - this.worldListVisibleRows())
        const nextRoom = Math.max(0, Math.min(maxRoomTop, this.roomScroll + dir))
        if (nextRoom === this.roomScroll) return
        this.roomScroll = nextRoom
        this.renderCurrent()
        return
      }
      if (this.screen !== 'start') return
      const r = this.settingsPanelRect
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
        const nextSettings = Math.max(0, Math.min(this.settingsMaxTop, this.settingsScroll + dir))
        if (nextSettings === this.settingsScroll) return
        this.settingsScroll = nextSettings
        this.renderCurrent()
        return
      }
      const total = listWorlds().length + 1
      const visibleRows = this.worldListVisibleRows()
      const maxTop = Math.max(0, total - visibleRows)
      const next = Math.max(0, Math.min(maxTop, this.worldListScroll + dir))
      if (next === this.worldListScroll) return
      this.worldListScroll = next
      this.renderCurrent()
    })

    this.cameras.main.setBackgroundColor('rgba(0,0,0,0)')
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height)
    this.promptCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height)
    const fitUiCamera = (size: Phaser.Structs.Size) => {
      this.uiCamera.setSize(size.width, size.height)
      this.promptCamera.setSize(size.width, size.height)
    }
    this.scale.on(Phaser.Scale.Events.RESIZE, fitUiCamera)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, fitUiCamera))
    this.layer = this.add.container(0, 0)
    this.promptLayer = this.add.container(0, 0)
    this.cameras.main.ignore([this.layer, this.promptLayer])
    this.uiCamera.ignore(this.promptLayer)
    this.promptCamera.ignore(this.layer)
    presentMenuBackground(this.game, () => this.addBackdrop())

    this.domRoot = document.createElement('div')
    this.domRoot.style.cssText = [
      'position:absolute',
      'inset:0',
      'pointer-events:none',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'font-family:Polaris, sans-serif',
    ].join(';')
    const parent = this.game.canvas.parentElement
    if (parent) {
      parent.style.position = parent.style.position || 'relative'
      parent.appendChild(this.domRoot)
    }

    this.renderCurrent()

    this.menuCursor = this.add.sprite(this.input.activePointer.x, this.input.activePointer.y, 'cursor')
      .setOrigin(0, 0)
      .setScale(MENU_CURSOR_SCALE)
      .setDepth(999999)
      .setTint(MENU_CURSOR_TINT)
    this.cameras.main.ignore(this.menuCursor)
    this.saveIcon = undefined
    if (data?.justSaved) {
      this.saveIcon = this.add.sprite(0, 0, HOURGLASS_WHITE_SPRITE).setScale(HOURGLASS_SCALE).setDepth(SAVE_ICON_DEPTH)
      this.cameras.main.ignore(this.saveIcon)
      this.promptCamera.ignore(this.saveIcon)
      this.saveIconStart = this.game.loop.time
    }
    this.textCursorEl = this.buildTextCursor()
    parent?.appendChild(this.textCursorEl)
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      this.menuCursor?.setPosition(p.x, p.y)
    })

    this.events.once('shutdown', () => this.teardownDom())
    this.events.once('destroy',  () => this.teardownDom())
  }

  update() {
    this.domRoot.style.opacity = isTransitioning(this.game) ? '0' : '1'

    if (this.saveIcon) {
      const elapsed = this.game.loop.time - this.saveIconStart
      if (elapsed >= SAVE_ICON_MS) {
        this.saveIcon.destroy()
        this.saveIcon = undefined
      } else {
        const iconX = LEFT_PANEL_W + SAVE_ICON_PAD
        const iconY = this.scale.height - SAVE_ICON_PAD
        const tex = isGrassAtScreen(this.scene.manager, iconX, iconY) ? HOURGLASS_WHITE_SPRITE : HOURGLASS_SPRITE
        if (this.saveIcon.texture.key !== tex) this.saveIcon.setTexture(tex)
        this.saveIcon.setPosition(iconX, iconY).setRotation(hourglassRotation(elapsed))
      }
    }
    if (!this.menuCursor) return

    this.menuCursor.setVisible(!this.overTextInput)
    if (this.textCursorEl) this.textCursorEl.style.display = this.overTextInput ? 'block' : 'none'
    if (this.overTextInput) return
    const p = this.input.activePointer
    const over = this.input.hitTestPointer(p).length > 0
    this.menuCursor.setTexture(over ? 'cursor_grab' : 'cursor')
  }



  private teardownDom() {
    this.domRoot?.remove()
    this.textCursorEl?.remove()
  }

  private buildTextCursor(): HTMLCanvasElement {
    const el = document.createElement('canvas')
    el.width = CURSOR_TEXT[0].length
    el.height = CURSOR_TEXT.length
    const ctx = el.getContext('2d')!
    ctx.fillStyle = hexColor(MENU_CURSOR_TINT)
    for (let y = 0; y < el.height; y++) {
      for (let x = 0; x < el.width; x++) {
        if (CURSOR_TEXT[y][x]) ctx.fillRect(x, y, 1, 1)
      }
    }
    el.style.cssText = [
      'position:absolute',
      'pointer-events:none',
      'image-rendering:pixelated',
      `z-index:${TEXT_CURSOR_Z}`,
      'display:none',
    ].join(';')
    return el
  }

  private addBackdrop() {
    const backdrop = this.add.image(0, 0, MENU_BACKDROP_KEY)
      .setOrigin(0, 0)
      .setDepth(MENU_BACKDROP_DEPTH)
    this.uiCamera.ignore(backdrop)
    this.promptCamera.ignore(backdrop)
    const fit = () => backdrop.setScale(this.scale.width / this.game.canvas.width)
    fit()
    this.scale.on(Phaser.Scale.Events.RESIZE, fit)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, fit))
  }

  private renderCurrent() {
    this.layer.removeAll(true)
    this.promptLayer.removeAll(true)
    this.domRoot.innerHTML = ''
    this.overTextInput = false
    switch (this.screen) {
      case 'main':    this.renderMain();    break
      case 'start':   this.renderStart();   break
      case 'join':    this.renderJoin();    break
      case 'options': this.renderOptions(); break
      case 'name':    this.renderNamePrompt(); break
    }
  }

  private goto(screen: Screen) {
    if (isTransitioning(this.game)) return
    switchMenuScreen(this.game, () => {
      this.screen = screen
      this.confirmDeleteId = null
      const current = listWorlds().find(wd => wd.id === localState.pausedSlotId)
      if (screen === 'start' && current) this.selectWorld(current)
      this.renderCurrent()
      if (screen === 'join') this.refreshRooms()
    })
  }

  private renderMain(locked = false) {
    const h = this.scale.height

    const panel = this.add.graphics()
    panel.fillStyle(MENU.leftPanel, 1).fillRect(0, 0, LEFT_PANEL_W, h)
    panel.fillStyle(0x000000, 0.25).fillRect(LEFT_PANEL_W - 2, 0, 2, h)
    this.layer.add(panel)

    const logo = this.makeText(45, LOGO_Y, 'West', LOGO_FONT_SIZE, MENU.text, 'Retrogression').setOrigin(0, 0)
    this.layer.add(logo)
    this.layer.add(this.makeText(54, SUBTITLE_Y, 'A FRONTIER GAME', 16, MENU.textMuted))

    const items: Array<{ label: string; onClick: () => void }> = [
      { label: 'Host Game', onClick: () => this.goto('start')   },
      { label: 'Join Game', onClick: () => this.goto('join')    },
      { label: 'Options',   onClick: () => this.goto('options') },
    ]
    if (currentRole() !== 'offline' || hostingStatus()) {
      items.push({ label: 'Disconnect', onClick: () => this.onLeaveGame() })
    }
    items.push({ label: 'Quit', onClick: () => window.close() })

    let y = 340
    const rowGap = 46
    for (const item of items) {
      const row = this.makeMenuRow(54, y, item.label, item.onClick, true, !locked)
      this.layer.add(row)
      y += rowGap
    }
    const statusRight = 54 + LEFT_PANEL_W - 80
    let statusY = y + MAIN_STATUS_GAP
    for (const line of this.mainStatusLines()) {
      if ('text' in line) {
        const t = this.makeText(54, statusY, line.text, MAIN_STATUS_FONT_SIZE, MENU.textMuted).setWordWrapWidth(statusRight - 54)
        this.layer.add(t)
        statusY += t.height + MAIN_STATUS_LINE_SPACING
        continue
      }
      const label = this.makeText(54, statusY, line.label, MAIN_STATUS_FONT_SIZE, MENU.textMuted)
      this.layer.add(label)
      const valueX = 54 + label.width
      this.mountInput(valueX, statusY, statusRight - valueX, label.height, {
        value: line.value,
        selectableText: true,
        fontSize: MAIN_STATUS_FONT_SIZE,
      })
      statusY += label.height + MAIN_STATUS_LINE_SPACING
    }
  }

  private mainStatusLines(): StatusLine[] {
    const hosting = hostingStatus()
    if (hosting) {
      switch (hosting.phase) {
        case 'starting': return [{ text: 'Starting to host...' }]
        case 'failed': return [{ text: "Couldn't start hosting. Playing offline." }]
        case 'listing-lost': return [{ text: 'Lost the server list. Players already in can stay.' }]
        case 'live': {
          const lines: StatusLine[] = [{ text: hosting.visibility === 'private' ? 'Hosting privately' : 'Hosting publicly' }]
          if (hosting.password) lines.push({ label: 'Password: ', value: hosting.password })
          lines.push({ text: `${hosting.info.players}/${hosting.info.maxPlayers} players` })
          return lines
        }
      }
    }
    if (currentRole() === 'client') return [{ text: 'Connected to a hosted game.' }]
    return this.notice ? [{ text: this.notice }] : []
  }

  private onLeaveGame() {
    if (isTransitioning(this.game)) return
    this.notice = null
    leaveGame(this.game)
    this.renderCurrent()
  }

  private static readonly LIST_X = 120
  private static readonly LIST_Y = 190
  private static readonly LIST_BOTTOM_PAD = 160
  private static readonly LIST_W = 460
  private static readonly LIST_HEADER_H = 60
  private static readonly WORLD_ROW_H = 70
  private static readonly LIST_SCROLL_GUTTER = 16
  private static readonly SCROLLBAR_W = 6
  private static readonly SCROLLBAR_INSET = 10
  private static readonly SCROLLBAR_MIN_THUMB = 16
  private static readonly SETTING_ROW_H = 56
  private static readonly SETTING_ROW_HELP_H = 78
  private static readonly SETTINGS_FORM_TOP = 160
  private static readonly SETTINGS_FORM_BOTTOM = 80
  private static readonly SETTINGS_VISIBLE_ROWS = 3

  private worldListHeight(): number {
    const fitsSettings = MenuScene.SETTINGS_FORM_TOP + MenuScene.SETTINGS_FORM_BOTTOM
      + MenuScene.SETTINGS_VISIBLE_ROWS * MenuScene.SETTING_ROW_HELP_H
    return Math.max(this.scale.height - MenuScene.LIST_Y - MenuScene.LIST_BOTTOM_PAD, fitsSettings)
  }

  private worldListVisibleRows(): number {
    const inner = this.worldListHeight() - MenuScene.LIST_HEADER_H
    return Math.max(1, Math.floor(inner / MenuScene.WORLD_ROW_H))
  }

  private renderStart() {
    const w = this.scale.width

    this.layer.add(this.makeBackButton(120, 80, () => this.goto('main')))
    this.layer.add(this.makeText(120, 130, 'HOST GAME', 26, MENU.text))

    const listX = MenuScene.LIST_X
    const listY = MenuScene.LIST_Y
    const listW = MenuScene.LIST_W
    const listH = this.worldListHeight()

    const listPanel = this.add.graphics()
    listPanel.fillStyle(MENU.panel, 1).fillRect(listX, listY, listW, listH)
    listPanel.lineStyle(2, MENU.panelLine, 1).strokeRect(listX, listY, listW, listH)
    this.layer.add(listPanel)
    this.layer.add(this.makeText(listX + 20, listY + 18, 'YOUR WORLDS', 16, MENU.accent))

    const worlds = listWorlds()
    const totalRows = worlds.length + 1
    const visibleRows = this.worldListVisibleRows()
    const maxTop = Math.max(0, totalRows - visibleRows)
    this.worldListScroll = Math.max(0, Math.min(maxTop, this.worldListScroll))

    const rowStartY = listY + MenuScene.LIST_HEADER_H
    const rowW = listW - 40 - MenuScene.LIST_SCROLL_GUTTER
    for (let i = 0; i < visibleRows; i++) {
      const idx = this.worldListScroll + i
      if (idx >= totalRows) break
      const rowY = rowStartY + i * MenuScene.WORLD_ROW_H
      if (idx < worlds.length) {
        const world = worlds[idx]
        const selected = world.id === this.selectedWorldId
        this.layer.add(this.makeWorldRow(listX + 20, rowY, rowW, world, selected))
      } else {
        const newSelected = this.selectedWorldId === null
        this.layer.add(this.makeNewWorldRow(listX + 20, rowY, rowW, newSelected))
      }
    }

    if (maxTop > 0) {
      this.drawScrollbar(
        listX + listW - MenuScene.SCROLLBAR_W - MenuScene.SCROLLBAR_INSET,
        rowStartY,
        visibleRows * MenuScene.WORLD_ROW_H,
        this.worldListScroll,
        maxTop,
        visibleRows / totalRows,
      )
    }

    const settingsX = listX + listW + 40
    const settingsY = listY
    const settingsW = w - settingsX - 120
    const settingsH = listH

    const sPanel = this.add.graphics()
    sPanel.fillStyle(MENU.panel, 1).fillRect(settingsX, settingsY, settingsW, settingsH)
    sPanel.lineStyle(2, MENU.panelLine, 1).strokeRect(settingsX, settingsY, settingsW, settingsH)
    this.layer.add(sPanel)

    this.layer.add(this.makeText(settingsX + 20, settingsY + 18, 'WORLD NAME', 14, MENU.accent))
    this.mountInput(settingsX + 20, settingsY + 42, settingsW - 40, 34, {
      placeholder: this.defaultWorldName(),
      value: this.draftName,
      onChange: (v) => {
        this.draftName = v
        if (this.selectedWorldId) renameWorld(this.selectedWorldId, v)
      },
      onSubmit: () => this.renderCurrent(),
    })

    let tabX = settingsX + 20
    const tabY = settingsY + 100
    for (const cat of WORLD_SETTINGS) {
      const active = cat.id === this.activeCategory
      const tab = this.makeTab(tabX, tabY, cat.label, active, () => {
        this.activeCategory = cat.id
        this.settingsScroll = 0
        this.renderCurrent()
      })
      this.layer.add(tab)
      tabX += this.tabWidth(cat.label)
    }

    const activeCat = WORLD_SETTINGS.find(c => c.id === this.activeCategory)!
    const formY = settingsY + MenuScene.SETTINGS_FORM_TOP
    const formH = settingsH - MenuScene.SETTINGS_FORM_TOP - MenuScene.SETTINGS_FORM_BOTTOM
    this.settingsPanelRect = { x: settingsX, y: settingsY, w: settingsW, h: settingsH }
    this.renderSettingsForm(
      activeCat,
      settingsX + 20,
      formY,
      settingsW - 40 - MenuScene.LIST_SCROLL_GUTTER,
      formH,
      settingsX + settingsW - MenuScene.SCROLLBAR_W - MenuScene.SCROLLBAR_INSET,
    )

    const online = this.draftSettings.online as HostVisibility
    this.layer.add(this.makeText(settingsX + 20, settingsY + settingsH - 96, 'ONLINE', 14, MENU.accent))
    this.layer.add(this.makeChoice(
      settingsX + 20,
      settingsY + settingsH - 66,
      ONLINE_MODES.map(v => VISIBILITY_LABELS[v]),
      VISIBILITY_LABELS[online],
      (label) => {
        const next = ONLINE_MODES.find(v => VISIBILITY_LABELS[v] === label) ?? 'off'
        this.draftSettings.online = next
        if (this.selectedWorldId) setWorldSetting(this.selectedWorldId, 'online', next)
        this.renderCurrent()
      },
    ))

    const isNew = this.selectedWorldId === null
    const buttonLabel = isNew ? 'Create World' : 'Load World'
    const buttonW = 280
    this.layer.add(this.makeActionButton(
      settingsX + settingsW - buttonW - 20,
      settingsY + settingsH - 70,
      buttonW, 50,
      buttonLabel,
      () => this.onStartWorld(),
    ))
  }

  private settingRowHeight(setting: SettingDef): number {
    return setting.help ? MenuScene.SETTING_ROW_HELP_H : MenuScene.SETTING_ROW_H
  }

  private settingsTopLimit(settings: SettingDef[], maxH: number): number {
    let top = settings.length
    let used = 0
    while (top > 0 && used + this.settingRowHeight(settings[top - 1]) <= maxH) {
      top--
      used += this.settingRowHeight(settings[top])
    }
    return top
  }

  private renderSettingsForm(cat: SettingCategory, x: number, y: number, w: number, maxH: number, scrollbarX: number) {
    const settings = cat.settings.filter(s => !s.hiddenInForm)
    this.settingsMaxTop = this.settingsTopLimit(settings, maxH)
    this.settingsScroll = Math.max(0, Math.min(this.settingsMaxTop, this.settingsScroll))
    let rowY = y
    let shown = 0
    for (let i = this.settingsScroll; i < settings.length; i++) {
      const setting = settings[i]
      const rowH = this.settingRowHeight(setting)
      if (rowY + rowH - y > maxH) break
      const gate = setting.enabledWhen
      const gated = gate !== undefined && String(this.draftSettings[gate.setting]) === gate.not
      const editable = !gated && (this.selectedWorldId === null || setting.editableAfterCreate === true)
      this.layer.add(this.makeSettingRow(x, rowY, w, setting, editable))
      rowY += rowH
      shown++
    }
    if (this.settingsMaxTop > 0) this.drawScrollbar(scrollbarX, y, maxH, this.settingsScroll, this.settingsMaxTop, shown / settings.length)
  }

  private drawScrollbar(trackX: number, trackY: number, trackH: number, top: number, maxTop: number, visibleFrac: number) {
    const track = this.add.graphics()
    track.fillStyle(MENU.panelLine, 0.5).fillRect(trackX, trackY, MenuScene.SCROLLBAR_W, trackH)
    this.layer.add(track)
    const thumbH = Math.max(MenuScene.SCROLLBAR_MIN_THUMB, trackH * visibleFrac)
    const thumbY = trackY + (top / maxTop) * (trackH - thumbH)
    const thumb = this.add.graphics()
    thumb.fillStyle(MENU.text, 0.9).fillRect(trackX, thumbY, MenuScene.SCROLLBAR_W, thumbH)
    this.layer.add(thumb)
  }

  private makeSettingRow(
    x: number, y: number, w: number,
    setting: SettingDef,
    editable: boolean,
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const labelColor = editable ? MENU.text : MENU.textMuted
    c.add(this.makeText(0, 12, setting.label, 20, labelColor))

    if (setting.help) {
      c.add(this.makeText(0, 46, setting.help, 12, MENU.textMuted))
    }

    const controlX = w - 280
    switch (setting.type) {
      case 'seed': {
        if (editable) {
          this.mountInput(x + controlX, y + 10, 260, 32, {
            value: String(this.draftSettings[setting.id] ?? ''),
            onChange: (v) => { this.draftSettings[setting.id] = v },
          })
        } else {
          const world = listWorlds().find(wd => wd.id === this.selectedWorldId)
          this.mountInput(x + controlX, y + 10, 260, 32, {
            value: String(world?.seedText || world?.worldSeed),
            selectableText: true,
          })
        }
        break
      }
      case 'toggle': {
        const on = !!this.draftSettings[setting.id]
        c.add(this.makeToggle(controlX, 16, on, (next) => {
          if (!editable) return
          this.draftSettings[setting.id] = next
          if (this.selectedWorldId) setWorldSetting(this.selectedWorldId, setting.id, next)
          this.renderCurrent()
        }, editable))
        break
      }
      case 'choice': {
        const value = String(this.draftSettings[setting.id] ?? setting.default)
        c.add(this.makeChoice(controlX, 16, setting.options as readonly string[], value, (next) => {
          if (!editable) return
          this.draftSettings[setting.id] = next
          if (this.selectedWorldId) setWorldSetting(this.selectedWorldId, setting.id, next)
          this.renderCurrent()
        }, editable))
        break
      }
      case 'text': {
        this.mountInput(x + controlX, y + 10, 260, 32, editable
          ? {
            value: String(this.draftSettings[setting.id] ?? ''),
            onChange: (v) => {
              this.draftSettings[setting.id] = v
              if (this.selectedWorldId) setWorldSetting(this.selectedWorldId, setting.id, v)
            },
          }
          : { value: String(this.draftSettings[setting.id] ?? ''), selectableText: true })
        break
      }
    }
    return c
  }

  private renderJoin() {
    this.layer.add(this.makeBackButton(120, 80, () => this.goto('main')))
    this.layer.add(this.makeText(120, 130, 'JOIN GAME', 26, MENU.text))

    const listX = MenuScene.LIST_X
    const listY = MenuScene.LIST_Y
    const listW = this.scale.width - listX * 2
    const listH = this.worldListHeight()
    const listPanel = this.add.graphics()
    listPanel.fillStyle(MENU.panel, 1).fillRect(listX, listY, listW, listH)
    listPanel.lineStyle(2, MENU.panelLine, 1).strokeRect(listX, listY, listW, listH)
    this.layer.add(listPanel)
    this.layer.add(this.makeText(listX + 20, listY + 18, 'OPEN GAMES', 16, MENU.accent))
    this.layer.add(this.makeActionButton(listX + listW - 160, listY + 10, 140, 40, 'Refresh', () => this.refreshRooms()))

    const rowStartY = listY + MenuScene.LIST_HEADER_H
    const rowW = listW - 40 - MenuScene.LIST_SCROLL_GUTTER
    if (this.rooms === null) {
      this.layer.add(this.makeText(listX + 20, rowStartY, 'Looking for games...', 16, MENU.textMuted))
    } else if (this.rooms.length === 0) {
      this.layer.add(this.makeText(listX + 20, rowStartY, 'No open games right now.', 16, MENU.textMuted))
    } else {
      const visibleRows = this.worldListVisibleRows()
      const maxTop = Math.max(0, this.rooms.length - visibleRows)
      this.roomScroll = Math.max(0, Math.min(maxTop, this.roomScroll))
      for (let i = 0; i < visibleRows; i++) {
        const room = this.rooms[this.roomScroll + i]
        if (!room) break
        this.layer.add(this.makeRoomRow(listX + 20, rowStartY + i * MenuScene.WORLD_ROW_H, rowW, room))
      }
      if (maxTop > 0) {
        this.drawScrollbar(
          listX + listW - MenuScene.SCROLLBAR_W - MenuScene.SCROLLBAR_INSET,
          rowStartY,
          visibleRows * MenuScene.WORLD_ROW_H,
          this.roomScroll,
          maxTop,
          visibleRows / this.rooms.length,
        )
      }
    }

    const footY = listY + listH + 24
    const pending = this.pendingRoom
    if (pending) {
      this.layer.add(this.makeText(listX, footY + 10, `Password for ${pending.name}`, 18, MENU.text))
      this.mountInput(listX + 300, footY, 220, 44, {
        placeholder: 'Password',
        value: this.joinPassword,
        onChange: (v) => { this.joinPassword = v },
        onSubmit: () => this.startJoin(pending, this.joinPassword),
        center: true,
        big: true,
      })
      this.layer.add(this.makeActionButton(listX + 540, footY - 4, 160, 52, 'Join', () => this.startJoin(pending, this.joinPassword)))
    } else if (this.joinStatus) {
      this.layer.add(this.makeText(listX, footY + 10, this.joinStatus, 18, MENU.textMuted))
    }
  }

  private makeRoomRow(x: number, y: number, w: number, room: RoomListing): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const h = 60
    const selected = this.pendingRoom?.roomId === room.roomId
    const full = room.players >= room.maxPlayers
    const g = this.add.graphics()
    g.fillStyle(selected ? MENU.accent : MENU.panelLine, selected ? 0.35 : 0.5).fillRect(0, 0, w, h)
    g.lineStyle(2, selected ? MENU.accent : MENU.panelLine, 1).strokeRect(0, 0, w, h)
    c.add(g)
    c.add(this.makeText(12, 6, room.name, 20, full ? MENU.textMuted : MENU.text))
    const tags = [`host: ${room.hostName}`, `${room.players}/${room.maxPlayers}`]
    if (room.locked) tags.push('locked')
    if (full) tags.push('full')
    c.add(this.makeText(12, 32, tags.join(' · '), 12, MENU.textMuted))
    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    g.on('pointerup', () => this.onRoomClicked(room))
    return c
  }

  private onRoomClicked(room: RoomListing) {
    if (room.players >= room.maxPlayers) {
      this.pendingRoom = null
      this.joinStatus = 'That game is full.'
      this.renderCurrent()
      return
    }
    if (room.locked) {
      this.pendingRoom = room
      this.joinPassword = ''
      this.joinStatus = null
      this.renderCurrent()
      return
    }
    this.startJoin(room, null)
  }

  private startJoin(room: RoomListing, password: string | null) {
    if (isTransitioning(this.game)) return
    this.pendingRoom = null
    this.joinStatus = `Connecting to ${room.name}...`
    this.renderCurrent()
    void joinRoom(this.game, room, password, (message) => {
      if (!this.sys.isActive()) return
      this.joinStatus = message
      if (this.screen === 'join') this.renderCurrent()
    })
  }

  private refreshRooms() {
    this.rooms = null
    this.pendingRoom = null
    this.joinStatus = null
    this.renderCurrent()
    relayLobby.list().then((rooms) => {
      if (!this.sys.isActive() || this.screen !== 'join') return
      this.rooms = rooms
      this.renderCurrent()
    }).catch((e) => {
      console.error('room list failed:', e)
      if (!this.sys.isActive() || this.screen !== 'join') return
      this.rooms = []
      this.joinStatus = "Couldn't reach the server list."
      this.renderCurrent()
    })
  }

  private renderOptions() {
    this.layer.add(this.makeBackButton(120, 80, () => this.goto('main')))
    this.layer.add(this.makeText(120, 130, 'OPTIONS', 26, MENU.text))
    this.layer.add(this.makeText(120, 230, 'Settings go here (sound, controls, fullscreen).',
      18, MENU.textMuted))
  }

  private renderNamePrompt() {
    const w = this.scale.width
    const h = this.scale.height

    this.renderMain(true)

    const panelW = 560
    const panelH = 200
    const panelX = w / 2 - panelW / 2
    const panelY = h / 2 - panelH / 2
    const bgPanel = this.add.graphics()
    bgPanel.fillStyle(MENU.panel, 1).fillRect(panelX, panelY, panelW, panelH)
    bgPanel.lineStyle(2, MENU.panelLine, 1).strokeRect(panelX, panelY, panelW, panelH)
    this.promptLayer.add(bgPanel)

    const promptY = h / 2 - 60
    this.promptLayer.add(this.makeText(w / 2, promptY, 'ENTER YOUR NAME', 32, MENU.accent).setOrigin(0.5, 0.5))

    const inputW = 400
    const inputH = 48
    const inputX = w / 2 - inputW / 2
    const inputY = promptY + 40

    let draft = ''
    this.mountInput(inputX, inputY, inputW, inputH, {
      placeholder: DEFAULT_PLAYER_NAME,
      value: '',
      center: true,
      big: true,
      layer: this.promptLayer,
      onChange: (v) => { draft = v },
      onSubmit: () => {
        const name = draft.trim()
        if (!name || isTransitioning(this.game)) {
          this.domRoot.querySelector('input')?.focus()
          return
        }
        setPlayerName(name)
        dismissMenuOverlay(this.game, this.promptCamera, () => {
          this.screen = 'main'
          this.renderCurrent()
        })
      },
    })
    this.domRoot.querySelector('input')?.focus()

    this.promptLayer.add(this.makeText(w / 2, inputY + inputH + 20, 'Press Enter to continue', 14, MENU.textMuted).setOrigin(0.5, 0))
  }

  private onStartWorld() {
    if (isTransitioning(this.game)) return

    const visibility = this.draftSettings.online as HostVisibility
    const password = String(this.draftSettings.password)
    if (currentRole() === 'client') endSession()
    const hosting = hostingStatus()
    const resumingHosted = hosting !== null && this.selectedWorldId !== null && this.selectedWorldId === localState.currentSlotId
    if (visibility === 'off') setOffline(this.game)
    else if (!resumingHosted || hosting?.visibility !== visibility || hosting.password !== hostPassword(visibility, password)) stopHostingBehindMenu(this.game)
    const hostWhenReady = (worldName: string) => () => {
      if (visibility !== 'off' && !hostingStatus()) void beginHosting(worldName, visibility, password)
    }

    if (this.selectedWorldId !== null) {
      const world = listWorlds().find(wd => wd.id === this.selectedWorldId)
      playWorld(this.game, this.selectedWorldId, hostWhenReady(world?.name ?? this.draftName))
      return
    }

    const draft = resolveSettings(this.draftSettings)
    const seedText = String(draft.seed ?? '')
    const name = this.draftName.trim() || this.defaultWorldName()
    loadIntoOverworld(this.game, () => {
      const worldSeed = seedToInt(seedText)
      const slot = createWorld({ name, seedText, worldSeed, settings: draft })
      populateInitialState(worldSeed, draft)
      sharedState.worldName = name
      localState.currentSlotId = slot.id
      return true
    }, hostWhenReady(name))
  }

  private makeText(x: number, y: number, text: string, size: number, color: number, fontFamily: string = 'Polaris') {
    const t = this.add.text(x, y, text, {
      fontFamily,
      fontSize: `${size}px`,
      color: hexColor(color),
    })
    return t
  }

  private makeMenuRow(
    x: number, y: number,
    label: string,
    onClick: () => void,
    enabled = true,
    interactive = true,
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const color = enabled ? MENU.text : MENU.textMuted
    const text = this.makeText(0, 0, label, MENU_ROW_FONT_SIZE, color)
    c.add(text)
    if (!enabled || !interactive) return c

    const colt = this.add.sprite(text.width + 12, text.height / 2 + 3, 'item_colt')
      .setScale(2)
      .setOrigin(0, 0.5)
      .setFlipX(true)
      .setTint(MENU.accent)
      .setTintMode(Phaser.TintModes.FILL)
      .setVisible(false)
    c.add(colt)

    text.setInteractive({ useHandCursor: true })
    text.on('pointerover', () => {
      text.setColor(hexColor(MENU.accent))
      colt.setVisible(true)
    })
    text.on('pointerout', () => {
      text.setColor(hexColor(color))
      colt.setVisible(false)
    })
    text.on('pointerup', onClick)
    return c
  }

  private makeBackButton(x: number, y: number, onClick: () => void): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const text = this.makeText(0, 0, '< back', 18, MENU.textMuted)
    c.add(text)
    text.setInteractive({ useHandCursor: true })
    text.on('pointerover', () => text.setColor(hexColor(MENU.accent)))
    text.on('pointerout',  () => text.setColor(hexColor(MENU.textMuted)))
    text.on('pointerup',   onClick)
    return c
  }

  private tabWidth(label: string): number {
    return Math.max(100, label.length * 14 + 40)
  }

  private makeTab(x: number, y: number, label: string, active: boolean, onClick: () => void): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const w = this.tabWidth(label) - 10
    const g = this.add.graphics()
    if (active) {
      g.fillStyle(MENU.accent, 1).fillRect(0, 0, w, 36)
    } else {
      g.lineStyle(2, MENU.panelLine, 1).strokeRect(0, 0, w, 36)
    }
    c.add(g)
    const color = active ? MENU.bg : MENU.text
    const text = this.makeText(w / 2, 18, label, 16, color).setOrigin(0.5)
    c.add(text)
    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, 36), Phaser.Geom.Rectangle.Contains)
    g.on('pointerup', onClick)
    this.input.setDraggable(g, false)
    return c
  }

  private makeToggle(x: number, y: number, value: boolean, onChange: (v: boolean) => void, editable = true): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const w = 64, h = 28
    const g = this.add.graphics()
    const fill = !editable ? MENU.panel : value ? MENU.accent : MENU.panelLine
    g.fillStyle(fill, 1).fillRect(0, 0, w, h)
    g.lineStyle(2, MENU.panelLine, 1).strokeRect(0, 0, w, h)
    const knobX = value ? w - 22 : 4
    g.fillStyle(editable ? MENU.text : MENU.textMuted, 1).fillRect(knobX, 4, 18, h - 8)
    c.add(g)
    if (!editable) return c
    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    g.on('pointerup', () => onChange(!value))
    return c
  }

  private makeChoice(x: number, y: number, options: readonly string[], value: string, onChange: (v: string) => void, editable = true): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const w = 220, h = 32
    const textColor = editable ? MENU.text : MENU.textMuted
    const g = this.add.graphics()
    g.fillStyle(editable ? MENU.panelLine : MENU.panel, 1).fillRect(0, 0, w, h)
    g.lineStyle(2, editable ? MENU.panel : MENU.panelLine, 1).strokeRect(0, 0, w, h)
    c.add(g)

    const idx = Math.max(0, options.indexOf(value))
    const label = this.makeText(w / 2, h / 2, options[idx], 16, textColor).setOrigin(0.5)
    c.add(label)

    const prev = this.makeText(8, h / 2 - 10, '<', 18, textColor)
    const next = this.makeText(w - 20, h / 2 - 10, '>', 18, textColor)
    c.add(prev); c.add(next)
    if (!editable) return c
    prev.setInteractive({ useHandCursor: true })
    next.setInteractive({ useHandCursor: true })
    prev.on('pointerup', () => onChange(options[(idx - 1 + options.length) % options.length]))
    next.on('pointerup', () => onChange(options[(idx + 1) % options.length]))
    return c
  }

  private makeActionButton(x: number, y: number, w: number, h: number, label: string, onClick: () => void): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const g = this.add.graphics()
    const redraw = (hover: boolean) => {
      g.clear()
      g.fillStyle(hover ? MENU.accent : MENU.panelLine, 1).fillRect(0, 0, w, h)
      g.lineStyle(2, MENU.accent, 1).strokeRect(0, 0, w, h)
    }
    redraw(false)
    c.add(g)
    const text = this.makeText(w / 2, h / 2, label, 20, MENU.text).setOrigin(0.5)
    c.add(text)
    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    g.on('pointerover', () => { redraw(true); text.setColor(hexColor(MENU.bg)) })
    g.on('pointerout',  () => { redraw(false); text.setColor(hexColor(MENU.text)) })
    g.on('pointerup', onClick)
    return c
  }

  private makeWorldRow(x: number, y: number, w: number, world: WorldSlot, selected: boolean): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const h = 60
    const g = this.add.graphics()
    g.fillStyle(selected ? MENU.accent : MENU.panelLine, selected ? 0.35 : 0.5).fillRect(0, 0, w, h)
    g.lineStyle(2, selected ? MENU.accent : MENU.panelLine, 1).strokeRect(0, 0, w, h)
    c.add(g)
    c.add(this.makeText(12, 6, world.name, 20, MENU.text))
    const sub = `seed: ${world.seedText || world.worldSeed} · ${timeAgo(world.lastPlayedAt)}`
    c.add(this.makeText(12, 32, sub, 12, MENU.textMuted))

    const armed = this.confirmDeleteId === world.id
    const del = armed
      ? this.makeText(w - 72, 8, 'delete?', 14, MENU.danger)
      : this.makeText(w - 20, 6, '×', 20, MENU.textMuted)
    del.setInteractive({ useHandCursor: true })
    if (!armed) {
      del.on('pointerover', () => del.setColor(hexColor(MENU.danger)))
      del.on('pointerout',  () => del.setColor(hexColor(MENU.textMuted)))
    }
    del.on('pointerup', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation()
      if (this.confirmDeleteId === world.id) {
        deleteWorld(world.id)
        this.confirmDeleteId = null
        if (this.selectedWorldId === world.id) this.selectedWorldId = null
      } else {
        this.confirmDeleteId = world.id
      }
      this.renderCurrent()
    })
    c.add(del)

    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    g.on('pointerup', () => {
      this.selectWorld(world)
      this.renderCurrent()
    })
    return c
  }

  private defaultWorldName(): string {
    const base = `${getPlayerName() || DEFAULT_PLAYER_NAME}'s World`
    const existing = new Set(listWorlds().map(w => w.name))
    if (!existing.has(base)) return base
    let n = 2
    while (existing.has(`${base} ${n}`)) n++
    return `${base} ${n}`
  }

  private selectWorld(world: WorldSlot) {
    this.selectedWorldId = world.id
    this.confirmDeleteId = null
    this.draftSettings = resolveSettings(world.settings)
    this.draftName = world.name
  }

  private makeNewWorldRow(x: number, y: number, w: number, selected: boolean): Phaser.GameObjects.Container {
    const c = this.add.container(x, y)
    const h = 60
    const g = this.add.graphics()
    g.fillStyle(selected ? MENU.accent : MENU.panelLine, selected ? 0.35 : 0.5).fillRect(0, 0, w, h)
    g.lineStyle(2, selected ? MENU.accent : MENU.panelLine, 1).strokeRect(0, 0, w, h)
    c.add(g)
    c.add(this.makeText(12, 18, '+ New World', 22, MENU.text))
    g.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains)
    g.on('pointerup', () => {
      this.selectedWorldId = null
      this.draftSettings = resolveSettings()
      this.draftName = ''
      this.renderCurrent()
    })
    return c
  }

  private mountInput(x: number, y: number, w: number, h: number, opts: {
    placeholder?: string
    value?: string
    onChange?: (v: string) => void
    onSubmit?: () => void
    center?: boolean
    big?: boolean
    layer?: Phaser.GameObjects.Container
    selectableText?: boolean
    fontSize?: number
  }) {
    const canvas = this.game.canvas
    const rect = canvas.getBoundingClientRect()
    const sx = rect.width / this.scale.width
    const sy = rect.height / this.scale.height

    const target = opts.layer ?? this.layer
    if (!opts.selectableText) {
      const box = this.add.graphics()
      box.fillStyle(MENU.panelLine, 1).fillRect(x, y, w, h)
      box.lineStyle(2, MENU.inputLine, 1).strokeRect(x, y, w, h)
      target.add(box)
    }

    const fontSize = opts.fontSize ?? (opts.big ? 24 : 18)
    const hint = opts.center
      ? this.makeText(x + w / 2, y + h / 2, opts.placeholder ?? '', fontSize, MENU.textMuted).setOrigin(0.5, 0.5)
      : this.makeText(x + 12, y + h / 2, opts.placeholder ?? '', fontSize, MENU.textMuted).setOrigin(0, 0.5)
    target.add(hint)

    const input = document.createElement('input')
    input.type = 'text'
    input.value = opts.value ?? ''
    hint.setVisible(input.value === '')
    input.style.cssText = [
      'position:absolute',
      `left:${Math.round(rect.left + x * sx)}px`,
      `top:${Math.round(rect.top + y * sy)}px`,
      `width:${Math.round(w * sx)}px`,
      `height:${Math.round(h * sy)}px`,
      'pointer-events:auto',
      'cursor:none',
      'background:transparent',
      `color:${hexColor(opts.selectableText ? MENU.textMuted : MENU.text)}`,
      'border:2px solid transparent',
      'outline:none',
      opts.selectableText ? 'padding:0' : 'padding:0 10px',
      `font-size:${Math.round(fontSize * sy)}px`,
      'font-family:Polaris, sans-serif',
      opts.center ? 'text-align:center' : '',
      'box-sizing:border-box',
    ].filter(Boolean).join(';')
    input.readOnly = opts.selectableText === true
    input.addEventListener('input', () => {
      hint.setVisible(input.value === '')
      opts.onChange?.(input.value)
    })
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter' && opts.onSubmit) { e.preventDefault(); input.blur(); opts.onSubmit() }
    })
    input.addEventListener('keyup', (e) => e.stopPropagation())
    input.addEventListener('mouseenter', () => { this.overTextInput = true })
    input.addEventListener('mouseleave', () => { this.overTextInput = false })
    input.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect()
      this.menuCursor?.setPosition((e.clientX - r.left) / sx, (e.clientY - r.top) / sy)
      const el = this.textCursorEl
      if (!el) return
      const cw = el.width * MENU_CURSOR_SCALE * sx
      const ch = el.height * MENU_CURSOR_SCALE * sy
      el.style.width = `${cw}px`
      el.style.height = `${ch}px`
      el.style.left = `${e.clientX - cw / 2}px`
      el.style.top = `${e.clientY - ch / 2}px`
    })
    this.domRoot.appendChild(input)
  }
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
