#!/usr/bin/env node
// Writes out/health.json for the static GitHub Pages build: the facts the production probe
// (sync/probe.js) and the release gate (scripts/verify-pages.mjs) check, since the static copy has
// no /api routes. Read-only; reads the same rows as the build (the database, or the data snapshot
// when DATA_SNAPSHOT_REPLAY=1). The SQL and run choice mirror src/lib/data.ts exactly, so replay
// finds every statement in the snapshot and the figures match the pages.
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from '../lib/db.js';
import { loadSnapshot, replaying, withSnapshot } from '../lib/snapshot.js';
import { OUTLIER_RANKS } from '../lib/engine/outlook-notes.js';

const db = withSnapshot(() => connect());
const rows = async (sql, args = []) => (await db.execute({ sql, args })).rows.map(r => ({ ...r }));
const one = async (sql, args) => (await rows(sql, args))[0];

const list = await rows('SELECT iso3, iso2, name, region, income_group, tier, has_price, has_rent, has_national FROM countries ORDER BY name');
// latestRun(): the stored run snapshot wins when it is newer than the database's latest run.
const dbRun = await one('SELECT * FROM projection_runs ORDER BY created_at DESC LIMIT 1');
const runSnap = JSON.parse(readFileSync(new URL('../data/derived/run-snapshot.json', import.meta.url), 'utf8'));
const useSnap = !!runSnap?.run && (!dbRun || runSnap.run.created_at > dbRun.created_at);
const run = useSnap ? { ...runSnap.run, liveRunId: dbRun?.id } : dbRun;
const proj = !run ? [] : useSnap ? runSnap.tables.projections : await rows('SELECT country, target, year, horizon, p10, p25, median, p75, p90, method FROM projections WHERE run_id = ? ORDER BY country, target, horizon', [run.id]);
const bt = !run ? [] : useSnap ? runSnap.tables.backtests : await rows('SELECT * FROM backtests WHERE run_id = ? ORDER BY target, horizon', [run.id]);
const liveAsOf = run ? (await one('SELECT MAX(as_of) AS as_of FROM live_state WHERE run_id = ?', [run.liveRunId ?? run.id]))?.as_of ?? null : null;
const liveRuns = await rows('SELECT * FROM live_runs ORDER BY run_at DESC LIMIT 10');
// qualityChecks(): the latest full run, with newer live checks in place of its own.
const qLatest = await one("SELECT run_at FROM data_quality WHERE check_id = 'coverage.tiers' ORDER BY run_at DESC LIMIT 1");
const full = qLatest ? await rows('SELECT * FROM data_quality WHERE run_at = ? ORDER BY category, check_id', [qLatest.run_at]) : [];
const liveQ = qLatest ? await one("SELECT MAX(run_at) AS run_at FROM data_quality WHERE check_id LIKE 'live.%'") : null;
const liveChecks = liveQ?.run_at && liveQ.run_at > qLatest.run_at ? await rows("SELECT * FROM data_quality WHERE run_at = ? AND check_id LIKE 'live.%'", [liveQ.run_at]) : [];
const quality = [...full.filter(c => !(liveChecks.length && c.check_id.startsWith('live.'))), ...liveChecks];

// 10-year real price medians as published (no live shift unless the live layer ran on this run).
const price10 = Object.fromEntries(proj.filter(p => p.target === 'real_price' && Number(p.horizon) === 10).map(p => [p.country, Number(p.median) - 100]));
const ranked = Object.entries(price10).sort((a, b) => b[1] - a[1]).map(([k]) => k);
const count = sev => quality.filter(c => c.severity === sev).length;
const health = {
  countries: list.length,
  run_id: run?.id ?? null,
  run_created_at: run?.created_at ?? null,
  built_at: new Date().toISOString(),
  data: replaying() ? { mode: 'snapshot', read_at: loadSnapshot().meta.read_at } : { mode: 'database', read_at: new Date().toISOString().slice(0, 10) },
  live: { applied: !!liveAsOf, applied_as_of: liveAsOf, last_run_at: liveRuns.find(r => r.ok)?.run_at ?? null },
  quality: { run_at: qLatest?.run_at ?? null, checks: quality.length, pass: count('pass'), warn: count('warn'), info: count('info'), fail: count('fail') },
  price10,
  outliers: { top: ranked.slice(0, OUTLIER_RANKS), bottom: ranked.slice(-OUTLIER_RANKS) },
  skill10: bt.find(b => b.target === 'real_price' && Number(b.horizon) === 10)?.skill_pct ?? null,
};
writeFileSync(new URL('../out/health.json', import.meta.url), `${JSON.stringify(health, null, 2)}\n`);
console.log(`health.json: ${health.countries} countries, run ${health.run_id}, data ${health.data.mode} ${health.data.read_at}, live applied ${health.live.applied}`);
