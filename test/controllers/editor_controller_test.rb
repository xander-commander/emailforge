require "test_helper"

class EditorControllerTest < ActionDispatch::IntegrationTest
  test "builder page renders the workspace shell" do
    get builder_path
    assert_response :success

    assert_select "title", /EmailForge/
    assert_select "h1", /Untitled Email/
    assert_select "div[data-controller=?]", "editor"

    # Blank-document next-action prompt (no block library/canvas UI yet)
    assert_select "*", text: /Start building your email/
    assert_select "button[data-block-type]", 0

    # Draft recovery dialog is present but hidden until a draft is found
    assert_select "div.hidden[data-editor-target=?]", "recoveryModal"
  end

  test "app shell links to builder and saved designs" do
    get builder_path
    assert_response :success

    assert_select "nav a[href=?]", builder_path, text: "Builder"
    assert_select "nav a[href=?]", designs_path, text: "Saved Designs"
  end
end
