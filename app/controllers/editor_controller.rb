class EditorController < ApplicationController
  layout "editor"

  # The builder/editor workspace. The document itself (a new blank design,
  # or a locally persisted draft) is created and recovered entirely in the
  # browser — see app/javascript/models/email_document.js and
  # app/javascript/controllers/editor_controller.js.
  def show
  end
end
