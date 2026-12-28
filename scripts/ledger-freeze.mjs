#!/usr/bin/env node
// Freezes the published real house price projections (every horizon, 1 to 10 years) in a dated
// ledger file,
// public/ledger/<YYYY-MM>.json, and records its SHA-256 in public/ledger/hashes.json.
// A ledger file is never edited after it is written: this script refuses to overwrite one, the
// build (src/lib/ledger.ts) fails if a file stops matching its recorded hash, and
// scripts/verify-pages.mjs fails if a recorded hash changes. Withdrawals go in
// <YYYY-MM>.withdrawn.json beside it, with a date and reason, never in the frozen file.
//
//   node scripts/ledger-freeze.mjs [--name YYYY-MM] [--published YYYY-MM-DD]
// Reads the same rows the site is built from: the database, or the data snapshot when
// DATA_SNAPSHOT_REPLAY=1 (lib/snapshot.js).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { connect } from '../lib/db.js';
import { loadSnapshot, replaying, withSnapshot } from '../lib/snapshot.js';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i < 0 ? dflt : argv[i + 1]; };
const published = opt('--published', new Date().toISOString().slice(0, 10));
const name = opt('--name', published.slice(0, 7));
const DIR = 'public/ledger';
const file = `${DIR}/${name}.json`;
if (existsSync(file)) { console.error(`${file} exists and is frozen; never overwrite a ledger (withdrawals go in ${name}.withdrawn.json)`); process.exit(1); }

const db = withSnapshot(() => connect());
const rows = async (sql, args = []) => (await db.execute({ sql, args })).rows.map(r => ({ ...r }));
const [run] = await rows('SELECT * FROM projection_runs ORDER BY created_at DESC LIMIT 1');
if (!run) throw new Error('No projection run');
const countries = await rows('SELECT iso3, iso2, name, region, income_group, tier, has_price, has_rent, has_national FROM countries ORDER BY name');
const contexts = await rows('SELECT country, origin_year, rent_origin_year, policy_rate, policy_rate_as_of, mortgage_rate, mortgage_rate_source, details FROM country_context WHERE run_id = ?', [run.id]);
const proj = await rows('SELECT country, target, year, horizon, p10, p25, median, p75, p90, method FROM projections WHERE run_id = ? ORDER BY country, target, horizon', [run.id]);
// The site applies live shifts only when the live layer has run against this run; record whether it had.
const [live] = await rows('SELECT MAX(as_of) AS as_of FROM live_state WHERE run_id = ?', [run.id]);
if (live?.as_of) throw new Error('The live layer has run against this run: freeze the live-adjusted paths the site shows (not implemented), not the stored ones');

// Only target years not yet over at publication are forecasts: years up to the run's latest data
// year are left out (countries with an older origin), and the count is recorded.
const latestYear = Number(JSON.parse(run.summary).latestYear);
const nameOf = Object.fromEntries(countries.map(c => [c.iso3, c.name]));
const ctxOf = Object.fromEntries(contexts.map(c => [c.country, { origin: Number(c.origin_year), source: JSON.parse(c.details).priceSource ?? null }]));
const pct = v => Math.round((Number(v) - 100) * 100) / 100;
const by = new Map();
for (const p of proj.filter(p => p.target === 'real_price')) (by.get(p.country) || by.set(p.country, []).get(p.country)).push(p);
const forecasts = [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([iso3, list]) => ({
  country: iso3, name: nameOf[iso3] ?? iso3, origin_year: ctxOf[iso3]?.origin ?? Number(list[0].year) - Number(list[0].horizon), price_source: ctxOf[iso3]?.source ?? null,
  horizons: list.filter(p => Number(p.year) > latestYear).sort((a, b) => a.horizon - b.horizon).map(p => ({
    h: Number(p.horizon), target_year: Number(p.year), median_pct: pct(p.median), p10_pct: pct(p.p10), p90_pct: pct(p.p90),
    // BIS publishes a quarter about five months after it ends, so all four quarters of the target
    // year are expected by mid-year after; the ledger is scored at the first refresh after that.
    score_after: `${Number(p.year) + 1}-07-01`,
  })),
}));

const meta = replaying() ? loadSnapshot().meta : null;
const ledger = {
  ledger: name,
  published,
  frozen_from: { run_id: run.id, run_created_at: run.created_at, model_version: run.model_version, data_read: meta?.read_at ?? published, live_adjustments_applied: false },
  measure: 'Real (inflation-adjusted) house prices: per cent change from the origin year to the target year, as annual averages of the price index the site uses for that country (price_source). Median projection and 80% range, exactly as published on the site.',
  outcome: 'The same price series and deflator, read from the source once all four quarters of the target year are published (BIS selected residential property prices for most markets).',
  scoring: 'A horizon is scored at the first monthly refresh on or after score_after when the outcome exists. Reported per horizon: error (outcome minus median, percentage points), whether the outcome fell inside the 80% range, and the share inside across countries. Nothing in this file is edited after publication; withdrawals are listed, with a date and reason, in the .withdrawn.json file beside it.',
  latest_data_year: latestYear,
  excluded: 'Horizons whose target year is no later than latest_data_year (already over when this file was published) are left out; they affect countries whose projections start before that year.',
  n_countries: forecasts.length,
  n_forecasts: forecasts.reduce((s, f) => s + f.horizons.length, 0),
  n_excluded: proj.filter(p => p.target === 'real_price' && Number(p.year) <= latestYear).length,
  forecasts,
};
mkdirSync(DIR, { recursive: true });
const text = `${JSON.stringify(ledger, null, 1)}\n`;
writeFileSync(file, text);
const sha = createHash('sha256').update(text).digest('hex');
const hp = `${DIR}/hashes.json`;
const hashes = existsSync(hp) ? JSON.parse(readFileSync(hp, 'utf8')) : { note: 'SHA-256 of each frozen ledger file. The build fails if a file stops matching; scripts/verify-pages.mjs fails if an entry here changes or disappears.', sha256: {} };
if (hashes.sha256[`${name}.json`]) throw new Error(`hashes.json already has ${name}.json`);
hashes.sha256[`${name}.json`] = sha;
writeFileSync(hp, `${JSON.stringify(hashes, null, 1)}\n`);
const wp = `${DIR}/${name}.withdrawn.json`;
if (!existsSync(wp)) writeFileSync(wp, `${JSON.stringify({ list: `${name}.json`, note: 'Forecasts withdrawn after publication, with the date and reason. The frozen list itself never changes; entries here are only ever added.', withdrawn: [] }, null, 1)}\n`);
console.log(`${file}: ${forecasts.length} countries, ${ledger.n_forecasts} forecasts (${ledger.n_excluded} past target years left out), run ${run.id}, sha256 ${sha}`);
