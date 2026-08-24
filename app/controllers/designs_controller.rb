class DesignsController < ApplicationController
  layout "editor"

  # The saved design library lives entirely in the browser (localStorage) —
  # this action only renders the shell; models/design_library.js +
  # controllers/designs_controller.js handle listing, loading, renaming,
  # and deleting designs client-side, matching how the builder's own
  # draft persistence works.
  def index
  end
end
