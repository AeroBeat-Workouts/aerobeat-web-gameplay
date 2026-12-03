# Shared Boxing target-height helper

Status: SDK slice complete; integration remains Assembly-owned.

## Authority and ownership

This bounded SDK slice implements the approved comparison plan at `../.vr-height-dec3/.plans/2026-12-03-vr-boxing-infinite-comparison.md`, shared tier geometry step. Parent owns Bead `aerobeat-web-assembly-hjsk.1`; this worker does not claim or close it. Baseline: detached `10b294c1784e412fa922813da5f52f4c01ee797f`. Push destination: `qa/boxing-compare-geometry-dec3` in gameplay.

## Completed work

- Export `boxingTargetHeightWorldY(placement, family, tuning)` from the package root and collision module. For integer cells 0..11, return shoulder Y plus family offset plus `(1 - floor(placement / 4)) * (tierSpacingWorldUnits ?? 0)`. Invalid/missing placement means middle tier. Callers supply validated tuning.
- Extend the existing strict live setter with optional finite spacing in 0..1, preserving all mandatory keys, five exact offsets, descriptor validation and atomic rejection. Omission/zero retains flattened heights; no tuning retains historical row reach.
- Route the coordinator's shared punch/guard/knee target centre through the helper. No renderer, converter, schema, framework, settings UI, calibration or floor edits.
- Extend `scripts/validate-boxing-collider-scoring.js`: all 12 cells and five families at helper boundary; real coordinator target centres and both edges for all punch/guard rows; both valid bottom-row knee cells; omitted-spacing flattening; invalid placement and strict invalid-tuning rejection without replacing accepted tuning.
- Document the additive API and integration boundary in README.

## Validation

Passed `node scripts/validate-boxing-collider-scoring.js`, `npm run check`, `npm test` (unit and public integration), and `git diff --check`. Final suite includes the added knee cases. No build script exists in this SDK package; its package export is source JavaScript, loaded by these checks. No browser, remote host, install, publish, dependency mutation or node_modules changes were performed.

The isolated worktree has no node_modules. Existing dependencies were read from `../aerobeat-web-gameplay` using a process-local Node resolution hook, not copied or linked. Reproduce from this worktree:

```bash
HOOK=$(printf %s "import{registerHooks}from'node:module';registerHooks({resolve(s,c,n){return n(s,s.startsWith('@aerobeat/')?{...c,parentURL:'file:///home/derrick/.dsh/projects/aerobeat/aerobeat-web-gameplay/src/index.js'}:c)}})" | base64 -w0)
export NODE_OPTIONS="--import=data:text/javascript;base64,$HOOK"
node scripts/validate-boxing-collider-scoring.js
npm run check
npm test
git diff --check
```

Source-boundary evidence only; screenshots are not applicable to this SDK slice. Assembly owns the next check: import the helper for renderer/aftermath, compose the actual player and verify rendered/judged positions and Quest comparison. Physical Quest acceptance remains outside this assignment. No new gaps or follow-ups beyond that existing integration boundary were found.
