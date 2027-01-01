# Hardware evidence

| Component | Evidence | Status |
| --- | --- | --- |
| MCU | Project ground truth: nRF52840 | observed baseline |
| LCD | Jeffmer `lcd-buf.js`: ST7789 init, 240×280, SPI1 D45/D44, DC D47, CS D3, reset D2, BL D12, Rock Y offset 24 | native RGB444 buffered path compiles; Jeffmer RGB565 behavior not yet verified |
| Touch | Jeffmer `cst816s.js`: I2C 0x15, D14/D15, IRQ D32, reset D39; tap/swipe only | native CST816S path compiles; unverified on hardware |
| Accelerometer | Jeffmer `accel.js`: I2C 0x18, IRQ D16 | C16Compat compiles the compatible init/read path after a non-identity probe; unverified |
| Battery/charger/haptic motor | Jeffmer `main.js`: D30 ADC, D8 active-low charge, D6 active-low motor | C16 compatibility module uses bounded D6 on/off only; PWM remains disabled and hardware unverified |
| External flash | Brief says 8 MB | unverified |
| HRM | suspected HRS/HX3603, 0x44, ID 0x23 from unlicensed research reference | blocked; no probe/write |

No interaction with a physical device occurred. The board seed deliberately labels controller/accelerometer drivers unverified; it is not flash-ready.
