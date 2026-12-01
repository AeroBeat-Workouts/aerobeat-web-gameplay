// @ts-check
/**
 * Optional real-data check (needs network and AWS read access; not in `npm test`).
 *
 * Runs the chart seam rule over real converted bsgen bundles from S3
 * (`converted/<chartKey>.json.gz` in aerobeat-charts-<account>) and reports, per
 * mode, the share of adjacent difficulty switches (Easy<->Normal<->...<->ExpertPlus,
 * both directions) that find a switch point T at each 8-bar boundary.
 * It also checks the sibling rule the content runtime enforces: one songId and
 * identical song timing (tempo and offset) across the five packages. durationSec
 * is not compared: bsgen derives it per chart, so real siblings differ by 1-2 s.
 *
 *   AWS_PROFILE=aerobeat AWS_REGION=us-east-1 node scripts/chart-seam-real-data.js --count 5
 *   node scripts/chart-seam-real-data.js --dir <folder of .json.gz bundles>
 *
 * Read-only: it lists and downloads objects, never writes to S3.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { findChartSeam, spliceChartEvents } from "../src/index.js";

const run = promisify(execFile);
const ORDER = ["Easy", "Normal", "Hard", "Expert", "ExpertPlus"];
const SECTION_BEATS = 32;
/** @param {string} flag */
const arg = (flag) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : undefined; };

/** @typedef {{centerTimestampMs: number, intervalEndTimestampMs?: number, type: string, eventId: string, chartId: string}} SeamEvent */

/** @param {Record<string, unknown>} chart @param {(beat: number) => number} toMs @returns {SeamEvent[]} */
function eventsOf(chart, toMs) {
  const beats = /** @type {Record<string, unknown>[]} */ (chart.beats);
  return beats.map((beat, index) => ({
    eventId: typeof beat.eventId === "string" ? beat.eventId : `${String(chart.chartId)}:event:${index}`,
    chartId: String(chart.chartId),
    type: String(beat.type),
    centerTimestampMs: toMs(Number(beat.start)),
    ...(beat.end === undefined ? {} : { intervalEndTimestampMs: toMs(Number(beat.end)) })
  }));
}

/** @param {Record<string, unknown>} bundle */
function analyse(bundle) {
  const packages = /** @type {{difficulty: string, package: Record<string, any>}[]} */ (bundle.packages).slice().sort((a, b) => ORDER.indexOf(a.difficulty) - ORDER.indexOf(b.difficulty));
  const first = packages[0].package;
  const timingJson = JSON.stringify(first.song.timing);
  const siblingsOk = packages.every((p) => p.package.songId === first.songId && JSON.stringify(p.package.song.timing) === timingJson);
  const timing = first.song.timing;
  const bpm = Number(timing.tempoSegments[0].bpm);
  const offsetMs = Number(timing.anchorMs ?? 0);
  const toMs = (/** @type {number} */ beat) => offsetMs + (beat * 60000) / bpm;
  /** @type {Record<string, {pairs: number, found: number, slide: number, splicedOk: boolean}>} */
  const result = {};
  for (const [label, pick] of /** @type {[string, (c: Record<string, any>) => boolean][]} */ ([
    ["flow", (c) => c.mode === "flow"],
    ["boxing", (c) => c.mode === "boxing" && c.prototype?.rulesetId === "boxing_collider_v1"],
    ["boxing-knee", (c) => c.mode === "boxing" && c.prototype?.rulesetId === "boxing_collider_knee_v1"]
  ])) {
    const charts = packages.map((p) => p.package.charts.find(pick)).filter(Boolean);
    if (charts.length !== packages.length) continue;
    const mode = label === "flow" ? "flow" : "boxing";
    const lists = charts.map((c) => eventsOf(c, toMs));
    const endMs = Math.max(...lists.flat().map((e) => e.intervalEndTimestampMs ?? e.centerTimestampMs));
    const stats = { pairs: 0, found: 0, slide: 0, splicedOk: true };
    for (let boundaryBeat = SECTION_BEATS; toMs(boundaryBeat) < endMs; boundaryBeat += SECTION_BEATS) {
      for (let i = 0; i + 1 < lists.length; i++) {
        for (const [a, b] of [[i, i + 1], [i + 1, i]]) {
          stats.pairs += 1;
          const seam = findChartSeam({ oldEvents: lists[a], newEvents: lists[b], timing: { bpm, offsetMs }, boundaryBeat, mode });
          if (!seam) continue;
          stats.found += 1;
          stats.slide += seam.slideBeats;
          // Splice sanity: exact old-before + new-from counts, unique IDs.
          const spliced = spliceChartEvents(lists[a], lists[b], seam.switchAtMs);
          const want = lists[a].filter((e) => e.centerTimestampMs < seam.switchAtMs).length + lists[b].filter((e) => e.centerTimestampMs >= seam.switchAtMs).length;
          if (spliced.length !== want || new Set(spliced.map((e) => e.eventId)).size !== spliced.length) stats.splicedOk = false;
        }
      }
    }
    result[label] = stats;
  }
  return { title: String(first.songName ?? first.songId), songId: String(first.songId), bpm, siblingsOk, difficulties: packages.map((p) => p.difficulty), result };
}

async function main() {
  const dir = arg("--dir");
  const count = Number(arg("--count") ?? 5);
  const work = await mkdtemp(join(tmpdir(), "chart-seam-"));
  /** @type {ReturnType<typeof analyse>[]} */
  const songs = [];
  try {
    /** @type {(() => Promise<Buffer>)[]} */
    let loaders;
    if (dir) {
      loaders = (await readdir(dir)).filter((f) => f.endsWith(".json.gz")).sort().map((f) => () => readFile(join(dir, f)));
    } else {
      const { stdout: account } = await run("aws", ["sts", "get-caller-identity", "--query", "Account", "--output", "text"]);
      const bucket = arg("--bucket") ?? `aerobeat-charts-${account.trim()}`;
      const { stdout } = await run("aws", ["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", "converted/", "--query", "Contents[].Key", "--output", "json"], { maxBuffer: 64 * 1024 * 1024 });
      const keys = /** @type {string[]} */ (JSON.parse(stdout) ?? []).filter((k) => k.endsWith(".json.gz")).sort();
      // Spread over the hash-ordered key list; extra keys are fallbacks for duplicate songs.
      const step = Math.max(1, Math.floor(keys.length / Math.max(1, count)));
      const order = [...keys.filter((_, i) => i % step === 0), ...keys.filter((_, i) => i % step !== 0)];
      loaders = order.map((key) => async () => {
        const local = join(work, key.split("/").at(-1) ?? "bundle.json.gz");
        await run("aws", ["s3", "cp", `s3://${bucket}/${key}`, local, "--only-show-errors"]);
        return readFile(local);
      });
      process.stderr.write(`bucket ${bucket}: ${keys.length} converted bundles\n`);
    }
    const seen = new Set();
    for (const load of loaders) {
      if (songs.length >= count) break;
      const bundle = JSON.parse(gunzipSync(await load()).toString("utf8"));
      if (!Array.isArray(bundle.packages) || bundle.packages.length < 2) continue;
      const song = analyse(bundle);
      if (seen.has(song.songId)) continue;
      seen.add(song.songId);
      songs.push(song);
      process.stderr.write(`${songs.length} ${song.title}\n`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  const pct = (/** @type {number} */ x) => `${(100 * x).toFixed(0)}%`;
  const lines = ["| Song | BPM | Siblings (songId + timing) | Flow T found | Boxing T found | Boxing (knee) T found |", "|---|---|---|---|---|---|"];
  /** @type {Record<string, {pairs: number, found: number, slide: number, splicedOk: boolean}>} */
  const total = {};
  for (const song of songs) {
    const cell = (/** @type {string} */ k) => song.result[k] ? `${pct(song.result[k].found / song.result[k].pairs)} (${song.result[k].found}/${song.result[k].pairs})` : "n/a";
    lines.push(`| ${song.title} | ${song.bpm.toFixed(2)} | ${song.siblingsOk ? "yes" : "NO"} (${song.difficulties.length}) | ${cell("flow")} | ${cell("boxing")} | ${cell("boxing-knee")} |`);
    for (const [k, v] of Object.entries(song.result)) {
      const t = (total[k] ??= { pairs: 0, found: 0, slide: 0, splicedOk: true });
      t.pairs += v.pairs; t.found += v.found; t.slide += v.slide; t.splicedOk &&= v.splicedOk;
    }
  }
  lines.push("", ...Object.entries(total).map(([k, v]) => `- ${k}: T found for ${pct(v.found / (v.pairs || 1))} of adjacent switches (${v.found}/${v.pairs}); mean slide ${(v.slide / (v.found || 1)).toFixed(2)} beats; splice counts/IDs ${v.splicedOk ? "ok" : "MISMATCH"}.`));
  process.stdout.write(`# Chart seam on ${songs.length} real songs\n\n${lines.join("\n")}\n`);
}

main().catch((error) => { process.stderr.write(`chart-seam-real-data failed: ${error?.stack ?? error}\n`); process.exit(1); });
