# Bundled palette assets

These files are loaded by `../index.html` as built-in presets.

- `2C02G_U_wiki.pal` is the 512-color NESdev reference. It is both the
  built-in 2C02 preset and the emphasis model used to expand 64-color palettes.
- `2C07_wiki.pal` is the 512-color NESdev PAL PPU reference generated with
  Pally v0.22.1 using PAL delay-line filtering and color correction. Its eight
  supplied emphasis banks are used directly and are not expanded from 2C02.
- `2C03.pal` is the existing 512-color `pre-worked/2C03_wiki.pal` prepared for
  this FPGA PPU project.
- `2C05-99.pal` is the existing 512-color `pre-worked/2C05-99_t.h` data,
  converted to raw RGB888. It models the Famicom Titler output path rather than
  claiming a different internal PPU LUT.
- The four `2C04-*.pal` files are the 512-color emphasis variants from the
  [MiSTer NES palette collection](https://github.com/MiSTer-devel/NES_MiSTer/tree/master/Palette/Nintendo/NES%20VS%20Arcade%20Palettes).
- The four Kitrinx files are the original 64-color versions from the
  [MiSTer NES palette collection](https://github.com/MiSTer-devel/NES_MiSTer/tree/master/Palette).

The requested palette names were cross-referenced with the
[Famicom color palette list](https://emulation.gametechwiki.com/index.php/Famicom_color_palette).

The Kitrinx source files do not contain emphasis colors. The editor preserves
their 64 base RGB colors and generates the remaining seven banks from the
per-channel RGB333 differences in `2C02G_U_wiki.pal`. The UI labels this
conversion whenever one of those presets is selected.

SHA-256 checksums of the source assets currently bundled:

```text
4e1aad3f53a8385a4028383ef571a969f2255928e4d057fef7a29cb671a77430  2C02G_U_wiki.pal
e08fbfc7dcad81107013289cdbf0369f1cecf375fb8bf5d10b69b94374f6faf3  2C07_wiki.pal
54d083177e822ff81f07472395731ec45b9d09d365f49ecaa232874074b278cf  2C03.pal
bf0c990f54cbfe789c74705f51f812d5ff9f283acd13dd2a6063db5ed5a6d61c  2C05-99.pal
47351dfaa9b0ef9a7f047ee54fd1010296ec802646b948aba0f9cfd304b22ec1  2C04-0001.pal
29190ba6db77ca19de579b5f0d7cba52f042b8778e38f86180e12f4217754a65  2C04-0002.pal
1a316ca5aaa4143d0f44d0658f5ff3e31efa88b117db16ee39711d1f73d2dbf1  2C04-0003.pal
8e46ad2f3e50cb2983da2e6cc6cd68e859fe4b74008d9ee227f460beb0119fdf  2C04-0004.pal
6bb68d1bc7255f0f3ad3edefbedbeed73754126d0f1f7c4b186b8ee3f21a969d  Kitrinx34.pal
65df140de2f36f9c1004737afc6ce0bf18631c590cabe3f001c9c9f296dffca7  Kitrinx34-High-Saturation.pal
f426176a803d4ee7b997b901eea5580351b08021fd23201e7ac1e428b1661cc1  Kitrinx-USA.pal
a4735b92e3338870cf0007f4e06e1ead4f006aa2db18390babe3bb47f80e1aab  Kitrinx-Japanese.pal
```
