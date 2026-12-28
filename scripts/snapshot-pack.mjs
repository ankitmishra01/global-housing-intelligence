#!/usr/bin/env node
// Packs the query results recorded during a Pages build (DATA_SNAPSHOT_RECORD=dir, see
// lib/snapshot.js) into data/snapshot/db-rows.json.gz, the snapshot a later build replays when
// the database cannot be read.
//   node scripts/snapshot-pack.mjs <record-dir> [<record-dir> ...] [--read-at YYYY-MM-DD] [--note "..."]
// Observation rows are stored once, keyed like the table's primary key; two records that disagree
// on the same key stop the pack.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { OBS_COLS, SNAPSHOT_FILE, SNAPSHOT_FORMAT, observationKind, snapshotKey } from '../lib/snapshot.js';

const argv = process.argv.slice(2);
const opt = name => { const i = argv.indexOf(name); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const readAt = opt('--read-at') ?? new Date().toISOString().slice(0, 10);
const note = opt('--note');
const out = opt('--out') ?? SNAPSHOT_FILE;
if (!argv.length) { console.error('usage: snapshot-pack.mjs <record-dir> ... [--read-at YYYY-MM-DD] [--note text] [--out file]'); process.exit(2); }

const queries = {};
const obs = new Map();
let n = 0, nObs = 0;
for (const dir of argv) {
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const { sql, args, rows } = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
    n++;
    if (observationKind(sql) && observationKind(sql) !== 'regions') {
      nObs++;
      for (const r of rows) {
        const k = [r.country, r.indicator, r.region, r.dwelling_type, r.period, r.frequency].join('\u0001');
        const v = OBS_COLS.map(c => r[c]);
        const prev = obs.get(k);
        if (prev && JSON.stringify(prev) !== JSON.stringify(v)) throw new Error(`Two records disagree on observation ${k.replaceAll('\u0001', '|')}`);
        obs.set(k, v);
      }
    } else if (!observationKind(sql)) {
      queries[snapshotKey(sql, args)] = rows;
    }
  }
}
const sorted = [...obs.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
const columns = OBS_COLS.map((_, j) => sorted.map(r => r[j]));
const runKey = snapshotKey('SELECT * FROM projection_runs ORDER BY created_at DESC LIMIT 1', []);
const run = queries[runKey]?.[0] ?? null;
const meta = { read_at: readAt, run_id: run?.id ?? null, run_created_at: run?.created_at ?? null, queries: Object.keys(queries).length, observations: sorted.length, ...(note ? { note } : {}) };
const body = { format: SNAPSHOT_FORMAT, meta, queries, observations: { cols: OBS_COLS, data: columns } };
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, gzipSync(Buffer.from(JSON.stringify(body)), { level: 9 }));
console.log(`${out}: ${n} records (${nObs} observation reads) -> ${meta.queries} queries, ${meta.observations} observation rows; data read ${readAt}, run ${meta.run_id}`);
