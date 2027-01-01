# Upgrading upstream Espruino

By itself: the workflow *Follow upstream* (README, "How it is kept up to date"). By hand: `AGENTS.md`, "The way to work".
`npm run upstream-check -- <commit>` tries another revision without changing anything, and compares sizes.
`bash tools/upstream_graphics_harness.sh` runs upstream's own graphics tests. Never flash a build only because it compiles: `docs/BOOT.md`.
