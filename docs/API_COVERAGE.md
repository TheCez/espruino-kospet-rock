# API coverage

| Area | Status | Contract |
| --- | --- | --- |
| `Bangle.on`, touch, swipe | host-tested partial | EventEmitter; CST816S limitation means no fabricated drag stream |
| `Bangle.setGPSPower` | host-tested | returns provider power result; unavailable is `false` |
| `Bangle.setBarometerPower`, `getPressure` | host-tested | mock deterministic; unavailable resolves `null` |
| `g` dimensions/clear/color/rect/string/flip | host-tested partial | command-buffer simulator, not device graphics ABI yet |
| Storage install | host-tested partial | in-memory staging/commit/quarantine only |
| BLE, buttons, battery, accelerometer, LCD, UI | not implemented | require hardware/native runtime integration |
| HRM, compass | unavailable | no false hardware claim |

Source inventory: official Bangle.js 2 board/docs are pinned in `references/espruino` and `references/docs`; first 30 pinned BangleApps metadata files were parsed from `apps/*/metadata.json` at revision `9ba777b8f6c257157c461e5d7b3ef41a5b2a0c24`.
