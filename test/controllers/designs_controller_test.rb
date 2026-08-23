require "test_helper"

class DesignsControllerTest < ActionDispatch::IntegrationTest
  test "saved designs stub renders an empty state" do
    get designs_path
    assert_response :success

    assert_select "h1", /No saved designs yet/
    assert_select "a[href=?]", builder_path, text: /Start a new design/
  end
end
