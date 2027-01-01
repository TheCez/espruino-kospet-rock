#!/bin/false
# C16 Open board target. Pins are code-derived; hardware validation is pending.
import pinutils

info = {
  'name': 'C16 Open (Kospet Rock experimental)',
  'link': ['https://github.com/espruino/Espruino'], 'default_console': 'EV_BLUETOOTH',
  # variables = Bangle.js 2 on the same nRF52840/linker; possible because the 33.6KB framebuffer is gone (direct RGB565).
  'variables': 12000, 'io_buffer_size': 2048, 'binary_name': 'espruino_%v_c16_open.hex',
  # No TERMINAL: with it, a disconnected watch makes the screen terminal the console (all prints drawn on the LCD) and
  # the BLE error handler waits 10 s; the watch reset every 5 s whenever BLE was disconnected (hardware 2026-11-15).
  # C16 Safe, Jeffmer's and fanoush's Rock builds have no terminal and never did; output now goes to BLE or nowhere.
  'build': {'optimizeflags': '-Os', 'libraries': ['BLUETOOTH', 'GRAPHICS', 'LCD_SPI_UNBUF', 'JIT',
    # As BANGLEJS2.py: crypto (require('crypto'), e.g. Authentiwatch), TensorFlow (gesture models)
    'CRYPTO', 'SHA256', 'SHA512', 'AES', 'AES_CCM', 'TENSORFLOW'],
    # jsbootcode runs in jswInit *before* Bangle's init creates g, so defer to E 'init', which runs after
    # all native init and before the loaded app's code. Without an app (empty Storage) show the built-in face.
    # Watchdog feeding (user 2026-11-15: the watch reset every 5 s whenever BLE was disconnected; connected, BLE
    # traffic kept the idle loop busy). Auto-kick from the idle loop plus a 2 s JS interval that wakes it, as
    # Jeffmer/fanoush do (apps calling clearInterval() get it re-armed): a healthy watch never resets; a frozen JS loop or a BTN1+BTN2 / BTN1-10 s hold still does
    # (jshKickWatchDog ignores kicks while those are held, patches 0003/0007).
    # Home clock at power-on comes from a C16 .bootcde (written by C16Compat): Espruino runs .bootcde on power-on and
    # load() but not on reset(), so the App Loader/Gadgetbridge "\x03\x10reset();" before an install leaves an idle
    # prompt as on Bangle.js 2. The old auto-launch here load()ed mid-upload and killed installs; deciding by "is a
    # host connected" hung boot on the logo because Gadgetbridge reconnects during boot (hardware 2026-11-15).
    # nb: only the first boot after flashing, before that file exists, launches from here.
    # pretokenise as the Bangle.js Bootloader's .boot0 sets it (bootupdate.js): app code is stored tokenised, so it
    # loads and runs faster and takes less RAM; C16 never set it (slow app opening, user 2026-11-16).
    # C16HRM (Bangle.setHRMPower on the HRS3603) is installed here, before .boot0: the Health app's boot code asks for
    # the sensor from .boot0 ("always on", or a first measurement), and those calls went to a no-op and were lost when
    # it was installed only at E 'init' (hardware 2026-11-15: continuous heart rate never started).
    # Idle after a host reset() (App Loader install done, it shows "Hold button to reload" or nothing): BTN1 or the
    # host disconnecting loads the clock. Power-on also passes here, but its .bootcde load() clears these at once.
    'jsbootcode': 'global.__c16L=!!global.__FILE__;global.__c16T=getTime();E.setFlags({pretokenise:1});E.enableWatchdog(5,true);try{require("C16HRM").install();}catch(e){}try{global.__c16bas=require("C16Compat").bas();}catch(e){}(function(){var ci=clearInterval,k=function(){return setInterval(function(){E.kickWatchdog();},2000);},id=k();global.clearInterval=function(i){if(i===undefined){ci();id=k();}else if(i!==id)ci(i);};})();global.dfu=function(){poke32(0x4000051c,1);E.reboot();};if(!global.__c16i){global.__c16i=1;E.on("init",function(){var S=require("Storage"),nb=!S.read(".bootcde");require("C16Compat").install();if(nb&&!(global.__FILE__&&S.read(global.__FILE__)))setTimeout(function(){require("C16Launcher").home();},10);else if(!global.__FILE__){NRF.on("disconnect",function(){load();});setWatch(function(){load();},BTN1,{edge:"falling"});}});}', 'makefile': [
    # No CONFIG_NFCT_PINS_AS_GPIOS: it rewrites UICR at boot and D9/D10 are unused on the Rock.
    'DEFINES += -DC16_OPEN_EXPERIMENTAL',
    # Watchdog first in jshInit + BTN1+BTN2 combo stops all kicks (patch 0003). Never rewrite UICR REGOUT0
    # (Jeffmer/eucWatch Rock images never do; upstream would on first boot).
    'DEFINES += -DC16_EARLY_WATCHDOG -DESPR_REGOUT0_1_8V',
    # Boot breadcrumbs in GPREGRET2 (patch 0004); C16 Safe displays them after a failed boot.
    # Breadcrumbs go through the SoftDevice API once it is enabled (patch 0005); never poke32 POWER from JS.
    'DEFINES += -DC16_BOOT_TRACE',
    # DC/DC converter instead of the LDO: about half the CPU and radio current. The board has the inductor: the stock
    # firmware enables it first thing in main(), and our PebbleOS builds run with it on this watch. Upstream's code
    # boots without it if enabling locks up. C16 Safe stays on the LDO.
    'DEFINES += -DESPR_DCDC_ENABLE',
    # Idle phone link: one radio wake-up per 500 ms instead of 200 (patch 0014); traffic still speeds it up to 7.5 ms.
    'DEFINES += -DBLE_DYNAMIC_INTERVAL_LOW_RATE=500',
    # dfu(): GPREGRET=1 + reboot -> DfuTarg (hardware-verified in C16 Safe).
    # NEVER ESPR_LSE_ENABLE: the Rock has no 32kHz crystal (working Jeffmer 2v10 ROCK and fanoush 2v21 Magic3
    # binaries set LFCLKSRC=RC; eucWatch EW_ROCK.py omits it). With it, jshInit spins forever (release a728b78 failure).
    'DEFINES += -DBANGLEJS -DESPR_GRAPHICS_INTERNAL -DESPR_UNICODE_SUPPORT=1 -DESPR_PBF_FONTS',
    # SPI1 on SPIM3 at 32 MHz (hardware-verified in C16 Safe 2026-11-15: cold boot OK, 36 ms per full frame vs
    # ~134 ms on SPIM0 at 8 MHz). Needs, all in patches 0005/0006: panel init at 8 MHz then 32 MHz, init run twice
    # (the first init after power-up stays blank), high-drive SCK/MOSI, and solid fills from a resent 4 KB buffer.
    # Release 2's blank panel with SPI3 was the first-init/32 MHz-init problem, not SPIM3 itself.
    'DEFINES += -DESPR_USE_SPI3',
    # "Espruino ..." so Gadgetbridge's Bangle.js coordinator lists it (it matches Bangle.js|Pixl.js|Puck.js|MDBT42Q|Espruino
    # names only); an honest Espruino name, not a Bangle.js impersonation.
    # HWVERSION 2 = "Bangle.js 2 class" runtime (176x176 apps via C16Smart, touch UI, BTN1). ~80 BangleApps files pick
    # their UI with process.env.HWVERSION==2; without it gbmusic fell back to its Bangle.js 1 three-button layout
    # (hardware 2026-11-15). Only process.env uses it (jswrap_process.c); BOARD stays C16_OPEN, which is what the
    # App Loader checks, so no Bangle.js 2 firmware is ever offered.
    'DEFINES += -DESPR_HWVERSION=2',
    'DEFINES += -DSPIFLASH_SLEEP_CMD -DBLUETOOTH_NAME_PREFIX=\'"Espruino C16"\'',
    'DEFINES += -DUSE_FONT_6X8 -DGRAPHICS_PALETTED_IMAGES -DGRAPHICS_ANTIALIAS -DSPISENDMANY_BUFFER_SIZE=2048',
    'DEFINES += -DNO_DUMP_HARDWARE_INITIALISATION',
    # Everything else from BANGLEJS2.py that is software, not Bangle.js 2 hardware (2026-11-15 parity pass):
    # BLE as Bangle.js 2: MTU 131 (faster App Loader/Gadgetbridge transfers), coded-PHY event length, 2 central links,
    # ANCS (iPhone notifications), private addresses. No LD_APP_RAM_BASE: our SoftDevice gets the linker default 0x57b8,
    # more than Bangle.js 2's 0x3b70 that already covers this set (on S140 6.1.1; the Rock runs 6.0.0).
    'DEFINES += -DNRF_SDH_BLE_GATT_MAX_MTU_SIZE=131 -DNRF_SDH_BLE_GAP_EVENT_LENGTH=6',
    'DEFINES += -DCENTRAL_LINK_COUNT=2 -DNRF_SDH_BLE_CENTRAL_LINK_COUNT=2',
    'ESPR_BLUETOOTH_ANCS=1',
    'DEFINES += -DESPR_BLE_PRIVATE_ADDRESS_SUPPORT',
    'DEFINES += -DESPR_JSVAR_FLASH_BUFFER_SIZE=32 -DAPP_TIMER_OP_QUEUE_SIZE=6 -DESPR_USE_STORAGE_CACHE=32',
    'DEFINES+=-DDUMP_IGNORE_VARIABLES="g\\0"',
    # Unistroke recognition (Bangle.strokes, stroke-gesture apps), as Bangle.js 2
    # Heart rate on the HRS3603: our own driver and estimator (firmware/native, copied there by tools/stage_c16.sh)
    'SOURCES += libs/misc/c16_hrs_alg.c libs/misc/c16_hrs3603.c', 'WRAPPERSOURCES += libs/misc/jswrap_c16hrs.c',
    'SOURCES += libs/misc/unistroke.c', 'WRAPPERSOURCES += libs/misc/jswrap_unistroke.c', 'DEFINES += -DESPR_BANGLE_UNISTROKE=1',
    # Not taken from BANGLEJS2.py, on purpose: ESPR_LSE_ENABLE (no 32 kHz crystal: hung release 1), CONFIG_NFCT_PINS_AS_GPIOS
    # (UICR write), SPIFLASH_READ2X (untested on Rock wiring), TERMINAL (5 s resets), LCD_MEMLCD,
    # VC31 HRM and nmea (Bangle.js 2 hardware), bootloader defines (we never flash one), SWDCON (no SWD use),
    # ESPR_OFFICIAL_BOARD, banglejs2_storage_default (C16 installs its own defaults).
    # Jeffmer ROCK: Vbat = 7.0*analogRead(D30); upstream scales v=4.2*a/FULL, so FULL=4.2/7.0. Tunable at runtime.
    'DEFINES += -DESPR_BATTERY_FULL_VOLTAGE=0.6',
    # E.getBattery() -> native Bangle battery code (as BANGLEJS2.py). Without it E.getBattery() returns 0.
    'DEFINES += -DCUSTOM_GETBATTERY=jswrap_banglejs_getBattery',
    'INCLUDE += -I$(ROOT)/libs/banglejs -I$(ROOT)/libs/misc',
    'WRAPPERSOURCES += libs/banglejs/jswrap_bangle.c libs/graphics/jswrap_font_14.c libs/graphics/jswrap_font_17.c libs/graphics/jswrap_font_22.c libs/graphics/jswrap_font_28.c libs/graphics/jswrap_font_6x15.c libs/graphics/jswrap_font_12x20.c',
    'DEFINES += -DESPR_FONT_14 -DESPR_FONT_17 -DESPR_FONT_22 -DESPR_FONT_28 -DESPR_FONT_6x15 -DESPR_FONT_12x20', 'SOURCES += libs/misc/stepcount.c',
    # Same built-in JS modules as BANGLEJS2.py: Layout and locale. The App Loader skips uploading modules a Bangle.js 2
    # has built in, and the Messages app (notifications, calls) and 64 other apps require("Layout") (2026-11-15).
    'JSMODULESOURCES += libs/js/banglejs/Layout.min.js',
    'JSMODULESOURCES += libs/js/banglejs/locale.min.js C16Compat:libs/js/c16open/C16Compat.js C16Launcher:libs/js/c16open/C16Launcher.js C16GraphicsMode:libs/js/c16open/C16GraphicsMode.js C16Smart:libs/js/c16open/C16Smart.js C16Battery:libs/js/c16open/C16Battery.js C16HWTest:libs/js/c16open/C16HWTest.js C16Apps:libs/js/c16open/C16Apps.js C16Build:libs/js/c16open/C16Build.js C16Widgets:libs/js/c16open/C16Widgets.js C16HRM:libs/js/c16open/C16HRM.js C16CompiledC:libs/js/c16open/C16CompiledC.js',
    # Same DFU contract as the working community Rock/Magic3 packages (Jeffmer 2v10 ROCK, fanoush 2v21 magic3):
    # S140 6.0.0/6.1.1/6.1.0 (0xa9,0xb6,0xae), hw 52, signed with Espruino's default DFU key (verified).
    'DFU_SETTINGS=--application-version 0xff --hw-version 52 --sd-req 0xa9,0xb6,0xae',
    'DFU_PRIVATE_KEY=targets/nrf5x_dfu/dfu_private_key.pem', 'NRF_SDK15=1']}
}

chip = {'part': 'NRF52840', 'family': 'NRF52', 'package': 'AQFN73', 'ram': 256, 'flash': 1024,
        'speed': 64, 'usart': 2, 'spi': 1, 'i2c': 1, 'adc': 1, 'dac': 0,
        # S140 6.0.0 occupies 38 pages; known community bootloader starts at 0xf8000.
        # Storage in the first 2 MiB of the external flash; PebbleOS has the rest (patch 0016).
        'saved_code': {'address': 0x60000000, 'page_size': 4096, 'pages': 512,
                       'flash_available': 1024 - ((38 + 8) * 4)}}

devices = {
  'BTN1': {'pin': 'D26', 'pinstate': 'IN_PULLDOWN'}, 'BTN2': {'pin': 'D46', 'pinstate': 'IN_PULLDOWN'},
  # D6 is an active-low motor line in Jeffmer's proven Rock runtime. It must not
  # use upstream VIBRATE_PIN: that backend assumes active-high hardware.
  # Direct RGB565 via upstream lcd_spi_unbuf (no framebuffer), as Jeffmer's working ROCK runtime.
  'LCD': {'width': 240, 'height': 280, 'bpp': 16, 'controller': 'c16_st7789', 'bitrate': 32000000,
          'spi_device': 'EV_SPI1', 'pin_sck': 'D45', 'pin_mosi': 'D44', 'pin_dc': 'D47',
          'pin_cs': 'D3', 'pin_rst': 'D2', 'pin_bl': 'D12'},
  'TOUCH': {'device': 'CST816S', 'addr': 0x15, 'pin_scl': 'D14', 'pin_sda': 'D15', 'pin_irq': 'D32', 'pin_rst': 'D39'},
  # SC7A20 is LIS3DH-compatible (Jeffmer accel_step.js).
  'ACCEL': {'device': 'SC7A20', 'addr': 0x18, 'pin_int': 'D16', 'pin_scl': 'D14', 'pin_sda': 'D15'},
  'BAT': {'pin_charging': 'D8', 'pin_voltage': 'D30'},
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
