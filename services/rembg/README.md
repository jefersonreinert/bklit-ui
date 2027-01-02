# rembg

Background removal ("Remover fundo") for the photos, on the bar's PC.
`server.mjs` listens on 127.0.0.1:7010 and runs `cut.mjs` once per picture.

`vendor/` is not in git. To rebuild it:

- `vendor/isnet-general-use.onnx`: from the rembg project's GitHub release
  `v0.0.0` (md5 `fc16ebd8b0c10d971d3513d564d01e29`)
- `vendor/node_modules/onnxruntime-node` and `onnxruntime-common` 1.31.1: the
  npm packages, unpacked (only `bin/**/win32/x64` is needed)
- `vendor/key.txt`: any long random text, the same as `REMBG_KEY` in Convex
  (`REMBG_URL` is `http://127.0.0.1:7010/remove`)
