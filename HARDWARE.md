# The watch's hardware

Kospet Rock (also named C16): nRF52840, 256 KB RAM, 1 MB internal flash, 8 MB external flash. Everything below runs on a real watch, with the
pins of `firmware/board/C16.py`. Many of them were found by [fanoush](https://github.com/fanoush/ds-d6) and
[jeffmer](https://github.com/jeffmer/WatchApps).

| Part | Connection |
| --- | --- |
| Display, ST7789, 240x280, 24 lines offset | SCK D45, MOSI D44, DC D47, CS D3, reset D2, backlight D12 |
| Touch, CST816S | I2C 0x15 on D14 (SCL) and D15 (SDA), interrupt D32, reset D39 |
| Motion, SC7A20 | I2C 0x18 on the same wires, interrupt D16 |
| Heart rate, HRS3603 | I2C 0x44 on the same wires, power D7. Only switched on if its ID reads 0x23 |
| Buttons | Upper D26, lower D46, pressed = high |
| Vibration motor | D6, on = low. On and off only, never PWM |
| Battery | Voltage D30, charging D8 = low |
| External flash | CS D17, SCK D19, IO0 to IO3 D20 to D23 |

There is no 32 kHz crystal, GPS, compass, barometer, microphone or speaker, and no reset button. The installed SoftDevice is S140 6.0.0.
