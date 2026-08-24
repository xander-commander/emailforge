import { Controller } from "@hotwired/stimulus"
import {
  createBlankDocument,
  isValidDocument,
  addBlock,
  removeBlock,
  moveBlock,
  updateBlockProps,
  describeBlock,
  isBlockValid,
  validateBlock,
  stripHtml,
  IMAGE_WIDTH_PRESETS,
  BUTTON_STYLES,
  COMPONENT_REGISTRY,
  DRAFT_STORAGE_KEY
} from "models/email_document"
import { renderPreviewBlock } from "models/email_preview_renderer"
import {
  loadLibrary,
  saveLibrary,
  createDesignEntry,
  updateDesignEntry,
  findDesignEntry,
  validateDesignName,
  getCurrentDesignId,
  setCurrentDesignId,
  consumeSkipRecoveryPrompt,
  documentsMatch
} from "models/design_library"
import { collectExportIssues, buildExportFilename, generateExportHtml } from "models/email_export"

// Drives the builder workspace: the component palette, the live canvas,
// block selection, reordering, removal, and content editing, on top of the
// document lifecycle (create, persist, recover) introduced in an earlier
// milestone — plus the live desktop/phone preview surface, the saved
// design library (save/update/save status), and standalone HTML export
// introduced since.
//
// Export always operates on `this.document` — the exact same in-memory
// object that drives the live preview — so the downloaded file can never
// diverge from what the user just previewed on screen.
const PREVIEW_WIDTHS = { desktop: "640px", phone: "375px" }
const PREVIEW_MODE_STORAGE_KEY = "emailforge.previewMode.v1"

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
    "removeConfirmButton",
    "previewFrame",
    "previewList",
    "previewEmptyState",
    "previewStatus",
    "previewStatusPill",
    "previewModeButton",
    "saveStatus",
    "saveAsButton",
    "saveButtonLabel",
    "saveModal",
    "saveModalTitle",
    "saveNameInput",
    "saveNameError",
    "exportModal",
    "exportIssuesList",
    "exportGuidanceModal",
    "exportGuidanceFilename",
    "toast"
  ]

  connect() {
    this.pendingDraft = null
    this.selectedBlockId = null
    this.pendingRemoveId = null
    this.previewMode = this.readPreviewMode()
    this.linkedDesignId = getCurrentDesignId()
    this.saveModalMode = "update" // "update" | "new"
    const stored = this.readDraft()

    if (isValidDocument(stored) && consumeSkipRecoveryPrompt()) {
      // A design was just explicitly loaded from the library — show it
      // immediately rather than asking to "recover" an unsaved draft.
      this.document = stored
      this.selectedBlockId = this.document.blocks[0]?.id ?? null
      this.persist()
      this.render()
    } else if (isValidDocument(stored)) {
      this.pendingDraft = stored
      this.document = createBlankDocument()
      this.render()
      this.openRecoveryModal()
    } else {
      this.linkedDesignId = null
      setCurrentDesignId(null)
      this.document = createBlankDocument()
      this.persist()
      this.render()
    }
  }

  disconnect() {
    window.clearTimeout(this.previewSyncTimeout)
    window.clearTimeout(this.toastTimeout)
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
    this.linkedDesignId = null
    setCurrentDesignId(null)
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

  // -- content editing --------------------------------------------------
  //
  // The single write-path for every editable field: reads the field/value
  // off the control that fired the event, merges it into the block via the
  // document model's updateBlockProps (the model's own single write-path),
  // then persists and refreshes only the small, affected pieces of the DOM
  // (this block's canvas summary, its inline field error, and the preview)
  // rather than a full re-render — so the field the user is actively
  // typing in never loses focus or cursor position mid-keystroke.

  updateBlockField(event) {
    const target = event.currentTarget
    const blockId = target.dataset.blockId
    const field = target.dataset.field
    if (!blockId || !field) return

    let value = target.value
    if (field === "width") {
      value = Number(value)
    } else if (field === "content") {
      value = `<p>${escapeHtml(value).replace(/\n/g, "<br>")}</p>`
    }

    const block = updateBlockProps(this.document, blockId, { [field]: value })
    if (!block) return

    this.persist()
    this.refreshBlockSummary(blockId)
    this.refreshFieldError(blockId, field)
    this.renderPreview(this.document.blocks)
    this.renderSaveStatus()
  }

  refreshBlockSummary(blockId) {
    const block = this.document.blocks.find((b) => b.id === blockId)
    const row = this.hasCanvasListTarget ? this.canvasListTarget.querySelector(`[data-block-id="${blockId}"]`) : null
    if (!block || !row) return

    const oldSummary = row.querySelector("[data-role='block-summary']")
    if (oldSummary) oldSummary.replaceWith(this.buildBlockPreview(block))
  }

  refreshFieldError(blockId, field) {
    const row = this.hasCanvasListTarget ? this.canvasListTarget.querySelector(`[data-block-id="${blockId}"]`) : null
    if (!row) return

    const block = this.document.blocks.find((b) => b.id === blockId)
    if (!block) return

    const errors = validateBlock(block)
    const errorEl = row.querySelector(`[data-field-error="${field}"]`)
    const inputEl = row.querySelector(`[data-field-input="${field}"]`)
    if (errorEl) errorEl.textContent = errors[field] || ""
    if (inputEl) {
      inputEl.classList.toggle("border-red-300", !!errors[field])
      inputEl.classList.toggle("border-gray-300", !errors[field])
    }
  }

  // -- preview -------------------------------------------------------------

  setPreviewMode(event) {
    const mode = event.currentTarget.dataset.previewMode
    if (mode !== "desktop" && mode !== "phone") return
    if (mode === this.previewMode) return

    this.previewMode = mode
    this.writePreviewMode(mode)
    this.renderPreview(this.document.blocks)
  }

  readPreviewMode() {
    try {
      const stored = window.localStorage.getItem(PREVIEW_MODE_STORAGE_KEY)
      return stored === "phone" ? "phone" : "desktop"
    } catch (error) {
      return "desktop"
    }
  }

  writePreviewMode(mode) {
    try {
      window.localStorage.setItem(PREVIEW_MODE_STORAGE_KEY, mode)
    } catch (error) {
      // Non-fatal — the preview mode simply won't survive a reload.
    }
  }

  renderPreview(blocks) {
    this.updatePreviewModeButtons()
    this.updatePreviewFrameSize()
    this.flashPreviewSync()

    if (this.hasPreviewEmptyStateTarget) {
      this.previewEmptyStateTarget.classList.toggle("hidden", blocks.length > 0)
    }

    if (this.hasPreviewListTarget) {
      this.previewListTarget.innerHTML = ""
      blocks.forEach((block) => {
        this.previewListTarget.appendChild(renderPreviewBlock(block))
      })
    }

    if (this.hasPreviewStatusTarget) {
      const invalidCount = blocks.filter((block) => !isBlockValid(block)).length

      if (blocks.length === 0) {
        this.previewStatusTarget.textContent = ""
      } else if (invalidCount > 0) {
        this.previewStatusTarget.textContent = invalidCount === 1
          ? "1 block needs attention before this email is ready to send."
          : `${invalidCount} blocks need attention before this email is ready to send.`
      } else {
        this.previewStatusTarget.textContent = "Looking good — every block is ready to send."
      }
    }
  }

  updatePreviewModeButtons() {
    if (!this.hasPreviewModeButtonTarget) return
    this.previewModeButtonTargets.forEach((button) => {
      const isActive = button.dataset.previewMode === this.previewMode
      button.setAttribute("aria-pressed", String(isActive))
      button.classList.toggle("bg-white", isActive)
      button.classList.toggle("shadow-sm", isActive)
      button.classList.toggle("text-gray-900", isActive)
      button.classList.toggle("text-gray-500", !isActive)
    })
  }

  updatePreviewFrameSize() {
    if (!this.hasPreviewFrameTarget) return
    this.previewFrameTarget.style.width = PREVIEW_WIDTHS[this.previewMode]
    this.previewFrameTarget.dataset.previewMode = this.previewMode
  }

  // Brief, non-blocking indicator that the preview just re-rendered in
  // response to a document change — reassurance that the preview is live,
  // without a real async delay to wait for.
  flashPreviewSync() {
    if (!this.hasPreviewStatusPillTarget) return
    window.clearTimeout(this.previewSyncTimeout)
    const pill = this.previewStatusPillTarget
    pill.textContent = "Updating…"
    pill.classList.remove("text-green-600")
    pill.classList.add("text-amber-600")
    this.previewSyncTimeout = window.setTimeout(() => {
      pill.textContent = "Live"
      pill.classList.remove("text-amber-600")
      pill.classList.add("text-green-600")
    }, 300)
  }

  // -- saved design library --------------------------------------------
  //
  // The builder never talks to localStorage directly for library data —
  // all reads/writes go through models/design_library.js so the same
  // validation/uniqueness/error-handling rules apply here and on the
  // library screen.

  openSaveModal() {
    const library = this.currentLibrary()
    const linked = this.linkedDesignId ? findDesignEntry(library.designs, this.linkedDesignId) : null

    this.saveModalMode = linked ? "update" : "new"
    const defaultName = linked ? linked.name : this.document.metadata.name

    if (this.hasSaveModalTitleTarget) {
      this.saveModalTitleTarget.textContent = linked ? "Update saved design" : "Save this design"
    }
    if (this.hasSaveNameInputTarget) {
      this.saveNameInputTarget.value = defaultName === "Untitled Email" ? "" : defaultName
    }
    if (this.hasSaveNameErrorTarget) this.saveNameErrorTarget.textContent = ""

    this.openModal("saveModal")
    if (this.hasSaveNameInputTarget) this.saveNameInputTarget.focus()
  }

  openSaveAsNewModal() {
    this.saveModalMode = "new"
    if (this.hasSaveModalTitleTarget) this.saveModalTitleTarget.textContent = "Save as a new design"
    if (this.hasSaveNameInputTarget) this.saveNameInputTarget.value = ""
    if (this.hasSaveNameErrorTarget) this.saveNameErrorTarget.textContent = ""
    this.openModal("saveModal")
    if (this.hasSaveNameInputTarget) this.saveNameInputTarget.focus()
  }

  cancelSave() {
    this.closeModal("saveModal")
  }

  confirmSave(event) {
    if (event) event.preventDefault()
    const name = this.hasSaveNameInputTarget ? this.saveNameInputTarget.value : ""
    const library = this.currentLibrary()
    const excludeId = this.saveModalMode === "update" ? this.linkedDesignId : null

    const error = validateDesignName(library.designs, name, excludeId)
    if (error) {
      if (this.hasSaveNameErrorTarget) this.saveNameErrorTarget.textContent = error
      return
    }

    this.document.metadata.name = name.trim()
    const linked = this.saveModalMode === "update" ? findDesignEntry(library.designs, this.linkedDesignId) : null

    let result
    if (linked) {
      result = updateDesignEntry(library.designs, linked.id, { name: name.trim(), document: this.document })
    } else {
      result = createDesignEntry(library.designs, name.trim(), this.document)
    }

    const persistResult = saveLibrary(result.designs)
    if (!persistResult.ok) {
      if (this.hasSaveNameErrorTarget) this.saveNameErrorTarget.textContent = persistResult.error
      return
    }

    this.linkedDesignId = result.entry.id
    setCurrentDesignId(result.entry.id)
    this.persist()
    this.closeModal("saveModal")
    this.render()
    this.showToast(linked ? "Design updated in your library." : `Saved “${name.trim()}” to your library.`)
  }

  currentLibrary() {
    const result = loadLibrary()
    if (result.error) this.showToast(result.error)
    return result
  }

  renderSaveStatus() {
    if (this.hasDocTitleTarget) this.docTitleTarget.textContent = this.document.metadata.name

    const library = loadLibrary()
    const linked = this.linkedDesignId ? findDesignEntry(library.designs, this.linkedDesignId) : null

    if (this.hasSaveAsButtonTarget) {
      this.saveAsButtonTarget.classList.toggle("hidden", !linked)
    }
    if (this.hasSaveButtonLabelTarget) {
      this.saveButtonLabelTarget.textContent = linked ? "Update design" : "Save design"
    }

    if (!this.hasSaveStatusTarget) return

    if (this.linkedDesignId && !linked) {
      this.saveStatusTarget.textContent = "This saved design was removed from your library — save again to add it back."
      this.saveStatusTarget.className = "text-xs font-medium text-amber-600"
      return
    }

    if (!linked) {
      this.saveStatusTarget.textContent = "Not saved to your library yet"
      this.saveStatusTarget.className = "text-xs text-gray-500"
      return
    }

    if (documentsMatch(this.document, linked.document)) {
      this.saveStatusTarget.textContent = `Saved as “${linked.name}”`
      this.saveStatusTarget.className = "text-xs font-medium text-green-600"
    } else {
      this.saveStatusTarget.textContent = `Unsaved changes to “${linked.name}”`
      this.saveStatusTarget.className = "text-xs font-medium text-amber-600"
    }
  }

  // -- HTML export -----------------------------------------------------
  //
  // Export always reads from `this.document` — the exact same object the
  // live preview renders from moment to moment — so there is no separate
  // "export state" that could drift from what's on screen. Validation
  // reuses the very same validateBlock() rules the canvas/preview already
  // surface, so a block that shows a warning badge in the preview is the
  // same block that will block export here.

  requestExport() {
    const issues = collectExportIssues(this.document)

    if (this.document.blocks.length === 0) {
      this.showToast("Add at least one block before exporting your email.")
      return
    }

    if (issues.length > 0) {
      this.renderExportIssues(issues)
      this.openModal("exportModal")
      return
    }

    this.performExport()
  }

  renderExportIssues(issues) {
    if (!this.hasExportIssuesListTarget) return
    const list = this.exportIssuesListTarget
    list.innerHTML = ""

    issues.forEach((issue) => {
      const item = document.createElement("li")
      item.className = "rounded-md border border-amber-200 bg-amber-50 px-3 py-2"

      const heading = document.createElement("button")
      heading.type = "button"
      heading.className = "text-left text-sm font-semibold text-amber-900 underline decoration-amber-400 underline-offset-2 hover:text-amber-700"
      heading.textContent = `${COMPONENT_REGISTRY[issue.type]?.label ?? issue.type} block (position ${issue.index + 1})`
      heading.dataset.action = "click->editor#jumpToIssue"
      heading.dataset.blockId = issue.blockId
      item.appendChild(heading)

      const messages = document.createElement("ul")
      messages.className = "mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-800"
      Object.values(issue.errors).forEach((message) => {
        const messageItem = document.createElement("li")
        messageItem.textContent = message
        messages.appendChild(messageItem)
      })
      item.appendChild(messages)

      list.appendChild(item)
    })
  }

  jumpToIssue(event) {
    const blockId = event.currentTarget.dataset.blockId
    if (!blockId) return
    this.selectedBlockId = blockId
    this.closeModal("exportModal")
    this.render()

    const row = this.hasCanvasListTarget ? this.canvasListTarget.querySelector(`[data-block-id="${blockId}"]`) : null
    if (row) row.scrollIntoView({ behavior: "smooth", block: "center" })
  }

  closeExportModal() {
    this.closeModal("exportModal")
  }

  performExport() {
    const html = generateExportHtml(this.document)
    const filename = buildExportFilename(this.document)

    const blob = new Blob([html], { type: "text/html" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)

    this.openExportGuidance(filename)
  }

  openExportGuidance(filename) {
    if (this.hasExportGuidanceFilenameTarget) this.exportGuidanceFilenameTarget.textContent = filename
    if (this.hasExportGuidanceModalTarget) {
      this.openModal("exportGuidanceModal")
    } else {
      this.showToast(`Downloaded “${filename}”. Upload it to your email platform to send it — EmailForge doesn't send emails directly.`, 6000)
    }
  }

  closeExportGuidance() {
    this.closeModal("exportGuidanceModal")
  }

  // -- toast notifications -------------------------------------------------

  showToast(message, duration = 3500) {
    if (!this.hasToastTarget) return
    window.clearTimeout(this.toastTimeout)
    this.toastTarget.textContent = message
    this.toastTarget.classList.remove("hidden", "opacity-0")
    this.toastTimeout = window.setTimeout(() => {
      this.toastTarget.classList.add("hidden")
    }, duration)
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

  // -- generic modal helpers ------------------------------------------------

  openModal(targetName) {
    const el = this[`${targetName}Target`]
    if (el) el.classList.remove("hidden")
  }

  closeModal(targetName) {
    const el = this[`${targetName}Target`]
    if (el) el.classList.add("hidden")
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

    this.renderPreview(blocks)
    this.renderSaveStatus()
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
      row.appendChild(this.buildBlockEditor(block))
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
    outer.dataset.role = "block-summary"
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

  // -- inline content editor (shown for the selected block only) --------
  //
  // Field values are written straight into the document model on every
  // input, then only the preview + this block's own summary/error text are
  // refreshed (see updateBlockField) — the editor's own inputs are never
  // rebuilt mid-edit, so focus and cursor position survive every keystroke.

  buildBlockEditor(block) {
    const errors = validateBlock(block)
    const wrap = document.createElement("div")
    wrap.className = "mt-3 space-y-3 rounded-lg border border-gray-200 bg-white p-3"
    wrap.dataset.role = "block-editor"
    // Interacting with fields must never bubble up to the row's own
    // click->editor#selectBlock handler, or every click/focus into a field
    // would trigger a full re-render and blow away the user's focus.
    wrap.addEventListener("click", (event) => event.stopPropagation())

    const heading = document.createElement("p")
    heading.className = "text-[11px] font-semibold uppercase tracking-wide text-gray-400"
    heading.textContent = "Edit content"
    wrap.appendChild(heading)

    if (block.type === "image") {
      wrap.appendChild(this.buildTextField({ label: "Image URL", field: "src", value: block.props.src, blockId: block.id, placeholder: "https://example.com/photo.jpg", error: errors.src }))
      wrap.appendChild(this.buildTextField({ label: "Alt text", field: "alt", value: block.props.alt, blockId: block.id, placeholder: "Describe the image", error: errors.alt }))
      wrap.appendChild(this.buildSelectField({
        label: "Width", field: "width", value: String(block.props.width), blockId: block.id,
        options: IMAGE_WIDTH_PRESETS.map((preset) => ({ value: String(preset.value), label: preset.label }))
      }))
    } else if (block.type === "text") {
      wrap.appendChild(this.buildTextareaField({ label: "Text content", field: "content", value: stripHtml(block.props.content), blockId: block.id, placeholder: "Write your message…", error: errors.content }))
    } else if (block.type === "button") {
      wrap.appendChild(this.buildTextField({ label: "Button label", field: "label", value: block.props.label, blockId: block.id, placeholder: "Shop now", error: errors.label }))
      wrap.appendChild(this.buildTextField({ label: "Link", field: "href", value: block.props.href, blockId: block.id, placeholder: "https://example.com", error: errors.href }))
      wrap.appendChild(this.buildSelectField({
        label: "Style", field: "style", value: block.props.style, blockId: block.id,
        options: BUTTON_STYLES.map((style) => ({ value: style.value, label: style.label }))
      }))
    }

    return wrap
  }

  buildFieldLabel(labelText, field, blockId) {
    const label = document.createElement("label")
    label.className = "mb-1 block text-xs font-medium text-gray-700"
    label.textContent = labelText
    label.htmlFor = `field-${field}-${blockId}`
    return label
  }

  buildFieldError(field) {
    const error = document.createElement("p")
    error.className = "mt-1 text-xs text-red-600"
    error.dataset.fieldError = field
    return error
  }

  buildTextField({ label, field, value, blockId, placeholder, error }) {
    const container = document.createElement("div")
    container.appendChild(this.buildFieldLabel(label, field, blockId))

    const input = document.createElement("input")
    input.type = "text"
    input.id = `field-${field}-${blockId}`
    input.value = value ?? ""
    input.placeholder = placeholder ?? ""
    input.dataset.blockId = blockId
    input.dataset.field = field
    input.dataset.fieldInput = field
    input.dataset.action = "input->editor#updateBlockField"
    input.className = `w-full rounded-md border px-2.5 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 ${error ? "border-red-300" : "border-gray-300"}`

    container.appendChild(input)

    const errorEl = this.buildFieldError(field)
    errorEl.textContent = error || ""
    container.appendChild(errorEl)

    return container
  }

  buildTextareaField({ label, field, value, blockId, placeholder, error }) {
    const container = document.createElement("div")
    container.appendChild(this.buildFieldLabel(label, field, blockId))

    const textarea = document.createElement("textarea")
    textarea.id = `field-${field}-${blockId}`
    textarea.rows = 3
    textarea.value = value ?? ""
    textarea.placeholder = placeholder ?? ""
    textarea.dataset.blockId = blockId
    textarea.dataset.field = field
    textarea.dataset.fieldInput = field
    textarea.dataset.action = "input->editor#updateBlockField"
    textarea.className = `w-full rounded-md border px-2.5 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 ${error ? "border-red-300" : "border-gray-300"}`

    container.appendChild(textarea)

    const errorEl = this.buildFieldError(field)
    errorEl.textContent = error || ""
    container.appendChild(errorEl)

    return container
  }

  buildSelectField({ label, field, value, blockId, options }) {
    const container = document.createElement("div")
    container.appendChild(this.buildFieldLabel(label, field, blockId))

    const select = document.createElement("select")
    select.id = `field-${field}-${blockId}`
    select.dataset.blockId = blockId
    select.dataset.field = field
    select.dataset.fieldInput = field
    select.dataset.action = "change->editor#updateBlockField"
    select.className = "w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"

    options.forEach((option) => {
      const optionEl = document.createElement("option")
      optionEl.value = option.value
      optionEl.textContent = option.label
      optionEl.selected = option.value === value
      select.appendChild(optionEl)
    })

    container.appendChild(select)
    return container
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
