// Saved Design Library — persistence + CRUD for named, reusable email
// designs. Layered on top of the email document model (app/javascript/
// models/email_document.js) rather than duplicating its shape: each
// library entry simply wraps a full document snapshot with its own
// stable id/name/timestamps so it can be listed, renamed, and deleted
// independently of whatever document is currently open in the builder.
//
// Like the draft (DRAFT_STORAGE_KEY in email_document.js), this lives
// entirely in localStorage — no server, no accounts.

import { isValidDocument } from "models/email_document"

export const LIBRARY_STORAGE_KEY = "emailforge.library.v1"
export const CURRENT_DESIGN_ID_KEY = "emailforge.currentDesignId.v1"
export const SKIP_RECOVERY_PROMPT_KEY = "emailforge.skipRecoveryPrompt.v1"

function generateId() {
  const unique = (typeof crypto !== "undefined" && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `design_${unique}`
}

function isValidEntry(candidate) {
  return !!candidate &&
    typeof candidate === "object" &&
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    isValidDocument(candidate.document)
}

// Reads and validates the saved design library from localStorage.
//
// Returns { designs, error }. `error` is a short, non-technical message
// when storage is unavailable or the stored value is malformed/corrupted;
// in that case `designs` is always a safe empty array so callers never
// have to special-case a broken read — the editor and library screen stay
// stable either way.
export function loadLibrary() {
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY)
    if (!raw) return { designs: [], error: null }

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return { designs: [], error: "Your saved design library looked corrupted, so it was reset. Sorry about that — your builder draft is unaffected." }
    }

    const valid = parsed.filter(isValidEntry)
    const droppedSome = valid.length !== parsed.length
    return {
      designs: valid,
      error: droppedSome ? "Some saved designs couldn't be read and were skipped. The rest of your library is unaffected." : null
    }
  } catch (error) {
    return { designs: [], error: "We couldn't read your saved design library from this browser. Storage may be full, blocked, or unavailable." }
  }
}

// Persists the full library array. Returns { ok, error }.
export function saveLibrary(designs) {
  try {
    window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(designs))
    return { ok: true, error: null }
  } catch (error) {
    return { ok: false, error: "We couldn't save to this browser's storage. It may be full or blocked (e.g. private browsing)." }
  }
}

// Case-insensitive, trimmed name comparison so "Newsletter" and
// "newsletter " are treated as the same name.
export function normalizeName(name) {
  return (name || "").trim()
}

export function isNameTaken(designs, name, excludeId = null) {
  const normalized = normalizeName(name).toLowerCase()
  return designs.some((design) => design.id !== excludeId && design.name.trim().toLowerCase() === normalized)
}

// Validates a candidate name against the non-blank/unique rules. Returns
// an error message string, or null if the name is acceptable.
export function validateDesignName(designs, name, excludeId = null) {
  const trimmed = normalizeName(name)
  if (!trimmed) return "Give your design a name so you can find it again later."
  if (isNameTaken(designs, trimmed, excludeId)) return "You already have a saved design with that name. Choose a different name."
  return null
}

// Creates a brand-new saved design entry from the given name + document
// snapshot. Returns the updated designs array and the new entry.
export function createDesignEntry(designs, name, document) {
  const now = new Date().toISOString()
  const entry = {
    id: generateId(),
    name: normalizeName(name),
    createdAt: now,
    updatedAt: now,
    document
  }
  return { designs: [ ...designs, entry ], entry }
}

// Updates an existing entry's document snapshot (and optionally name) in
// place, refreshing updatedAt — this is the "update saved design" path
// that avoids creating an unwanted duplicate.
export function updateDesignEntry(designs, id, { name, document } = {}) {
  let updated = null
  const next = designs.map((design) => {
    if (design.id !== id) return design
    updated = {
      ...design,
      name: name !== undefined ? normalizeName(name) : design.name,
      document: document !== undefined ? document : design.document,
      updatedAt: new Date().toISOString()
    }
    return updated
  })
  return { designs: next, entry: updated }
}

export function renameDesignEntry(designs, id, name) {
  return updateDesignEntry(designs, id, { name })
}

export function deleteDesignEntry(designs, id) {
  return designs.filter((design) => design.id !== id)
}

export function findDesignEntry(designs, id) {
  return designs.find((design) => design.id === id) || null
}

// -- "currently linked" design tracking --------------------------------
//
// Tracks which saved design (if any) the document open in the builder was
// loaded from / last saved as, so edits can be saved back to the same
// entry instead of always creating a new one, and so the builder can show
// whether the current document matches or has drifted from that entry.

export function getCurrentDesignId() {
  try {
    return window.localStorage.getItem(CURRENT_DESIGN_ID_KEY)
  } catch (error) {
    return null
  }
}

export function setCurrentDesignId(id) {
  try {
    if (id) {
      window.localStorage.setItem(CURRENT_DESIGN_ID_KEY, id)
    } else {
      window.localStorage.removeItem(CURRENT_DESIGN_ID_KEY)
    }
  } catch (error) {
    // Non-fatal — worst case, the next save offers "save as new" instead
    // of "update" for a design that was in fact already linked.
  }
}

// A one-shot flag set right before navigating from the library to the
// builder with a design freshly loaded into the draft slot, so the
// builder shows that design immediately instead of prompting to recover
// an "unsaved" draft.
export function markSkipRecoveryPrompt() {
  try {
    window.sessionStorage.setItem(SKIP_RECOVERY_PROMPT_KEY, "1")
  } catch (error) {
    // Non-fatal — worst case the recovery modal appears once more.
  }
}

export function consumeSkipRecoveryPrompt() {
  try {
    const value = window.sessionStorage.getItem(SKIP_RECOVERY_PROMPT_KEY)
    window.sessionStorage.removeItem(SKIP_RECOVERY_PROMPT_KEY)
    return value === "1"
  } catch (error) {
    return false
  }
}

// A content-only signature used to detect unsaved changes: two documents
// with the same name + blocks are considered "the same design" even if
// timestamps or the document's own internal id differ.
export function documentSignature(document) {
  if (!document) return ""
  return JSON.stringify({ name: document.metadata?.name, blocks: document.blocks })
}

export function documentsMatch(a, b) {
  return documentSignature(a) === documentSignature(b)
}
