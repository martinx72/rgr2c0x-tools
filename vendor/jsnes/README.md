# JSNES browser bundle

This directory contains the unmodified JSNES 2.1.0 browser distribution used
by the optional NROM live demo.

- Upstream: https://github.com/bfirsh/jsnes
- Distribution: `jsnes@2.1.0/dist/jsnes.min.js`
- License: Apache License 2.0; see `LICENSE` in this directory.
- SHA-256: `84946f0dae4bcf3b2dfebe84ad3bfeb1dbcb413bd9b1a69e1f45910a95fd7b41`

RGR-specific ROM validation, controls, and 512-color palette injection are
implemented separately in `../../nes-live-demo.js`; the vendored JSNES file is
not modified.
