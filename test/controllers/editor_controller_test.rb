require "test_helper"

class EditorControllerTest < ActionDispatch::IntegrationTest
  test "builder page renders the workspace shell" do
    get builder_path
    assert_response :success

    assert_select "title", /EmailForge/
    assert_select "h1", /Untitled Email/
    assert_select "div[data-controller=?]", "editor"

    # Blank-document next-action prompt for a brand new document
    assert_select "*", text: /Start building your email/

    # Draft recovery dialog is present but hidden until a draft is found
    assert_select "div.hidden[data-editor-target=?]", "recoveryModal"
  end

  test "app shell links to builder and saved designs" do
    get builder_path
    assert_response :success

    assert_select "nav a[href=?]", builder_path, text: "Builder"
    assert_select "nav a[href=?]", designs_path, text: "Saved Designs"
  end

  test "renders the component palette with the core block types" do
    get builder_path
    assert_response :success

    assert_select "button[data-block-type=?]", "image", text: /Image/
    assert_select "button[data-block-type=?]", "text", text: /Text/
    assert_select "button[data-block-type=?]", "button", text: /Button/

    assert_select "button[data-action=?]", "click->editor#addBlockFromPalette", 3
  end

  test "renders the canvas list container and remove confirmation dialog" do
    get builder_path
    assert_response :success

    assert_select "div[data-editor-target=?]", "canvasList"
    assert_select "div.hidden[data-editor-target=?]", "removeModal"
    assert_select "button[data-action=?]", "click->editor#confirmRemoveBlock"
    assert_select "button[data-action=?]", "click->editor#cancelRemoveBlock"
  end

  test "renders the live preview pane with desktop/phone toggle and empty state" do
    get builder_path
    assert_response :success

    # Preview surface exists alongside the editable canvas (not a modal/page)
    assert_select "aside[aria-label=?]", "Live preview"
    assert_select "div[data-editor-target=?]", "previewFrame"
    assert_select "div[data-editor-target=?]", "previewList"
    assert_select "div[data-editor-target=?]", "previewEmptyState"
    assert_select "p[data-editor-target=?]", "previewStatus"

    # Desktop/phone toggle, defaulting to desktop and remembering the choice client-side
    assert_select "button[data-action=?][data-preview-mode=?]", "click->editor#setPreviewMode", "desktop", text: /Desktop/
    assert_select "button[data-action=?][data-preview-mode=?]", "click->editor#setPreviewMode", "phone", text: /Phone/
    assert_select "div[data-editor-target=?][data-preview-mode=?]", "previewFrame", "desktop"

    # Empty state guidance is visible without hiding the rest of the workspace
    assert_select "div[data-editor-target=?]", "canvasList"
    assert_select "*", text: /Nothing to preview yet/
  end

  test "renders save-design controls, save status, and save dialog" do
    get builder_path
    assert_response :success

    assert_select "p[data-editor-target=?]", "saveStatus", text: /Not saved to your library yet/
    assert_select "button[data-action=?]", "click->editor#openSaveModal"
    assert_select "button.hidden[data-editor-target=?]", "saveAsButton"
    assert_select "div.hidden[data-editor-target=?]", "saveModal"
    assert_select "form[data-action=?]", "submit->editor#confirmSave"
    assert_select "input[data-editor-target=?]", "saveNameInput"
  end

  test "renders export controls, blocked-export dialog, and post-export guidance dialog" do
    get builder_path
    assert_response :success

    assert_select "button[data-action=?]", "click->editor#requestExport", text: /Export HTML/

    # Blocked-export dialog lists issues and lets the user jump to the offending block
    assert_select "div.hidden[data-editor-target=?]", "exportModal"
    assert_select "ul[data-editor-target=?]", "exportIssuesList"
    assert_select "button[data-action=?]", "click->editor#closeExportModal"

    # Post-download guidance dialog explains what to do with the file, without
    # implying EmailForge sends the email itself
    assert_select "div.hidden[data-editor-target=?]", "exportGuidanceModal"
    assert_select "*", text: /doesn.t send emails directly/
    assert_select "button[data-action=?]", "click->editor#closeExportGuidance"
  end
end
