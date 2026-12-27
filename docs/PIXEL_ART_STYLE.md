# Pixel-art style guide

Applies to the campaign world. The water shader is the approved reference and is not changed by these rules.

- **One pixel size.** 1 art pixel = 1.25 world units (`ART_PIXEL_UNITS`, `js/gpu2d/pixelArt.js`). Never scale or rotate one sprite differently from another.
- **Units are finer.** All Stone Age people use pixels half that size (`UNIT_PIXEL_UNITS` 0.625, `js/renderer/civ/pixelPeople.js`), because units are the core of the game. Push them with `fine: true`; the renderer then draws sprites at two pixels per art pixel (`_spriteFineScale`) and keeps everything else on the art grid. Where the screen cannot show it (0.8 zoom on a 1x screen) they are reduced to ordinary art pixels.
- **Draw at game size.** A sprite N world units wide is N / 1.25 px wide. Examples: tile 51 x 26 px, deer about 23 x 20 px, mud hut about 51 px, person about 42 unit px tall (see below), trees 32-51 px tall.
- **Art scale is 2x or 4x** (Settings > Interface): zoom 1.6 / 3.2 shows an art pixel as 2 / 4 screen px. Never 3x or a fraction. 0.8 (1x) and 0.5 (not pixel exact) are overviews.
- **Bigger figure = more art pixels**, never bigger ones (`body` in `gpuAddUnit`).
- **One palette.** `PALETTE` and `RAMPS` in `js/renderer/civ/pixelSprites.js`. 12-32 colours per sprite.
- **Hard edges.** Alpha is 0 or 255. No blur, gradients or soft shadows baked into the sprite.
- **Light** comes from the upper left. People and animals get a 1 px dark outline (`#2b1d16`); plants, trees, deposits and buildings do not.
- **Animation:** 4-8 hand-placed frames, feet on the bottom-centre anchor.

## Where art comes from
- Native pixel art, one module per group in `js/renderer/civ/`: `pixelTrees.js`, `pixelFlora.js`, `pixelCats.js`,
  `pixelFauna.js`, `pixelDeposits.js`; deer, boar, birds and the first plants are in `pixelSprites.js`.
- Converted art (buildings, people): the original is reduced to game size and the palette when first drawn
  (`pixelImage`). This is a stopgap: replace it with art drawn to the rules above.
- Building sites and damaged buildings: fixed stages baked by `pixelBuildingStates.js`.
- Still smooth: text labels, strategic missiles, the drag-select box, fallbacks while a sheet is loading, and everything outside the WebGPU pixel-art campaign.
