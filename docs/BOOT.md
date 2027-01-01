# Start-up: what has gone wrong on real watches

The Rock has no reset button and no debug port. The bootloader at `0xF8000` starts any application at `0x26000` whose checksum is right, and never
starts the watchdog. Each item below hung or blanked a watch once; a check or a rule now stands for it. The whole story of the first one:
`docs/INCIDENT_2026-11-13_RELEASE1.md`.

1. **Clock.** There is no 32 kHz crystal: never `ESPR_LSE_ENABLE`. Waiting for a crystal never ends. The build refuses the flag.
2. **Watchdog first** (patch 0003). It starts before anything that can wait, or a hang has no way out. The build looks at the finished file: the
   watchdog must come before the clock in `main`.
3. **No UICR writes**: no `CONFIG_NFCT_PINS_AS_GPIOS`, no change of the GPIO voltage. The build refuses them in `main`.
4. **Ways out** (patches 0003, 0007). Both buttons together, or one for ten seconds, stop the watchdog being fed: the watch restarts, and releasing
   then enters update mode. Don't feed the watchdog anywhere else.
5. **POWER registers** belong to the SoftDevice once it runs (patch 0005): writing them directly hung the watch.
6. **Display** (patches 0001, 0006). Started twice, at 8 MHz, then 32 MHz with strong pins; otherwise it stays blank after power-on.
7. **No terminal.** With it, the watch restarted every 5 seconds whenever Bluetooth was disconnected.
8. **Shared sensor bus** (patch 0009). Touch, motion and heart rate share two wires: always take the lock.
9. **Storage** ends at 2 MiB (patch 0016), or Espruino erases PebbleOS.
10. **`.bootcde`** starts the clock after power-on; starting it any other way broke app installs or hung on the logo.

## Recovery

Hold POWER (the upper button) about 10 seconds, release when the screen goes dark: update mode (`DfuTarg`). Then Rock Updater or nRF Connect. If
nothing helps: let the battery run empty, hold POWER, connect the charger, and release POWER within two seconds.

## Trying a new build on a watch

Starts and shows a clock; buttons, touch, swipes and raise to wake; app installs from the App Loader; Gadgetbridge connects again, notifications and
music; heart rate; battery level; restart once more; switch to PebbleOS and back. Leave it running overnight before calling it good.
