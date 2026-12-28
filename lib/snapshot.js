// Row snapshot of the database reads behind the static GitHub Pages build.
//
// The Pages copy is rendered from the database at build time. When the database cannot be read
// (the free Turso plan blocks reads once its monthly quota is spent), the build replays the rows
// it read last time instead, from data/snapshot/db-rows.json.gz, and the site says on every page
// which date the data was read on. Nothing is estimated or filled in: a query the snapshot does
// not hold fails the build.
//
//   DATA_SNAPSHOT_RECORD=dir   write every query result to dir/<key>.json while building
//   DATA_SNAPSHOT_REPLAY=1     answer every query from the snapshot file (no database access)
//
// scripts/snapshot-pack.mjs turns a record directory into the snapshot file. Observation rows are
// stored once (the table itself, keyed like its primary key) and the four observation statements
// the site runs are answered by filtering them, because region pages repeat the national rows.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

export const SNAPSHOT_FILE = 'data/snapshot/db-rows.json.gz';
export const SNAPSHOT_FORMAT = 1;

export const normSql = sql => String(sql).replace(/\s+/g, ' ').trim();
export const snapshotKey = (sql, args = []) => createHash('sha256').update(`${normSql(sql)}\u0000${JSON.stringify(args ?? [])}`).digest('hex');

export const OBS_COLS = ['country', 'indicator', 'region', 'dwelling_type', 'period', 'frequency', 'value', 'status', 'source'];
const SEL = `SELECT ${OBS_COLS.join(', ')} FROM observations`;
// The observation statements in src/lib/data.ts (tests/snapshot.test.js checks they still match).
export const OBS_STATEMENTS = {
  all: `${SEL} WHERE country = ? ORDER BY indicator, region, dwelling_type, period`,
  national: `${SEL} WHERE country = ? AND region = '' ORDER BY indicator, dwelling_type, period`,
  region: `${SEL} WHERE country = ? AND region IN (?, '') ORDER BY indicator, region, dwelling_type, period`,
  regions: "SELECT region, group_concat(DISTINCT indicator) AS indicators FROM observations WHERE country = ? AND region != '' GROUP BY region",
};
const OBS_KIND = Object.fromEntries(Object.entries(OBS_STATEMENTS).map(([k, v]) => [normSql(v), k]));
export const observationKind = sql => OBS_KIND[normSql(sql)] ?? null;

// SQLite's default BINARY collation compares bytes; for these ASCII and BMP strings that is the
// same order as comparing UTF-16 code units, which is what < does.
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const orderBy = keys => (x, y) => { for (const k of keys) { const c = cmp(x[k], y[k]); if (c) return c; } return 0; };

// Answers one of the four observation statements from the stored table.
export function answerObservations(kind, args, byCountry) {
  const list = byCountry.get(args[0]) ?? [];
  if (kind === 'all') return list.slice().sort(orderBy(['indicator', 'region', 'dwelling_type', 'period']));
  if (kind === 'national') return list.filter(r => r.region === '').sort(orderBy(['indicator', 'dwelling_type', 'period']));
  if (kind === 'region') return list.filter(r => r.region === args[1] || r.region === '').sort(orderBy(['indicator', 'region', 'dwelling_type', 'period']));
  if (kind === 'regions') {
    const by = new Map();
    for (const r of list) if (r.region) (by.get(r.region) || by.set(r.region, new Set()).get(r.region)).add(r.indicator);
    return [...by].sort((a, b) => cmp(a[0], b[0])).map(([region, ind]) => ({ region, indicators: [...ind].join(',') }));
  }
  throw new Error(`Unknown observation statement ${kind}`);
}

let loaded = null;
export function loadSnapshot(file = process.env.DATA_SNAPSHOT_FILE || path.join(process.cwd(), SNAPSHOT_FILE)) {
  if (loaded?.file === file) return loaded.data;
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
  if (data.format !== SNAPSHOT_FORMAT) throw new Error(`Unsupported data snapshot format ${data.format}`);
  const { cols, data: columns } = data.observations;
  const byCountry = new Map();
  for (let i = 0; i < (columns[0]?.length ?? 0); i++) {
    const row = Object.fromEntries(cols.map((c, j) => [c, columns[j][i]]));
    (byCountry.get(row.country) || byCountry.set(row.country, []).get(row.country)).push(row);
  }
  loaded = { file, data: { meta: data.meta, queries: data.queries, byCountry } };
  return loaded.data;
}

export const replaying = () => process.env.DATA_SNAPSHOT_REPLAY === '1';

export function recordRows(sql, args, rows) {
  const dir = process.env.DATA_SNAPSHOT_RECORD;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${snapshotKey(sql, args)}.json`);
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ sql: normSql(sql), args: args ?? [], rows: rows.map(r => ({ ...r })) }));
}

const unpack = stmt => (typeof stmt === 'string' ? { sql: stmt, args: [] } : { sql: stmt.sql, args: stmt.args ?? [] });

export function replayRows(sql, args = []) {
  const snap = loadSnapshot();
  const kind = observationKind(sql);
  if (kind) return answerObservations(kind, args, snap.byCountry);
  const hit = snap.queries[snapshotKey(sql, args)];
  if (!hit) throw new Error(`The data snapshot has no rows for this query (rebuild it from a readable database): ${normSql(sql)} ${JSON.stringify(args)}`);
  return hit;
}

// Wraps a libSQL client (given as a factory): records results, or answers from the snapshot
// without creating a client at all.
export function withSnapshot(makeClient) {
  if (replaying()) {
    return {
      async execute(stmt) {
        const { sql, args } = unpack(stmt);
        const rows = replayRows(sql, args);
        return { rows, columns: rows[0] ? Object.keys(rows[0]) : [] };
      },
      async batch() { throw new Error('The data snapshot is read-only'); },
      close() {},
    };
  }
  const client = makeClient();
  if (!process.env.DATA_SNAPSHOT_RECORD) return client;
  return new Proxy(client, {
    get(target, prop) {
      if (prop !== 'execute') return Reflect.get(target, prop);
      return async stmt => {
        const result = await target.execute(stmt);
        const { sql, args } = unpack(stmt);
        recordRows(sql, args, result.rows);
        return result;
      };
    },
  });
}
