require "test_helper"

class PagesControllerTest < ActionDispatch::IntegrationTest
  test "home page renders marketing content" do
    get root_path
    assert_response :success

    assert_select "h1", /No Coding Required/
    assert_select "a[href=?]", builder_path, text: /Start Building/
    assert_select "#workflow"
    assert_select "#features"
    assert_select "#pricing"
    assert_select "footer"

    assert_match "$0", response.body
    assert_match "No credit card required", response.body
  end

  test "home page explains desktop and phone preview benefits" do
    get root_path
    assert_response :success

    assert_select "#device-preview" do
      assert_select "h2", /Preview on Every Device/
      # Explains cross-device rendering value in plain language
      assert_select "p", /Emails look different on desktop, tablet, and mobile/
      assert_select "li", /Desktop Preview/
      assert_select "li", /Mobile Preview/
      assert_select "li", /See exactly how your email will appear to every recipient|Test how your email looks on phones/
    end
  end

  test "home page explains saved design reuse benefit" do
    get root_path
    assert_response :success

    assert_select "#save-designs" do
      assert_select "h2", /Save Your Designs/
      # Explains the core value: no rebuilding from scratch
      assert_select "p", /Don.t start from scratch every time/
      assert_select "li", /Duplicate & Modify/
      assert_select "li", /reuse and customize saved designs/i
    end

    assert_select "#pricing li", /Save Designs.*Store and reuse your email layouts/
  end

  test "builder placeholder page renders" do
    get builder_path
    assert_response :success
    assert_select "h1", /EmailForge/
  end
end
