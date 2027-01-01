# Third-party code

The project's own code is under the Mozilla Public License 2.0 (`LICENSE`), as is Espruino. `firmware/native/c16_hrs_alg.*` is under
Apache-2.0, as marked. Details and revisions: `docs/PROVENANCE.md`. Libraries inside a built firmware: `firmware/NOTICES.txt`.

| Code | Where | Licence |
| --- | --- | --- |
| Espruino, (c) Gordon Williams, Pur3 Ltd | context lines in `firmware/patches`, `tools/host-espruino` | MPL-2.0 |
| BangleApps widgets, (c) 2019 Gordon Williams, Pur3 Ltd | `firmware/runtime/C16Widgets.js` | MIT (1) |
| BangleApps compiled C: cards, geissclk, libqr, synthwave, timeandlife (isaacphi), warpdrive, waternet (joyrider3774) | `firmware/runtime/C16CompiledC.js` | MIT (1) |
| QRCode, (c) 2017 Richard Moore and Project Nayuki: what cards and libqr compile | `firmware/runtime/C16CompiledC.js` | MIT (2) |
| WatchApps (jeffmer), (c) 2019 Gordon Williams, Pur3 Ltd: ST7789 init sequence, touch and accelerometer registers | `firmware/runtime/C16Safe.js`, `C16Compat.js`, patch 0001 | MIT (1) |
| watchapps (Kaoron), (c) 2023 Damien de Lemeny: heart-rate sensor register values | `firmware/runtime/C16Safe.js` | MIT (1, with that copyright line) |
| EspruinoDocs `ble_hid_controls`, Gordon Williams: HID report map | `firmware/runtime/C16Compat.js` | MIT (1, with "Copyright (c) 2013 Gordon Williams, Pur3 Ltd") |

## (1) MIT

Copyright 2019 Gordon Williams, Pur3 Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## (2) QRCode

The MIT License (MIT)

This library is written and maintained by Richard Moore.
Major parts were derived from Project Nayuki's library.

Copyright (c) 2017 Richard Moore     (https://github.com/ricmoo/QRCode)
Copyright (c) 2017 Project Nayuki    (https://www.nayuki.io/page/qr-code-generator-library)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
