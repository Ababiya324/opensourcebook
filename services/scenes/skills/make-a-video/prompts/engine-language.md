[[transforms]]
Transform behaviors above keep editable parts (kebab/underscore aliases like `do lift-out` work too). Existing destinations/anchors take `enter=none` when a transform reveals them.
[[/transforms]]

[[continuity]]
Start a related scene with `@0 carry move=24` and reuse prior ids so elements keep resolved geometry, color, and position and travel into the next arrangement (`@0 cut` for an unrelated cut; do not combine `carry` and `cut`). Final renders pass each scene's `handoff` automatically; `@N carry` also works within one scene.
[[/continuity]]
