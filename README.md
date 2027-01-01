# Espruino for the Kospet Rock

[Espruino](https://www.espruino.com) for the Kospet Rock (Hopofit C16, nRF52840), with a layer that runs many
[Bangle.js 2](https://banglejs.com) apps on its larger colour screen. Only what is added lives here; upstream Espruino is fetched at a pinned commit.
Inside the firmware it is called *C16 Open*.

> Unofficial. Not made, endorsed or supported by Espruino (Pur3 Ltd), Kospet or Hopofit; the names only say what this works with. Please don't ask
> Espruino for support. Flashing can make a watch unusable: at your own risk. Heart rate is for hobby use, not medical.

**[How to install](https://github.com/TheCez/rock-releases#install)**: in the releases repository, with all downloads.

## What works

Colour display, touch and swipes, both buttons, vibration, raise to wake, steps, heart rate with a history, battery, Bluetooth console and Web IDE,
Gadgetbridge (notifications, calls, music), the Bangle.js App Loader and many of its apps, scaled to the screen; switching with PebbleOS. `npm run compat-report`
tries 50 of them in the simulator. There is no GPS, compass or barometer in this watch.

## What we changed in Espruino

Patches, in `firmware/patches`; the header of each says why and how it was checked:

| Patch | Change |
| --- | --- |
| 0001 | ST7789 display without a screen buffer in RAM, which leaves room for 12,000 variables |
| 0002 | The Rock's touch (CST816S), motion (SC7A20), battery and display in the `Bangle` object |
| 0003 | Watchdog starts first; holding both buttons always restarts |
| 0004, 0005 | Notes where a start stopped, for finding errors without a debugger; what a small test firmware taught us |
| 0006, 0015 | Display at 32 MHz with strong pins; its SPI unit off while idle, which saves battery |
| 0007 | Long press restarts; errors are kept for reading later |
| 0009 | Touch, motion and heart rate share one bus without disturbing each other |
| 0010, 0013 | Heart rate in the health history; hooks for the sensor |
| 0011 | Bangle.js 2 functions that upstream builds only for its own watches (strokes and others) |
| 0012 | Quick swipes aren't taken for taps |
| 0014 | Slower idle phone link, which saves battery |
| 0016 | Storage ends at 2 MiB, so that PebbleOS can live behind it |

Added files: `firmware/board/C16.py` (pins and options), `firmware/native` (HRS3603 heart rate driver and estimator, in C), `firmware/runtime` (scaling
of 176x176 apps, launcher, widgets, settings, battery curve, tests on the watch). Never part of a build: a bootloader, a SoftDevice, or anything that
writes the chip's settings (UICR).

On the computer: `src`, `tests` and `tools` hold an app converter, a simulator with the real Espruino graphics engine, and 119 tests.

## How it is kept up to date

`references/REVISIONS.tsv` names the Espruino commit the patches were made for.

```
 twice a month            conflict or failed check?
 newest Espruino ──▶ git moves the patches ──▶ Copilot repairs them (AGENTS.md) ──▶ guard ──▶ build + checks ──▶ beta in rock-releases
                                └──────────────── no: no AI used ───────────────────┘   └─ start-up code touched, too large, a check failed:
                                                                                            stop, open an issue, a human decides
```

- **Guard** (`tools/guard.py`, rules in `boot/guard.txt`): start-up code and features can't change unseen.
- **Checks** (`tools/check_all.sh`): tests; watchdog before clock and no UICR access in the finished file; storage limit; sizes; signature; the switch
  program on an emulated chip.
- Copilot adds a test when a repair changes how our code works. Tests can only be added, never weakened.
- Copilot has no write access and can't release; its patches are checked and built again on a clean machine.
- Nothing new for the Rock upstream: no build, and no update in the app. Versions are Espruino's own
  (`2v29.655`) and, once we fix something ourselves, our maintenance
  number behind it: `2v29.655.002`. An unchanged firmware keeps its version.
- Two branches: **beta** has the newest patches, **main** those tried on a watch. Automatic updates go onto beta and come out as a beta build.
- After trying it on a watch, run [**Release** in rock-releases](https://github.com/TheCez/rock-releases/actions/workflows/release.yml): it makes that build the latest. Then run
  **Actions → Merge what was released** here, which merges it into main. Own changes go onto beta too.

### Automation: set up once

| Secret of this repository | What |
| --- | --- |
| `COPILOT_TOKEN` | A [fine-grained token](https://github.com/settings/personal-access-tokens/new) of an account with Copilot, with the account permission "Copilot Requests" and nothing else |
| `RELEASES_KEY` | Deploy key with write access to rock-releases |
| `UPDATER_KEY` | Deploy key with read access to rock-updater; not needed once that is public |

If an update stops for a human: read the issue and the summary of its run, whose file `move` holds the changed patches. Either
fix the patches on beta as `AGENTS.md` describes, or run **Follow upstream** again with "I have read the start-up changes".

## Build it yourself

Linux with Node 24, Python 3 (`pip install cryptography unicorn`) and GCC; the rest is downloaded.

```bash
git clone https://github.com/TheCez/rock-updater
git clone https://github.com/TheCez/espruino-kospet-rock && cd espruino-kospet-rock
npm ci && tools/check_all.sh
```

The update file is `firmware/out/rock_espruino_update.zip`. More: `BUILD.md`, `HARDWARE.md`, `docs/`.

## Credits

[Gordon Williams](https://www.espruino.com) and everyone behind Espruino and the Bangle.js apps. [jeffmer](https://github.com/jeffmer/WatchApps), whose
Rock firmware and apps showed how the display and sensors work. [fanoush](https://github.com/fanoush/ds-d6) for pins, bootloader and notes.
[Kaoron](https://gitlab.com/ddelemeny/watchapps) for watch apps. [atc1441](https://github.com/atc1441/DaFlasherFiles) for DaFlasher, which opened these
watches.

The heart rate driver was written after studying how the watch's original firmware behaves, to make the hardware work with other software. No original
firmware is included.

## Licence

MPL-2.0, see `LICENSE`; other people's code and notices in `THIRD_PARTY.md` and `firmware/NOTICES.txt`.
