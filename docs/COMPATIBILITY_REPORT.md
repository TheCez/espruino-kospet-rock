# Isolated BangleApps execution report

Generated against pinned BangleApps `9ba777b` on 2026-11-13 by
`npm run compat-report`. Each entry was metadata-parsed, transpiled, packaged,
then dependency-expanded and initialized in the constrained compatibility VM; it received a simulated
touch, swipe and LCD power cycle, and produced a 240×280 PPM screenshot under
ignored `out/compatibility/`. `passed` means no synchronous exception or
unknown module during that simulation—not target or physical-watch proof.

The environment blocks Bubblewrap user/network namespaces, so this is a
restricted Node VM with no Node globals, disabled generated code/Wasm, timeout
and no executed timers. It is not represented as an OS-security sandbox.

| App | Result | First diagnostic / missing module | Commands |
| --- | --- | --- | ---: |
| 2047pp | failed | `h is not defined` | 0 |
| 2ofthemclk | passed | none | 6 |
| 3dclock | passed | none | 6 |
| 7chname | passed | none | 4 |
| 7x7dotsclock | passed | none | 253 |
| 8ball | degraded | `textinput` | 1 |
| 90sclk | degraded | `widget_utils` | 35 |
| 93dub | passed | none | 17 |
| a_clock_timer | passed | none | 55 |
| a_dndtoggle | passed | none | 0 |
| a_speech_timer | passed | none | 43 |
| about | passed | none | 4 |
| ac_ac | degraded | external Clockwork URL | 0 |
| accelgraph | passed | none | 1 |
| accellog | passed | none | 0 |
| accelrec | passed | none | 0 |
| accelsender | passed | none | 0 |
| aclock | passed | none | 197 |
| acmaze | passed | none | 0 |
| activityreminder | passed | none | 8 |
| advcasio | degraded | `widget_utils` | 43 |
| agenda | passed | none | 0 |
| agpsdata | passed | none | 12 |
| ahrm | failed | generated code prohibited | 1 |
| aiclock | failed | `itm.on is not a function` | 0 |
| airqualityci | passed | none | 0 |
| alarm | failed | null-object settings assumption | 0 |
| alarmqm | passed | none | 0 |
| altimeter | passed | none | 4 |
| alyxclock | passed | none | 958 |
| analogquadclk | failed | `itm.on is not a function` | 6 |
| andark | degraded | `widget_utils` | 180 |
| android | passed | none | 1 |
| angles | failed | touch state assumption | 1 |
| antonclk | passed | none | 3 |
| antonclkplus | passed | none | 9 |
| apphist | passed | none | 0 |
| approxclock | failed | `idTimeout is not defined` | 15 |
| approxclockplus | passed | none | 4 |
| aptsciclk | passed | none | 11 |
| ashadyclock | passed | none | 6 |
| astral | passed | none | 8 |
| astrocalc | degraded | `suncalc` | 0 |
| astroid | passed | none | 1 |
| ateatimer | failed | object coercion gap | 0 |
| authentiwatch | degraded | `crypto` | 2 |
| autoreset | passed | none | 0 |
| aviatorclk | passed | none | 9 |
| avwx | passed | none | 0 |
| awairmonitor | passed | none | 75 |

Summary: 35 passed, 7 degraded, 8 failed. The next compatibility priorities are
real widget lifecycle/`widget_utils`, clock-info event emitters, scheduler
defaults and virtual timer progression. Generated code remains prohibited in the
constrained VM, and external/network modules remain intentionally unavailable.
