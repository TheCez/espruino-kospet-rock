Read AGENTS.md completely, then docs/BOOT.md. Espruino has moved on, and moving our patches to it didn't work by itself.

out/problem.log shows the conflict or the failed check; out/report.md shows what upstream changed in files we patch. The working folder
firmware/build/rebase is in the state the failure left: possibly in the middle of a rebase.

Repair it with the smallest change, following "Upstream update, step by step" in AGENTS.md. You are done when tools/check_all.sh ends with CHECK_OK
and `python3 tools/guard.py HEAD firmware/patches` with GUARD_OK, and the repair has the tests it needs, or when only a human can decide. In both cases write out/agent-report.md.
Don't commit in this repository and don't push. Nobody can answer questions.
