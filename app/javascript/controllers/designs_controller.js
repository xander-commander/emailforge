import { Controller } from "@hotwired/stimulus"
import {
  loadLibrary,
  saveLibrary,
  renameDesignEntry,
  deleteDesignEntry,
  validateDesignName,
  setCurrentDesignId,
  markSkipRecoveryPrompt
} from "models/design_library"
import { DRAFT_STORAGE_KEY } from "models/email_document"

// Drives the saved design library screen: listing every design saved from
// the builder, loading one back into the builder, renaming, and deleting
// — all backed by models/design_library.js so the storage rules (naming,
// uniqueness, corruption handling) stay identical to the builder's own
// save/update flow.
export default class extends Controller {
  static targets = [
    "list",
    "emptyState",
    "errorBanner",
    "renameModal",
    "renameInput",
    "renameError",
    "deleteModal",
    "deleteName",
    "toast"
  ]

  static values = { builderPath: String }

  connect() {
    this.pendingRenameId = null
    this.pendingDeleteId = null
    this.render()
  }

  disconnect() {
    window.clearTimeout(this.toastTimeout)
  }

  render() {
    const { designs, error } = loadLibrary()
    this.designs = designs.slice().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))

    if (this.hasErrorBannerTarget) {
      this.errorBannerTarget.textContent = error || ""
      this.errorBannerTarget.classList.toggle("hidden", !error)
    }

    if (this.hasEmptyStateTarget) {
      this.emptyStateTarget.classList.toggle("hidden", this.designs.length > 0)
    }

    if (this.hasListTarget) {
      this.listTarget.innerHTML = ""
      this.listTarget.classList.toggle("hidden", this.designs.length === 0)
      this.designs.forEach((design) => this.listTarget.appendChild(this.buildRow(design)))
    }
  }

  buildRow(design) {
    const row = document.createElement("div")
    row.className = "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3.5 shadow-sm"
    row.dataset.designId = design.id

    const blockCount = design.document?.blocks?.length ?? 0
    const updated = new Date(design.updatedAt)
    const updatedLabel = Number.isNaN(updated.getTime()) ? "" : updated.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })

    const info = document.createElement("div")
    info.className = "min-w-0"
    info.innerHTML = `
      <p class="truncate text-sm font-semibold text-gray-900">${escapeHtml(design.name)}</p>
      <p class="mt-0.5 text-xs text-gray-500">${blockCount === 1 ? "1 block" : `${blockCount} blocks`} &middot; updated ${escapeHtml(updatedLabel)}</p>
    `

    const actions = document.createElement("div")
    actions.className = "flex shrink-0 items-center gap-2"

    const loadBtn = document.createElement("button")
    loadBtn.type = "button"
    loadBtn.className = "inline-flex items-center rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
    loadBtn.textContent = "Load in builder"
    loadBtn.addEventListener("click", () => this.loadDesign(design.id))

    const renameBtn = document.createElement("button")
    renameBtn.type = "button"
    renameBtn.className = "inline-flex items-center rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
    renameBtn.textContent = "Rename"
    renameBtn.addEventListener("click", () => this.openRenameModal(design.id))

    const deleteBtn = document.createElement("button")
    deleteBtn.type = "button"
    deleteBtn.className = "inline-flex items-center rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
    deleteBtn.textContent = "Delete"
    deleteBtn.addEventListener("click", () => this.openDeleteModal(design.id))

    actions.append(loadBtn, renameBtn, deleteBtn)
    row.append(info, actions)
    return row
  }

  // -- load into builder ---------------------------------------------------

  loadDesign(id) {
    const design = this.designs.find((d) => d.id === id)
    if (!design) return

    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(design.document))
    } catch (error) {
      this.showToast("We couldn't load that design — this browser's storage is unavailable.")
      return
    }

    setCurrentDesignId(design.id)
    markSkipRecoveryPrompt()
    window.location.href = this.builderPathValue || "/builder"
  }

  // -- rename ---------------------------------------------------------------

  openRenameModal(id) {
    const design = this.designs.find((d) => d.id === id)
    if (!design) return

    this.pendingRenameId = id
    if (this.hasRenameInputTarget) this.renameInputTarget.value = design.name
    if (this.hasRenameErrorTarget) this.renameErrorTarget.textContent = ""
    this.showModal("renameModal")
    if (this.hasRenameInputTarget) this.renameInputTarget.focus()
  }

  cancelRename() {
    this.pendingRenameId = null
    this.hideModal("renameModal")
  }

  confirmRename(event) {
    if (event) event.preventDefault()
    if (!this.pendingRenameId) return

    const name = this.hasRenameInputTarget ? this.renameInputTarget.value : ""
    const { designs, error: loadError } = loadLibrary()
    if (loadError) {
      if (this.hasRenameErrorTarget) this.renameErrorTarget.textContent = loadError
      return
    }

    const nameError = validateDesignName(designs, name, this.pendingRenameId)
    if (nameError) {
      if (this.hasRenameErrorTarget) this.renameErrorTarget.textContent = nameError
      return
    }

    const { designs: next } = renameDesignEntry(designs, this.pendingRenameId, name.trim())
    const result = saveLibrary(next)
    if (!result.ok) {
      if (this.hasRenameErrorTarget) this.renameErrorTarget.textContent = result.error
      return
    }

    this.pendingRenameId = null
    this.hideModal("renameModal")
    this.render()
    this.showToast("Design renamed.")
  }

  // -- delete (with confirmation) -------------------------------------------

  openDeleteModal(id) {
    const design = this.designs.find((d) => d.id === id)
    if (!design) return

    this.pendingDeleteId = id
    if (this.hasDeleteNameTarget) this.deleteNameTarget.textContent = design.name
    this.showModal("deleteModal")
  }

  cancelDelete() {
    this.pendingDeleteId = null
    this.hideModal("deleteModal")
  }

  confirmDelete() {
    if (!this.pendingDeleteId) return

    const { designs, error: loadError } = loadLibrary()
    if (loadError) {
      this.hideModal("deleteModal")
      this.showToast(loadError)
      return
    }

    const next = deleteDesignEntry(designs, this.pendingDeleteId)
    const result = saveLibrary(next)
    this.pendingDeleteId = null
    this.hideModal("deleteModal")

    if (!result.ok) {
      this.showToast(result.error)
      return
    }

    this.render()
    this.showToast("Design deleted.")
  }

  // -- modal + toast helpers -------------------------------------------------

  showModal(name) {
    const el = this[`${name}Target`]
    if (el) el.classList.remove("hidden")
  }

  hideModal(name) {
    const el = this[`${name}Target`]
    if (el) el.classList.add("hidden")
  }

  showToast(message) {
    if (!this.hasToastTarget) return
    window.clearTimeout(this.toastTimeout)
    this.toastTarget.textContent = message
    this.toastTarget.classList.remove("hidden")
    this.toastTimeout = window.setTimeout(() => this.toastTarget.classList.add("hidden"), 3500)
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
