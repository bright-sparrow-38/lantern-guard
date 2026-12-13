<!-- makefun badge line goes here -->

# Lantern Guard

A complete, original turn-based tactics game for the desktop browser: four
lantern-carrying guards hold a rift-lit border against shadow creatures on a
12x9 grid, across a three-map campaign with grades and upgrades.

Play it by serving `game/` with any static file server, or run `node serve.ts`
and open the local page it prints. No network access is needed; every file the
game loads lives under `game/`.

Hand the entry in with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`,
which copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` there with the vendored make.fun library.
