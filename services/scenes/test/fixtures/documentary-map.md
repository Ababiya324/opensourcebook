`documentary-map.png` is a synthetic, deterministic test-only raster map, drawn by
`make-documentary-map.mjs` using the existing canvas dependency. It depicts no real
place and contains no source evidence. The grid, river, blocks, bridge and circular
mark give crop and zoom tests distinct landmarks at several scales. The visible
heading identifies it as synthetic. Both files are provided under the repo's MIT
licence. Regenerate from the scenes folder with
`node test/fixtures/make-documentary-map.mjs`.
