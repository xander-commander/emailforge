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
end
