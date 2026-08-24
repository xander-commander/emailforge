// Canonical email document model + component registry.
//
// This is the single source of truth for what an "email document" looks
// like in EmailForge. It is intentionally framework-agnostic (plain data +
// pure functions) so it can be reused by the editor, future preview/export
// features, and persistence layers without coupling to Stimulus or the DOM.

export const DOCUMENT_VERSION = 1

export const DRAFT_STORAGE_KEY = "emailforge.draft.v1"

// Preset display widths for image blocks. Percentages map cleanly onto the
// `width` attribute of a table cell/image in exported table-based email
// HTML, so these are the only options offered to the user.
export const IMAGE_WIDTH_PRESETS = [
  { value: 25, label: "Small (25%)" },
  { value: 50, label: "Medium (50%)" },
  { value: 75, label: "Large (75%)" },
  { value: 100, label: "Full width (100%)" }
]

// Visual emphasis options for button blocks. Each maps to a fixed set of
// inline styles (defined in buttonStyleFor) so the exported HTML never
// depends on an external stylesheet.
export const BUTTON_STYLES = [
  { value: "primary", label: "Primary", description: "Solid, high-contrast — best for your main call to action." },
  { value: "secondary", label: "Secondary", description: "Outlined — for a supporting action." },
  { value: "subtle", label: "Subtle", description: "Low-emphasis text link — for optional or minor actions." }
]

// Inline styles for each button emphasis. Kept table/inline-CSS friendly so
// they survive being pasted into third-party email tools.
export function buttonStyleFor(style) {
  switch (style) {
    case "secondary":
      return "display:inline-block;padding:10px 22px;border-radius:6px;border:2px solid #2563eb;background-color:#ffffff;color:#2563eb;font-weight:600;text-decoration:none;"
    case "subtle":
      return "display:inline-block;padding:10px 22px;border-radius:6px;border:0;background-color:transparent;color:#2563eb;font-weight:600;text-decoration:underline;"
    case "primary":
    default:
      return "display:inline-block;padding:10px 22px;border-radius:6px;border:0;background-color:#2563eb;color:#ffffff;font-weight:600;text-decoration:none;"
  }
}

// The component registry is the extensible catalog of block types that can
// be assembled into an email. Adding a new block type later only requires
// registering it here with a label and default props.
export const COMPONENT_REGISTRY = {
  image: {
    type: "image",
    label: "Image",
    description: "A photo, product shot, or graphic.",
    defaultProps: {
      src: "",
      alt: "",
      width: 100
    }
  },
  text: {
    type: "text",
    label: "Text",
    description: "A headline, paragraph, or note.",
    defaultProps: {
      content: "<p>Your text goes here…</p>"
    }
  },
  button: {
    type: "button",
    label: "Button",
    description: "A call-to-action link.",
    defaultProps: {
      label: "Click here",
      href: "",
      style: "primary"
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
// drift apart. Returns the newly created block alongside the document so
// callers can update selection without re-deriving it.
export function addBlock(doc, type) {
  const block = createBlock(type)
  doc.blocks = reindex([ ...doc.blocks, block ])
  touch(doc)
  return block
}

// Removes a block by its stable id and re-derives ordering for the rest.
export function removeBlock(doc, blockId) {
  doc.blocks = reindex(doc.blocks.filter((block) => block.id !== blockId))
  touch(doc)
  return doc
}

// Moves a block earlier (-1) or later (+1) in the document order. No-ops
// (returns false) if the block is missing or already at that edge, so
// callers can skip re-rendering/persisting when nothing actually changed.
export function moveBlock(doc, blockId, offset) {
  const blocks = doc.blocks
  const index = blocks.findIndex((block) => block.id === blockId)
  if (index === -1) return false

  const targetIndex = index + offset
  if (targetIndex < 0 || targetIndex >= blocks.length) return false

  const next = [ ...blocks ]
  const [moved] = next.splice(index, 1)
  next.splice(targetIndex, 0, moved)

  doc.blocks = reindex(next)
  touch(doc)
  return true
}

// Merges a partial props update into a block by id and touches the
// document's updatedAt timestamp. This is the single write-path used by
// every content-editing control, so the canvas and the document model can
// never drift apart. Returns the updated block, or null if not found.
export function updateBlockProps(doc, blockId, propsPatch) {
  const block = doc.blocks.find((b) => b.id === blockId)
  if (!block) return null

  block.props = { ...block.props, ...propsPatch }
  touch(doc)
  return block
}

function reindex(blocks) {
  return blocks.map((block, index) => ({ ...block, order: index }))
}

function touch(doc) {
  doc.metadata.updatedAt = new Date().toISOString()
}

// Short, human-readable summary of a block's current content, used by the
// canvas to render a lightweight preview without any content-editing UI.
export function describeBlock(block) {
  switch (block.type) {
    case "image":
      return block.props.alt || "Image placeholder"
    case "text":
      return stripHtml(block.props.content) || ""
    case "button":
      return block.props.label || "Button"
    default:
      return ""
  }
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

// -- content validation -----------------------------------------------------
//
// Pure, framework-agnostic validation for each block type's editable
// content. Used by the editor to show inline, actionable error messages —
// written for non-technical users, never raw technical jargon.

const URL_PATTERN = /^(https?:\/\/[^\s]+\.[^\s]{2,}|mailto:[^\s@]+@[^\s@]+\.[^\s@]+|\/[^\s]*|#[^\s]*)$/i

export function isLikelyValidUrl(value) {
  if (!value || typeof value !== "string") return false
  return URL_PATTERN.test(value.trim())
}

export function isLikelyValidImageSrc(value) {
  if (!value || typeof value !== "string") return false
  const trimmed = value.trim()
  // Accept absolute/relative URLs and data URIs — anything else is very
  // unlikely to load as an image in an exported email.
  return URL_PATTERN.test(trimmed) || /^data:image\//i.test(trimmed)
}

// Returns a { field: message } map of validation errors for a block. An
// empty object means the block is fully valid.
export function validateBlock(block) {
  const errors = {}
  if (!block) return errors

  if (block.type === "image") {
    const src = (block.props.src || "").trim()
    if (!src) {
      errors.src = "Add an image URL so this block has something to show."
    } else if (!isLikelyValidImageSrc(src)) {
      errors.src = "That doesn't look like a valid image link. Use a web address starting with https://"
    }
    if (!(block.props.alt || "").trim()) {
      errors.alt = "Add alt text describing the image for readers who can't see it."
    }
  }

  if (block.type === "text") {
    if (!stripHtml(block.props.content).trim()) {
      errors.content = "This text block is empty. Add a headline, paragraph, or note."
    }
  }

  if (block.type === "button") {
    const label = (block.props.label || "").trim()
    const href = (block.props.href || "").trim()
    if (!label) {
      errors.label = "Give your button a short label, like \"Shop now\"."
    }
    if (!href) {
      errors.href = "Add a destination link so people know where the button goes."
    } else if (!isLikelyValidUrl(href)) {
      errors.href = "Use a full web address (https://example.com) or an email link (mailto:you@example.com)."
    }
  }

  return errors
}

export function isBlockValid(block) {
  return Object.keys(validateBlock(block)).length === 0
}

// -- safe text rendering -----------------------------------------------------
//
// Text blocks store lightweight HTML so users get bold/italic/underline/list
// formatting. Because it is user-entered, it must always be passed through
// this allowlist-based sanitizer before being written into the DOM (canvas)
// or into any future exported HTML — never trust it as-is.

const ALLOWED_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "BR", "P", "DIV"])

export function sanitizeHtml(html) {
  if (!html || typeof html !== "string") return ""

  // In non-DOM environments (e.g. server-side/tests), fall back to a
  // conservative tag-stripping regex so this stays a pure, dependency-free
  // function usable anywhere.
  if (typeof document === "undefined") {
    return html
      .replace(/<\/?(?!b>|strong>|i>|em>|u>|ul>|ol>|li>|br|p>|div>)[^>]*>/gi, "")
  }

  const template = document.createElement("template")
  template.innerHTML = html

  const walk = (node) => {
    Array.from(node.childNodes).forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (!ALLOWED_TAGS.has(child.tagName)) {
          // Unwrap disallowed elements (e.g. <script>, <img>, <a>) but keep
          // their text content so nothing important silently disappears.
          while (child.firstChild) node.insertBefore(child.firstChild, child)
          node.removeChild(child)
          walk(node)
          return
        }
        // Strip every attribute — formatting is limited to the allowed
        // tags themselves, never inline styles, classes, or event handlers.
        Array.from(child.attributes).forEach((attr) => child.removeAttribute(attr.name))
        walk(child)
      } else if (child.nodeType !== Node.TEXT_NODE) {
        node.removeChild(child)
      }
    })
  }

  walk(template.content)
  return template.innerHTML
}

export function stripHtml(html) {
  if (!html || typeof html !== "string") return ""
  if (typeof document === "undefined") return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()

  const el = document.createElement("div")
  el.innerHTML = html
  return (el.textContent || "").replace(/\s+/g, " ").trim()
}
