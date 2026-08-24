// Renders email blocks for the live preview surface.
//
// This intentionally mirrors what a recipient would actually see (using the
// same sanitized HTML and inline button styles the document model already
// defines) rather than the lightweight text summaries used in the canvas's
// own block rows (see editor_controller#buildBlockPreview). Keeping this in
// its own module means later export work can reuse the same rendering
// rules without touching the editor controller.
import { sanitizeHtml, buttonStyleFor, validateBlock } from "models/email_document"

export function renderPreviewBlock(block) {
  const wrapper = document.createElement("div")
  wrapper.className = "relative"
  wrapper.dataset.previewBlockId = block.id

  const errors = validateBlock(block)
  const hasErrors = Object.keys(errors).length > 0

  wrapper.appendChild(buildPreviewContent(block, errors))

  if (hasErrors) {
    const badge = document.createElement("span")
    badge.className = "absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white shadow ring-2 ring-white"
    badge.title = "This block is missing content and won't look right when sent"
    badge.setAttribute("aria-label", "This block needs attention")
    badge.innerHTML = `<svg class="h-3 w-3" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.72-1.36 3.486 0l6.516 11.59c.75 1.334-.213 2.987-1.743 2.987H3.484c-1.53 0-2.493-1.653-1.743-2.987l6.516-11.59zM11 14a1 1 0 10-2 0 1 1 0 002 0zm-1-7a1 1 0 00-1 1v3a1 1 0 002 0V8a1 1 0 00-1-1z" clip-rule="evenodd" /></svg>`
    wrapper.appendChild(badge)
  }

  return wrapper
}

function buildPreviewContent(block, errors) {
  switch (block.type) {
    case "image":
      return renderImage(block, errors)
    case "text":
      return renderText(block)
    case "button":
      return renderButton(block, errors)
    default:
      return document.createElement("div")
  }
}

function renderImage(block, errors) {
  const cell = document.createElement("div")
  cell.className = "py-2 text-center"

  const src = (block.props.src || "").trim()
  const width = block.props.width || 100

  if (!src || errors.src) {
    cell.appendChild(imagePlaceholder(width, "Image not available yet"))
    return cell
  }

  const img = document.createElement("img")
  img.src = src
  img.alt = block.props.alt || ""
  img.style.width = `${width}%`
  img.className = "mx-auto block max-w-full rounded-md"
  img.addEventListener("error", () => {
    if (img.isConnected) img.replaceWith(imagePlaceholder(width, "Image couldn't be loaded"))
  }, { once: true })
  cell.appendChild(img)
  return cell
}

// text-gray-500 (rather than the lighter -400) keeps this placeholder copy
// readable at small sizes against the white/near-white canvas backgrounds
// it sits on (WCAG AA contrast for normal-weight text).
function imagePlaceholder(width, message) {
  const placeholder = document.createElement("div")
  placeholder.className = "mx-auto flex items-center justify-center rounded-md border border-dashed border-gray-300 bg-gray-50 py-10 text-xs font-medium text-gray-500"
  placeholder.style.width = `${Math.max(width, 40)}%`
  placeholder.textContent = message
  return placeholder
}

function renderText(block) {
  const wrap = document.createElement("div")
  wrap.className = "px-1 py-2 text-[15px] leading-relaxed text-gray-800 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_p:last-child]:mb-0"
  const html = sanitizeHtml(block.props.content).trim()
  wrap.innerHTML = html || `<p class="italic text-gray-500">Empty text block</p>`
  return wrap
}

function renderButton(block, errors) {
  const wrap = document.createElement("div")
  wrap.className = "py-3 text-center"

  const label = (block.props.label || "").trim() || "Button"
  const href = (block.props.href || "").trim()

  const link = document.createElement("a")
  link.textContent = label
  link.href = href || "#"
  link.setAttribute("style", buttonStyleFor(block.props.style))
  link.setAttribute("tabindex", "-1")
  if (errors.href) link.setAttribute("aria-disabled", "true")
  link.addEventListener("click", (event) => event.preventDefault())

  wrap.appendChild(link)
  return wrap
}
