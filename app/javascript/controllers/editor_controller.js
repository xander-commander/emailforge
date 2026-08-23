import { Controller } from "@hotwired/stimulus"
import {
  createBlankDocument,
  isValidDocument,
  DRAFT_STORAGE_KEY
} from "models/email_document"

// Drives the builder workspace shell: creates a new blank document (or
// recovers a locally persisted draft), and keeps the document synced to
// local storage so an accidental refresh never discards in-progress work.
//
// Adding/editing actual content blocks is out of scope for this milestone —
// this controller only manages the document lifecycle (create, persist,
// recover) around a blank canvas.
export default class extends Controller {
  static targets = [
    "emptyState",
    "docTitle",
    "blockCount",
    "autosaveStatus",
    "recoveryModal",
    "continueButton"
  ]

  connect() {
    this.pendingDraft = null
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
    this.closeRecoveryModal()
    this.persist()
    this.render()
  }

  startNewDesign() {
    this.pendingDraft = null
    this.document = createBlankDocument()
    this.closeRecoveryModal()
    this.persist()
    this.render()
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

  // -- rendering ---------------------------------------------------------

  render() {
    const blocks = this.document.blocks

    if (this.hasDocTitleTarget) this.docTitleTarget.textContent = this.document.metadata.name
    if (this.hasBlockCountTarget) {
      this.blockCountTarget.textContent = blocks.length === 1 ? "1 block" : `${blocks.length} blocks`
    }
    if (this.hasEmptyStateTarget) {
      this.emptyStateTarget.classList.toggle("hidden", blocks.length > 0)
    }
  }
}
