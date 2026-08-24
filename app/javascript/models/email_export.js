// Transforms an in-memory email document into a standalone, email-safe HTML
// file suitable for downloading and pasting/uploading into any external
// email-sending platform (Mailchimp, Constant Contact, raw SMTP tools, etc).
//
// This module deliberately does not touch the DOM or Stimulus — it is pure
// data-in/string-out, mirroring the same document model + rendering rules
// already used by the live preview (models/email_preview_renderer.js) so
// exported markup never drifts from what the user previewed on screen.
import { validateBlock, sanitizeHtml, buttonStyleFor, stripHtml } from "models/email_document"

// -- validation ---------------------------------------------------------
//
// Returns a list of { blockId, index, type, errors } for every block that
// has content problems, in document order. An empty array means the
// document is safe to export.
export function collectExportIssues(doc) {
  const issues = []
  ;(doc?.blocks || []).forEach((block, index) => {
    const errors = validateBlock(block)
    if (Object.keys(errors).length > 0) {
      issues.push({ blockId: block.id, index, type: block.type, errors })
    }
  })
  return issues
}

export function canExportDocument(doc) {
  return !!doc && Array.isArray(doc.blocks) && doc.blocks.length > 0 && collectExportIssues(doc).length === 0
}

// -- filename -------------------------------------------------------------

export function buildExportFilename(doc) {
  const rawName = (doc?.metadata?.name || "").trim()
  const base = rawName && rawName.toLowerCase() !== "untitled email" ? rawName : "email-design"

  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "email-design"

  return `${slug}.html`
}

// -- HTML generation --------------------------------------------------------

// Escapes text for safe use inside HTML content/attributes. All
// user-entered strings (alt text, button labels, URLs used as attribute
// values) must pass through this before being written into the exported
// markup, in addition to the allowlist sanitizer already used for rich text
// content.
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

// Only allow href values that already passed block validation (http(s),
// mailto, relative, or anchor links) — anything else (e.g. `javascript:`)
// is neutralized to "#" so exported markup can never carry an unsafe link.
const SAFE_HREF_PATTERN = /^(https?:\/\/|mailto:|\/|#)/i
function safeHref(value) {
  const trimmed = (value || "").trim()
  return SAFE_HREF_PATTERN.test(trimmed) ? escapeHtml(trimmed) : "#"
}

function safeImageSrc(value) {
  const trimmed = (value || "").trim()
  if (/^(https?:\/\/|\/|data:image\/)/i.test(trimmed)) return escapeHtml(trimmed)
  return ""
}

function renderImageRow(block) {
  const width = Number(block.props.width) || 100
  const src = safeImageSrc(block.props.src)
  const alt = escapeHtml(block.props.alt || "")
  if (!src) return ""

  return `
    <tr>
      <td align="center" style="padding:8px 0;">
        <img src="${src}" alt="${alt}" width="${width}%" style="display:block;width:${width}%;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;border-radius:6px;" class="ef-image">
      </td>
    </tr>`
}

function renderTextRow(block) {
  const html = sanitizeHtml(block.props.content).trim()
  if (!html) return ""

  return `
    <tr>
      <td style="padding:8px 24px;font-family:Arial, Helvetica, sans-serif;font-size:15px;line-height:1.6;color:#1f2937;">
        ${html}
      </td>
    </tr>`
}

function renderButtonRow(block) {
  const label = escapeHtml((block.props.label || "").trim() || "Click here")
  const href = safeHref(block.props.href)
  const style = buttonStyleFor(block.props.style)

  return `
    <tr>
      <td align="center" style="padding:16px 24px;">
        <!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${href}" style="height:44px;v-text-anchor:middle;width:220px;" arcsize="12%" fillcolor="#2563eb">
        <w:anchorlock/>
        <center style="color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${label}</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-- -->
        <a href="${href}" target="_blank" rel="noopener noreferrer" style="${style}">${label}</a>
        <!--<![endif]-->
      </td>
    </tr>`
}

function renderBlockRow(block) {
  switch (block.type) {
    case "image": return renderImageRow(block)
    case "text": return renderTextRow(block)
    case "button": return renderButtonRow(block)
    default: return ""
  }
}

// Builds a complete, standalone HTML document. Callers must check
// `canExportDocument(doc)` first — this function does not itself block on
// invalid content, so validation/UX messaging stays in one place (the
// editor controller).
export function generateExportHtml(doc) {
  const title = escapeHtml(doc?.metadata?.name?.trim() || "Email design")
  const rows = (doc?.blocks || []).map(renderBlockRow).filter(Boolean).join("\n")

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light">
<title>${title}</title>
<!--[if mso]>
<noscript>
<xml>
<o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings>
</xml>
</noscript>
<![endif]-->
<style>
  body, table, td { margin:0; padding:0; }
  body { width:100% !important; background-color:#f3f4f6; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  img { -ms-interpolation-mode:bicubic; }
  a { text-decoration:none; }
  .ef-wrapper { width:100%; background-color:#f3f4f6; }
  .ef-container { width:600px; max-width:600px; }
  @media only screen and (max-width:600px) {
    .ef-container { width:100% !important; }
    .ef-image { width:100% !important; }
  }
</style>
</head>
<body class="ef-wrapper" style="margin:0;padding:0;background-color:#f3f4f6;">
  <center class="ef-wrapper" style="width:100%;background-color:#f3f4f6;">
    <!--[if mso]>
    <table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>
    <![endif]-->
    <table role="presentation" class="ef-container" align="center" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;margin:0 auto;">
      <tr>
        <td style="padding:24px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;">
${rows || `<tr><td style="padding:32px;text-align:center;font-family:Arial, Helvetica, sans-serif;color:#9ca3af;">This email has no content yet.</td></tr>`}
          </table>
        </td>
      </tr>
    </table>
    <!--[if mso]>
    </td></tr></table>
    <![endif]-->
  </center>
</body>
</html>`
}
