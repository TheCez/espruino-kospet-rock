# Bangle.js 2 API matrix

Status is evidence-based as of 2026-11-13. “Compile-tested” is not a claim of
hardware operation.

| API area | C16 Open status | Evidence / behaviour |
| --- | --- | --- |
| `Bangle.on/removeListener/emit` | Native and compatible | Upstream Bangle wrapper is compiled; host EventEmitter tests cover adapter dispatch. |
| `setUI`, `showLauncher`, `showClock`, `load` | Native/host partial | Upstream supplies core Bangle methods; C16 embeds a fallback launcher and three faces. Host lifecycle model is tested; target interaction remains unverified. |
| LCD power, lock, timeout, brightness | Native/host partial | Native Bangle wrapper compiled; host semantics tested. Electrical backlight/LCD sleep is not hardware-tested. |
| `buzz`, `beep` | C16 translation | The boot module overrides both with D6 active-low haptics and Promise completion; it does not expose a speaker. |
| haptic patterns / notification / alarm / touch | C16 translation | Active-low D6 controller follows Jeffmer’s Rock code, bounds segments to 5 seconds, supports cancellation and disables PWM pending electrical evidence. Compile- and host-tested only. |
| `getBattery`, `isCharging` | Native/partial | Upstream ADC/active-low charge implementations compile using D30/D8. Divider calibration is unknown. |
| touch / swipe | Native C CST816S + host mapping | CST816S compiled with Jeffmer pins. Jeffmer source documents tap and four gestures; no drag is synthesized. |
| `getAccel`, `getStepCount`, `getHealthStatus` | C16 module compile-tested | `C16Compat` reuses Jeffmer SC7A20/LIS3DH-compatible register sequence after a read probe. Sensor identity and units require hardware validation. |
| GPS / pressure / compass | Safe unavailable/mock | Native C16 module returns `false`/`null`; host opt-in providers preserve power state and deterministic event/read shapes, labelled `simulated`. |
| HRM | Hardware unavailable; host simulation | Native HRM remains explicitly disabled pending HRS/HX3603 identity. Host simulation provides powered state and deterministic `{bpm, confidence, simulated}` events only. |
| `Graphics` primitives / buffers | Native broad; host simulator expanded | Upstream Graphics is compiled. A RAM-bounded `C16RGB565` direct backend is also compiled; default `g` remains RGB444 palette buffered. Simulator supports common shapes, fonts, themes, buffers, clip/image metric command capture and antialiased polygon command capture. Pixel-accurate AA/image decoding is not yet simulated. |
| `Storage`, `require`, timers, BLE/NRF | Native broad; installer partial | Espruino provides native APIs. Host packaging/execution now recursively deploys catalogue dependencies before an app and supports basic Storage handles (`read`, `readLine`, `write`, `getLength`, `erase`) plus a deterministic `NRF.getAddress`. Target-side deployment, real widget loading and full NRF fields remain outstanding. |

## Jeffmer audit

`apps/main/main.js` supplies a JS `wOS` facade: LCD timeout/power, brightness,
charger event, buttons, Bangle aliasing, Storage-backed settings, launcher and
the Rock hardware pins. `lcd-buf.js` uses `lcd_spi_buf` at 32 MHz with ST7789
RGB565 (`COLMOD=0x05`) and Y offset 24. `cst816s.js` emits only touch,
directional swipe and long-touch from interrupt reads. `accel.js` and
`accel_step.js` configure address `0x18` using a SC7A20/LIS3DH-compatible
sequence and optionally feed `E.stepCount`. `setui.js` supplies clock,
left/right, up/down and touch UI modes through watches/gesture handlers.

Those are working-source evidence supplied by the user, not validation of this
new native binary. The C16 default backend uses a 4-bit framebuffer and RGB444
transfer. Its separately selected `C16RGB565` direct backend uses RGB565, but
it is not framebuffer-synchronised with default `g` and has not been tested on
the panel.
