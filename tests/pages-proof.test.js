// Pages build proof: the data snapshot replays what the site asks for, the frozen ledger matches
// its hash and has no past target years, and the outlook notes say what they should.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OBS_STATEMENTS, normSql, observationKind, recordRows, snapshotKey, withSnapshot } from '../lib/snapshot.js';
import { eventWouldShift, liveGapNote, logLineUpdate, outlierNote } from '../lib/engine/outlook-notes.js';
import { PAGES_CHECKS } from '../lib/pages-checks.js';

test('every observation statement the snapshot answers by filtering is the exact SQL data.ts runs', () => {
  const data = normSql(readFileSync('src/lib/data.ts', 'utf8'));
  for (const [kind, sql] of Object.entries(OBS_STATEMENTS)) {
    assert.ok(data.includes(normSql(sql)), `${kind} statement not found in src/lib/data.ts`);
    assert.equal(observationKind(sql), kind);
  }
});

test('record then replay returns the same rows, and replay never opens a database client', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ghi-snap-'));
  process.env.DATA_SNAPSHOT_RECORD = dir;
  const sql = 'SELECT  id FROM projection_runs\n ORDER BY created_at DESC LIMIT 1';
  recordRows(sql, [], [{ id: 'run_x' }]);
  delete process.env.DATA_SNAPSHOT_RECORD;
  assert.deepEqual(readdirSync(dir), [`${snapshotKey(sql, [])}.json`]);
  assert.equal(snapshotKey(sql), snapshotKey('SELECT id FROM projection_runs ORDER BY created_at DESC LIMIT 1'));
  process.env.DATA_SNAPSHOT_REPLAY = '1';
  try {
    let made = false;
    const db = withSnapshot(() => { made = true; return {}; });
    assert.equal(made, false);
    await assert.rejects(() => db.batch([]), /read-only/);
  } finally { delete process.env.DATA_SNAPSHOT_REPLAY; }
});

test('the stored snapshot answers the latest run and national observations', { skip: !existsSync('data/snapshot/db-rows.json.gz') }, async () => {
  process.env.DATA_SNAPSHOT_REPLAY = '1';
  try {
    const db = withSnapshot(() => { throw new Error('no client in replay'); });
    const [run] = (await db.execute('SELECT * FROM projection_runs ORDER BY created_at DESC LIMIT 1')).rows;
    assert.match(run.id, /^run_/);
    const obs = (await db.execute({ sql: OBS_STATEMENTS.national, args: ['CAN'] })).rows;
    assert.ok(obs.length > 100 && obs.every(r => r.country === 'CAN' && r.region === ''));
    await assert.rejects(() => db.execute('SELECT 42 AS never_recorded'), /no rows for this query/);
  } finally { delete process.env.DATA_SNAPSHOT_REPLAY; }
});

test('frozen ledgers match their recorded hashes and hold only future target years', () => {
  const dir = 'public/ledger';
  if (!existsSync(`${dir}/hashes.json`)) return;
  const { sha256 } = JSON.parse(readFileSync(`${dir}/hashes.json`, 'utf8'));
  for (const [file, want] of Object.entries(sha256)) {
    const bytes = readFileSync(`${dir}/${file}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), want, `${file} was edited after it was frozen`);
    const l = JSON.parse(bytes);
    let n = 0;
    for (const f of l.forecasts) for (const h of f.horizons) {
      n++;
      assert.ok(h.target_year > l.latest_data_year, `${f.country} ${h.h}y targets ${h.target_year}, not after ${l.latest_data_year}`);
      assert.ok(h.p10_pct <= h.median_pct && h.median_pct <= h.p90_pct);
      assert.equal(h.score_after, `${h.target_year + 1}-07-01`);
    }
    assert.equal(n, l.n_forecasts);
    assert.equal(l.forecasts.length, l.n_countries);
    assert.ok(existsSync(`${dir}/${file.replace(/\.json$/, '.withdrawn.json')}`));
  }
});

const input = (rank, low) => ({
  name: 'Testland', originYear: 2025,
  tier1: { priceRank: rank, priceRankLow: low, count: 59, medianPrice10: 12 },
  price: { h10: { median: 49, p10: 9, p90: 142 } },
  history: { price: { belowPeak: 31.6, peakYear: 2018 } },
  nowcast: { quarter: '2026-Q2', changePct: 9.2 },
  drivers: {
    rebaseGap10: 9.5, rebaseQuarters: 2, rebaseYear: 2026, liveAdj10: 0,
    h10: { totalPct: 39.5, reality: { share: 23.7, n: 50, analogPct: 30.5, p10Pct: -10, p90Pct: 80, modelPct: 70.6, weight: 0.75 }, features: [{ name: 'own 3y average real growth', contribution: 4.8 }] },
  },
});

test('outlier note: only at the ends, parts add up to the headline, and limits are stated', () => {
  assert.equal(outlierNote(input(10, 50)), null);
  const n = outlierNote(input(1, 59));
  assert.match(n.title, /stands out/);
  assert.match(n.paragraphs[0], /the highest of 59 markets/);
  assert.match(n.parts.join(' '), /23\.7 points from history.*15\.8 points from the pooled regression.*9\.5 points from the 2 published quarters of 2026/);
  assert.ok(Math.abs(23.7 + 15.8 + 9.5 - 49) < 0.1);
  assert.match(n.after.join(' '), /31\.6% below their 2018 peak/);
  assert.match(n.after.join(' '), /no inputs for new housing supply/);
  assert.match(outlierNote({ ...input(59, 1), name: 'United Arab Emirates' }).title, /^Why the United Arab Emirates' outlook/);
  assert.doesNotMatch(n.parts.join(' '), /live adjustments/);
  assert.match(outlierNote(input(40, 2)).paragraphs[0], /the 2nd lowest/);
});

test('live gap note: only for events that would shift a path while the live layer is not applied', () => {
  const lib = [{ class: 'transaction_slump', target: 'real_price', horizon: 3, effect: -13.6, se: 4.4, n_episodes: 8 }];
  const slump = { class: 'transaction_slump', onset: '2026-07', intensity: -36.6, evidence: JSON.stringify({ applies: true, yoyPct: -36.6, region: 'Dubai', months: ['2026-07', '2026-08', '2026-09'] }) };
  const notApplied = { applied: false, lastRunAt: '2026-11-01T06:55:00Z', runCreatedAt: '2026-12-04T06:53:00Z' };
  assert.equal(eventWouldShift(slump, lib), true);
  assert.equal(eventWouldShift({ ...slump, evidence: '{"applies":false}' }, lib), false);
  assert.equal(eventWouldShift(slump, [{ ...lib[0], effect: -2 }]), false, 'unclear class effect never shifts');
  const n = liveGapNote({}, [slump], lib, notApplied);
  assert.match(n.paragraphs[0], /36\.6% below a year earlier/);
  assert.match(n.after[0], /not in the figures on this page.*1 November 2026.*4 December 2026/);
  assert.equal(liveGapNote({}, [slump], lib, { ...notApplied, applied: true }), null);
  const line = { kind: 'event_start', country: 'ARE', message: 'Sales slump detected (registered sales: -36.6), ongoing, no extra adjustment' };
  assert.match(logLineUpdate(line, [{ ...slump, country: 'ARE' }], lib), /meets the rule/);
  assert.equal(logLineUpdate(line, [{ ...slump, country: 'ARE', evidence: '{"applies":false}' }], lib), null);
  assert.equal(logLineUpdate({ ...line, kind: 'rate_change' }, [{ ...slump, country: 'ARE' }], lib), null);
});

test('site checks have unique ids and the verifier runs each one', () => {
  const ids = PAGES_CHECKS.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const verifier = readFileSync('scripts/verify-pages.mjs', 'utf8');
  for (const id of ids) assert.ok(verifier.includes(`rec('${id}'`), `${id} is not run by verify-pages.mjs`);
});
