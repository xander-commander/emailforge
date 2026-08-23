// Canonical email document model + component registry.
//
// This is the single source of truth for what an "email document" looks
// like in EmailForge. It is intentionally framework-agnostic (plain data +
// pure functions) so it can be reused by the editor, future preview/export
// features, and persistence layers without coupling to Stimulus or the DOM.

export const DOCUMENT_VERSION = 1

export const DRAFT_STORAGE_KEY = "emailforge.draft.v1"

// The component registry is the extensible catalog of block types that can
// be assembled into an email. Adding a new block type later only requires
// registering it here with a label and default props.
export const COMPONENT_REGISTRY = {
  image: {
    type: "image",
    label: "Image",
    description: "A photo, product shot, or graphic.",
    defaultProps: {
      src: null,
      alt: "Image placeholder"
    }
  },
  text: {
    type: "text",
    label: "Text",
    description: "A headline, paragraph, or note.",
    defaultProps: {
      content: "Your text goes here…"
    }
  },
  button: {
    type: "button",
    label: "Button",
    description: "A call-to-action link.",
    defaultProps: {
      label: "Click here",
      href: "#"
    }
  }
}

export const BLOCK_TYPES = Object.keys(COMPONENT_REGISTRY)

function generateId(prefix) {
  const unique = (typeof crypto !== "undefined" && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `${prefix}_${unique}`
}

// Creates a brand new, empty email document with useful starting metadata.
export function createBlankDocument(name = "Untitled Email") {
  const now = new Date().toISOString()
  return {
    id: generateId("doc"),
    version: DOCUMENT_VERSION,
    metadata: {
      name,
      createdAt: now,
      updatedAt: now
    },
    blocks: []
  }
}

// Creates a single block instance from the registry with a stable, unique id.
export function createBlock(type) {
  const definition = COMPONENT_REGISTRY[type]
  if (!definition) throw new Error(`Unknown block type: ${type}`)

  return {
    id: generateId("blk"),
    type,
    props: { ...definition.defaultProps }
  }
}

// Appends a new block of the given type to the document and re-derives
// each block's positional `order` so the array index and `order` never
// drift apart.
export function addBlock(doc, type) {
  const block = createBlock(type)
  doc.blocks = reindex([ ...doc.blocks, block ])
  touch(doc)
  return doc
}

// Removes a block by its stable id and re-derives ordering for the rest.
export function removeBlock(doc, blockId) {
  doc.blocks = reindex(doc.blocks.filter((block) => block.id !== blockId))
  touch(doc)
  return doc
}

function reindex(blocks) {
  return blocks.map((block, index) => ({ ...block, order: index }))
}

function touch(doc) {
  doc.metadata.updatedAt = new Date().toISOString()
}

// Minimal structural validation used before trusting a document recovered
// from local storage.
export function isValidDocument(candidate) {
  return !!candidate &&
    typeof candidate === "object" &&
    typeof candidate.id === "string" &&
    Array.isArray(candidate.blocks) &&
    !!candidate.metadata &&
    typeof candidate.metadata.name === "string"
}
