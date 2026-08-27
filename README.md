# Retro Game Restore RGR2C0X Tools

This repository provides official browser tools and ROM utilities for the
RGR2C0X FPGA PPU. It is developed and maintained on behalf of Retro Game
Restore.

## Open the web tool

**[Launch the RGR2C0X Palette Programmer ROM Builder](https://martinx72.github.io/rgr2c0x-tools/)**

No installation is required. Use the hosted page directly in a modern web
browser.

This repository currently contains the **Palette Programmer ROM Builder**.
It creates an NES ROM that writes a selected 512-color palette to either user
palette slot #2 or #3 on the RGR2C0X board's external serial flash.

> This is not a general-purpose NES palette patcher. The generated programmer
> ROM uses hardware features unique to the RGR2C0X and cannot program other
> FPGA PPU boards.

## Quick start

```text
Choose a palette -> Preview it -> Download the ROM -> Run it on the console
        -> Choose #2 or #3 -> Press A -> Press B -> Wait for COMPLETE
        -> Power OFF -> Power ON -> Select the palette with the board DIP SW
```

### 1. Build the Palette Programmer ROM

Open the [hosted GitHub Pages tool](https://martinx72.github.io/rgr2c0x-tools/).

1. Under **Start with a palette**, choose a built-in preset, or import a custom
   palette file.
2. Check the **512-color table** and preview tabs. Click a color in the table if
   you want to edit its RGB333 value.
3. Optionally enter an **Embedded palette name**. It may contain up to 16
   characters: `A-Z`, `0-9`, spaces, and `-`.
4. Click **Download programmer ROM**. The downloaded file is
   `rgr-ppu-palette-programmer.nes`.

The base Programmer ROM is included in the page. You do not need cc65 or any
other compiler.

### 2. Program the RGR2C0X board

Run the downloaded `.nes` file on the target NES/Famicom using a flash
cartridge or a compatible physical NROM cartridge.

1. Confirm that the palette name shown on screen is the one you intend to
   program.
2. Use **Left/Right** to choose destination **#2** or **#3**.
3. Press **A** to confirm the destination.
4. Press **B** for the final confirmation and to begin programming.
5. Do not remove power while `UNLOCK`, `WRITE`, or `VERIFY` is in progress.
6. Wait until the screen displays `PROGRAM COMPLETE !!!`.
7. Turn the console **completely off**, then turn it on again. Reset alone is
   not sufficient.
8. Select the palette used for display with the **DIP switch on the RGR2C0X
   PPU board**. Refer to the board manual for the switch setting.

## Important limits

- Palette slots #0 and #1 are stored internally in the FPGA and cannot be
  changed by this tool.
- The ROM choices #2 and #3 select the **programming destination only**. They do
  not change the board's active display palette.
- The newly programmed colors are loaded from serial flash only during a full
  power-on cycle.
- The colors shown by the Programmer ROM before that power cycle may still come
  from the previously active palette.
- The embedded name and its CRC are checked by the Programmer ROM before the
  name is displayed.
- This repository currently provides only the Palette Programmer. A Software
  DIP utility is not included in this version.

## Palette files

Built-in choices include 2C02, 2C07, 2C03, 2C05-99, all four RP2C04 variants,
Kitrinx34, Kitrinx34 High Saturation, Kitrinx (USA), and Kitrinx (Japanese).

Custom imports may contain either 64 or 512 colors in one of these formats:

- raw RGB888 (`192` bytes for 64 colors or `1536` bytes for 512 colors);
- JASC-PAL text with exactly 64 or 512 entries;
- GIMP GPL text with exactly 64 or 512 entries.

Because `.pal` is not one universal file format, the tool checks the file
contents instead of trusting its extension. A 64-color import can generate the
seven emphasis banks from the bundled 2C02 model or repeat the same colors in
all eight banks.

## Preview and live demo

- **512-color table** displays and edits all eight emphasis banks.
- **Analysis & proof** provides color swatches, a proof image, RGB phase and
  sRGB chromaticity views, and PNG export.
- **Palette live demo** runs a user-selected, uncompressed `.nes` file with the
  current palette through the bundled JSNES emulator. Emulator compatibility
  varies by mapper and game; this preview does not replace testing on the real
  RGR2C0X board.

All custom palette and game files stay inside the browser and are not uploaded
to a server.

## Credits and third-party components

- 2C02 and 2C07 reference data: [NESdev PPU palettes](https://www.nesdev.org/wiki/PPU_palettes)
- RP2C04 and related reference files: [MiSTer NES palette collection](https://github.com/MiSTer-devel/NES_MiSTer/tree/master/Palette)
- Kitrinx34, Kitrinx34 High Saturation, Kitrinx (USA), and Kitrinx (Japanese):
  Kitrinx
- Browser NES emulation: [JSNES 2.1.0](https://github.com/bfirsh/jsnes),
  distributed under the Apache License 2.0; see
  [`vendor/jsnes/LICENSE`](vendor/jsnes/LICENSE)

The Programmer ROM binary is included for use with this tool. Its C source and
the private hardware unlock implementation are not part of this public package.

## Copyright and usage

Copyright © 2026 Retro Game Restore. All rights reserved.

Unless otherwise noted, no license is granted to copy, modify, redistribute,
or create derivative works from the original RGR2C0X code, assets, or
Programmer ROM binary.

Permission is granted to access and use the hosted tool and to download and use
the generated Programmer ROM with RGR2C0X hardware.

Third-party components and palette data remain subject to their respective
licenses, permissions, and attribution requirements.
