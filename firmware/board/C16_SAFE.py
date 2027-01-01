#!/bin/false
# C16 Safe: minimal bring-up firmware for the Kospet Rock (C16 / MOY-NAX3).
# Same shape as the builds known to boot on this watch: eucWatch EW_ROCK.py (2v14) and Jeffmer's
# 2v10-2v12 ROCK images, i.e. a plain nRF52840 Espruino with SPI-flash Storage, BTN1/BTN2 and no
# Bangle.js native drivers. Everything optional or unverified is left out (see docs/SAFE_FIRMWARE.md).
import pinutils

info = {
  'name': 'C16 Safe (Kospet Rock)',
  'link': ['https://github.com/espruino/Espruino'], 'default_console': 'EV_BLUETOOTH',
  'variables': 12000, 'binary_name': 'espruino_%v_c16_safe.hex',
  'build': {'optimizeflags': '-Os', 'libraries': ['BLUETOOTH', 'GRAPHICS', 'LCD_SPI_UNBUF'],
    # Runs on every init (boot, load(), reset()) before Storage code: watchdog auto-kick from the idle loop
    # (a hung JS loop stops it -> reset), motor off (D6 high: active low), then D7 high (HR/status LEDs off;
    # also the motor enable, safe because D6 is already high; as Jeffmer .boot0; hardware-verified 2026-11-14), dfu().
    # E 'init' fires AFTER Storage boot code (.boot0-3, .bootcde). Old Jeffmer .boot0 calls
    # E.enableWatchdog(20,false), i.e. manual kicking with a 5 s period still locked: re-arm auto-kick there,
    # synchronously, then C16Safe takes the watch over. __c16i stops duplicate handlers after save().
    'jsbootcode': 'E.enableWatchdog(5,true);E.kickWatchdog();D6.set();D7.set();global.dfu=function(){poke32(0x4000051c,1);E.reboot();};if(!global.__c16i){global.__c16i=1;E.on("init",function(){E.enableWatchdog(5,true);E.kickWatchdog();setTimeout(function(){try{require("C16Safe").start();}catch(e){print(e);}},50);});}',
    'makefile': [
    # Recovery: watchdog first in jshInit + BTN1+BTN2 combo stops all kicks (patch 0003).
    'DEFINES += -DC16_EARLY_WATCHDOG -DC16_SAFE',
    # Never touch UICR: skip upstream's REGOUT0 rewrite (Jeffmer/eucWatch Rock images never do it).
    'DEFINES += -DESPR_REGOUT0_1_8V',
    # EXPERIMENT (2026-11-15): SPI1 on SPIM3, the only nRF52840 SPI that runs above 8 MHz (32 MHz = 4x faster
    # display updates). Release 2 looped with SPI3, but it also had other, since-fixed bugs. Anomaly 198 workaround
    # stays off (it writes 0x40000E00 in the SoftDevice-owned POWER/CLOCK block); bench() shows speed and corruption.
    # Known-good fallback without this: firmware/out-safe-known-good/.
    'DEFINES += -DESPR_USE_SPI3',
    # Deliberately absent: ESPR_LSE_ENABLE (no 32 kHz crystal: release a728b78 hung), CONFIG_NFCT_PINS_AS_GPIOS
    # (writes UICR), ESPR_DCDC_ENABLE (LDO always works; DCDC is only an efficiency gain),
    # SPIFLASH_SLEEP_CMD, BANGLEJS and every native sensor driver.
    'DEFINES += -DBLUETOOTH_NAME_PREFIX=\'"C16 Safe"\' -DUSE_FONT_6X8 -DNO_DUMP_HARDWARE_INITIALISATION',
    # Upstream lcd_spi_unbuf.c always compiles its native init table and chunk buffer; these only satisfy
    # that (the native init is never called here: C16Safe.js drives the panel from JS, as Jeffmer does).
    'DEFINES += -DSPISENDMANY_BUFFER_SIZE=2048 -DLCD_CONTROLLER_C16_ST7789',
    'JSMODULESOURCES += C16Safe:libs/js/c16open/C16Safe.js C16Build:libs/js/c16open/C16Build.js',
    # Same DFU contract as the working community Rock packages: S140 6.0.0/6.1.1/6.1.0, hw 52, Espruino key.
    'DFU_SETTINGS=--application-version 0xff --hw-version 52 --sd-req 0xa9,0xb6,0xae',
    'DFU_PRIVATE_KEY=targets/nrf5x_dfu/dfu_private_key.pem', 'NRF_SDK15=1']}
}

chip = {'part': 'NRF52840', 'family': 'NRF52', 'package': 'AQFN73', 'ram': 256, 'flash': 1024,
        'speed': 64, 'usart': 1, 'spi': 1, 'i2c': 1, 'adc': 1, 'dac': 0,
        # S140 6.0.0 = 38 pages, community bootloader at 0xF8000 (8 pages).
        # Storage in the first 2 MiB of the external flash; PebbleOS has the rest (patch 0016).
        'saved_code': {'address': 0x60000000, 'page_size': 4096, 'pages': 512,
                       'flash_available': 1024 - ((38 + 8) * 4)}}

devices = {
  # fanoush pin table: D26 "button, 1=pressed"; D46 "button 2 on Kospet Rock, needs pull down, 1 when pressed".
  'BTN1': {'pin': 'D26', 'pinstate': 'IN_PULLDOWN'}, 'BTN2': {'pin': 'D46', 'pinstate': 'IN_PULLDOWN'},
  # Same pins as EW_ROCK.py / fanoush (HOLD on D23 driven high like RST).
  'SPIFLASH': {'pin_cs': 'D17', 'pin_sck': 'D19', 'pin_mosi': 'D20', 'pin_miso': 'D21',
               'pin_wp': 'D22', 'pin_rst': 'D23', 'size': 4096 * 2048, 'memmap_base': 0x60000000}}

def get_pins():
  pins = pinutils.generate_pins(0, 47)
  # nRF52840 SAADC inputs AIN0..AIN7 = P0.02-P0.05, P0.28-P0.31 (datasheet). Without these analogRead(D30)
  # (battery) returns NaN.
  for i, p in enumerate([2, 3, 4, 5, 28, 29, 30, 31]):
    pinutils.findpin(pins, "PD%d" % p, True)["functions"]["ADC1_IN%d" % i] = 0
  for pin in pins: pin['functions']['3.3'] = 0
  return pins
