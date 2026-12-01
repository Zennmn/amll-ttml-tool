# Sudachi WebAssembly

These bindings build from [sudachi-wasm333 at `60f529a`](https://github.com/Benjas333/sudachi-wasm333/tree/60f529a8ea96428835c8facc350559f562c0e3b2), a fork of Sudachi.rs that can read the SudachiDict V1 format. The bundled code is licensed under Apache 2.0. The separate dictionary and its copyright notices come from the official SudachiDict release.

The patch enables the WebAssembly build with the embedded resource configuration and lets Sudachi take ownership of the dictionary bytes without a second copy in WebAssembly memory.

To regenerate `sudachi.js`, `sudachi.d.ts`, and `sudachi_bg.wasm`, check out the pinned revision, install the Rust `wasm32-unknown-unknown` target and wasm-bindgen CLI 0.2.128, then run from the upstream checkout.

```sh
git apply /path/to/amll-ttml-tool/src/modules/japanese-reading/wasm/sudachi-wasm.patch
CARGO_PROFILE_RELEASE_DEBUG=false CARGO_PROFILE_RELEASE_OPT_LEVEL=s CARGO_PROFILE_RELEASE_LTO=thin \
  cargo build --locked -p sudachi --lib --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir pkg --out-name sudachi \
  target/wasm32-unknown-unknown/release/sudachi.wasm
```
