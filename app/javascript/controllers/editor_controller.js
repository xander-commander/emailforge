import { Controller } from "@hotwired/stimulus"
import {
  createBlankDocument,
  isValidDocument,
  addBlock,
  removeBlock,
  moveBlock,
  describeBlock,
  COMPONENT_REGISTRY,
  DRAFT_STORAGE_KEY
} from "models/email_document"

// Drives the builder workspace: the component palette, the live canvas,
// block selection, reordering, and removal, on top of the document
// lifecycle (create, persist, recover) introduced in an earlier milestone.
//
// Editing block content/fields, previews, save/load, and export remain out
// of scope — this controller only assembles and arranges blocks.
export default class extends Controller {
  static targets = [
    "emptyState",
    "docTitle",
    "blockCount",
    "autosaveStatus",
    "recoveryModal",
    "continueButton",
    "canvasList",
    "removeModal",
    "removeConfirmButton"
  ]

  connect() {
    this.pendingDraft = null
    this.selectedBlockId = null
    this.pendingRemoveId = null
    const stored = this.readDraft()

    if (isValidDocument(stored)) {
      this.pendingDraft = stored
      this.document = createBlankDocument()
      this.render()
      this.openRecoveryModal()
    } else {
      this.document = createBlankDocument()
      this.persist()
      this.render()
    }
  }

  continueDraft() {
    this.document = this.pendingDraft
    this.pendingDraft = null
    this.selectedBlockId = this.document.blocks[0]?.id ?? null
    this.closeRecoveryModal()
    this.persist()
    this.render()
  }

  startNewDesign() {
    this.pendingDraft = null
    this.document = createBlankDocument()
    this.selectedBlockId = null
    this.closeRecoveryModal()
    this.persist()
    this.render()
  }

  // -- component palette --------------------------------------------------

  addBlockFromPalette(event) {
    const type = event.currentTarget.dataset.blockType
    if (!COMPONENT_REGISTRY[type]) return

    const block = addBlock(this.document, type)
    this.selectedBlockId = block.id
    this.persist()
    this.render()
  }

  // -- selection ------------------------------------------------------------

  selectBlock(event) {
    const row = event.currentTarget.closest("[data-block-id]")
    if (!row) return
    this.selectedBlockId = row.dataset.blockId
    this.render()
  }

  // -- reordering -----------------------------------------------------------

  moveBlockUp(event) {
    const blockId = event.currentTarget.dataset.blockId
    if (moveBlock(this.document, blockId, -1)) {
      this.persist()
      this.render()
    }
  }

  moveBlockDown(event) {
    const blockId = event.currentTarget.dataset.blockId
    if (moveBlock(this.document, blockId, 1)) {
      this.persist()
      this.render()
    }
  }

  // -- removal (with confirmation) ------------------------------------------

  requestRemoveBlock(event) {
    this.pendingRemoveId = event.currentTarget.dataset.blockId
    this.openRemoveModal()
  }

  confirmRemoveBlock() {
    const blockId = this.pendingRemoveId
    if (!blockId) return

    const blocks = this.document.blocks
    const removedIndex = blocks.findIndex((block) => block.id === blockId)

    removeBlock(this.document, blockId)

    if (this.selectedBlockId === blockId) {
      const remaining = this.document.blocks
      const fallbackIndex = Math.min(removedIndex, remaining.length - 1)
      this.selectedBlockId = fallbackIndex >= 0 ? remaining[fallbackIndex].id : null
    }

    this.pendingRemoveId = null
    this.closeRemoveModal()
    this.persist()
    this.render()
  }

  cancelRemoveBlock() {
    this.pendingRemoveId = null
    this.closeRemoveModal()
  }

  // -- persistence -----------------------------------------------------

  readDraft() {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
      return raw ? JSON.parse(raw) : null
    } catch (error) {
      return null
    }
  }

  persist() {
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(this.document))
      this.reportSaved()
    } catch (error) {
      if (this.hasAutosaveStatusTarget) {
        this.autosaveStatusTarget.textContent = "Local storage unavailable — work will not be saved"
      }
    }
  }

  reportSaved() {
    if (!this.hasAutosaveStatusTarget) return
    const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    this.autosaveStatusTarget.textContent = `Saved on this device at ${time}`
  }

  // -- recovery modal ----------------------------------------------------

  openRecoveryModal() {
    if (!this.hasRecoveryModalTarget) return
    this.recoveryModalTarget.classList.remove("hidden")
    if (this.hasContinueButtonTarget) this.continueButtonTarget.focus()
  }

  closeRecoveryModal() {
    if (!this.hasRecoveryModalTarget) return
    this.recoveryModalTarget.classList.add("hidden")
  }

  // -- remove confirmation modal ------------------------------------------

  openRemoveModal() {
    if (!this.hasRemoveModalTarget) return
    this.removeModalTarget.classList.remove("hidden")
    if (this.hasRemoveConfirmButtonTarget) this.removeConfirmButtonTarget.focus()
  }

  closeRemoveModal() {
    if (!this.hasRemoveModalTarget) return
    this.removeModalTarget.classList.add("hidden")
  }

  // -- rendering ---------------------------------------------------------

  render() {
    const blocks = this.document.blocks

    // A deleted/never-set selection should never linger — always fall back
    // to the closest still-valid block so the UI never shows a stale or
    // impossible selection state.
    if (blocks.length === 0) {
      this.selectedBlockId = null
    } else if (!blocks.some((block) => block.id === this.selectedBlockId)) {
      this.selectedBlockId = null
    }

    if (this.hasDocTitleTarget) this.docTitleTarget.textContent = this.document.metadata.name
    if (this.hasBlockCountTarget) {
      this.blockCountTarget.textContent = blocks.length === 1 ? "1 block" : `${blocks.length} blocks`
    }
    if (this.hasEmptyStateTarget) {
      this.emptyStateTarget.classList.toggle("hidden", blocks.length > 0)
    }
    if (this.hasCanvasListTarget) {
      this.renderCanvas(blocks)
    }
  }

  renderCanvas(blocks) {
    const container = this.canvasListTarget
    container.innerHTML = ""

    blocks.forEach((block, index) => {
      container.appendChild(this.buildBlockRow(block, index, blocks.length))
    })
  }

  buildBlockRow(block, index, total) {
    const isSelected = block.id === this.selectedBlockId

    const row = document.createElement("div")
    row.dataset.blockId = block.id
    row.dataset.action = "click->editor#selectBlock"
    row.setAttribute("role", "button")
    row.setAttribute("tabindex", "0")
    row.setAttribute("aria-pressed", String(isSelected))
    row.setAttribute("aria-label", `${COMPONENT_REGISTRY[block.type].label} block, ${index + 1} of ${total}${isSelected ? ", selected" : ""}`)
    row.className = [
      "group relative rounded-lg border-2 p-4 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300",
      isSelected ? "border-blue-500 bg-blue-50/60 shadow-sm" : "border-transparent hover:border-gray-200"
    ].join(" ")

    row.appendChild(this.buildBlockPreview(block))

    if (isSelected) {
      row.appendChild(this.buildBlockToolbar(block, index, total))
    }

    return row
  }

  buildBlockPreview(block) {
    const wrap = document.createElement("div")
    const definition = COMPONENT_REGISTRY[block.type]
    const summary = describeBlock(block)

    if (block.type === "image") {
      wrap.className = "flex items-center gap-3 rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-gray-500"
      wrap.innerHTML = `
        <svg class="h-8 w-8 shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M4 8h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
        </svg>
        <span class="text-sm font-medium">${escapeHtml(summary)}</span>
      `
    } else if (block.type === "text") {
      wrap.className = "px-1 py-2 text-sm leading-relaxed text-gray-800"
      wrap.textContent = summary
    } else if (block.type === "button") {
      wrap.className = "px-1 py-2"
      wrap.innerHTML = `
        <span class="inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white">
          ${escapeHtml(summary)}
        </span>
      `
    } else {
      wrap.className = "px-1 py-2 text-sm text-gray-500"
      wrap.textContent = definition?.label ?? block.type
    }

    const label = document.createElement("div")
    label.className = "mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400"
    label.textContent = definition?.label ?? block.type

    const outer = document.createElement("div")
    outer.appendChild(label)
    outer.appendChild(wrap)
    return outer
  }

  buildBlockToolbar(block, index, total) {
    const toolbar = document.createElement("div")
    toolbar.className = "absolute -top-3 right-3 flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 shadow-md"

    const upButton = this.buildToolbarButton({
      label: "Move block up",
      action: "editor#moveBlockUp",
      blockId: block.id,
      disabled: index === 0,
      svgPath: "M5 15l7-7 7 7"
    })

    const downButton = this.buildToolbarButton({
      label: "Move block down",
      action: "editor#moveBlockDown",
      blockId: block.id,
      disabled: index === total - 1,
      svgPath: "M19 9l-7 7-7-7"
    })

    const removeButton = this.buildToolbarButton({
      label: "Remove block",
      action: "editor#requestRemoveBlock",
      blockId: block.id,
      disabled: false,
      svgPath: "M6 18L18 6M6 6l12 12",
      danger: true
    })

    toolbar.appendChild(upButton)
    toolbar.appendChild(downButton)
    toolbar.appendChild(removeButton)
    return toolbar
  }

  buildToolbarButton({ label, action, blockId, disabled, svgPath, danger }) {
    const button = document.createElement("button")
    button.type = "button"
    button.dataset.action = `click->${action}:stop`
    button.dataset.blockId = blockId
    button.setAttribute("aria-label", label)
    button.title = label
    button.disabled = disabled
    button.className = [
      "flex h-7 w-7 items-center justify-center rounded-md transition-colors",
      disabled
        ? "cursor-not-allowed text-gray-300"
        : danger
          ? "text-gray-500 hover:bg-red-50 hover:text-red-600"
          : "text-gray-500 hover:bg-gray-100 hover:text-gray-900"
    ].join(" ")
    button.innerHTML = `
      <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${svgPath}"></path>
      </svg>
    `
    return button
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
