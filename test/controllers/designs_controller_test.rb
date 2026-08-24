require "test_helper"

class DesignsControllerTest < ActionDispatch::IntegrationTest
  test "saved designs page renders the library shell with empty-state guidance" do
    get designs_path
    assert_response :success

    assert_select "div[data-controller=?]", "designs"
    assert_select "h2", /No saved designs yet/
    assert_select "*", text: /Save design/
    assert_select "a[href=?]", builder_path, text: /Start a new design/
  end

  test "renders rename and delete confirmation dialogs (hidden until triggered)" do
    get designs_path
    assert_response :success

    assert_select "div.hidden[data-designs-target=?]", "renameModal"
    assert_select "div.hidden[data-designs-target=?]", "deleteModal"
    assert_select "div[data-designs-target=?]", "list"
  end
end
