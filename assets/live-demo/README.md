# Live-demo monitor bezel

These four lossless WebP files are deterministic crops of the user-provided,
GPT-generated `screenshot/649331b0-73a3-43fe-b3a6-c51739c4c5b4.png` design
reference (1448×1086). They are not independently regenerated artwork.

Crop rectangles use Pillow's `(left, top, right, bottom)` coordinates:

- `bvm-top.webp`: `(20, 20, 1430, 160)`
- `bvm-bottom.webp`: `(20, 925, 1430, 1065)`
- `bvm-left.webp`: `(20, 160, 265, 925)`
- `bvm-right.webp`: `(1190, 160, 1430, 925)`

The web page reassembles these edges around the live NES canvas. The center is
not part of the image, so no tint, glare, scaling filter, or other decoration
changes the palette colors produced by the emulator.

The side columns are intentionally asymmetric. Relative to the 925px source
opening, the left edge is 245px wide and the right edge is 240px wide. Keep
those proportions when scaling; making both columns equal shifts the top and
bottom joins by several rendered pixels.
