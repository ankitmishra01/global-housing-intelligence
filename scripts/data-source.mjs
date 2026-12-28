#!/usr/bin/env node
// Data source for a Pages build.
//   node scripts/data-source.mjs probe   exit 0 if the database answers a read, 1 if not (reason on stderr)
//   node scripts/data-source.mjs dates   print "<read date> <projection run date>" for the page labels:
//                                        today when reading the database, the snapshot's read date when
//                                        replaying it (DATA_SNAPSHOT_REPLAY=1)
import { readFileSync } from 'node:fs';
import { connect } from '../lib/db.js';
import { loadSnapshot, replaying, withSnapshot } from '../lib/snapshot.js';

const mode = process.argv[2];
if (mode === 'probe') {
  if (!process.env.TURSO_DATABASE_URL) { console.error('no database configured'); process.exit(1); }
  try {
    const db = connect();
    const timer = setTimeout(() => { console.error('database read timed out'); process.exit(1); }, 20000);
    await db.execute('SELECT id FROM projection_runs ORDER BY created_at DESC LIMIT 1');
    clearTimeout(timer);
    process.exit(0);
  } catch (error) {
    console.error(`database not readable: ${String(error.message ?? error).split('\n')[0].slice(0, 200)}`);
    process.exit(1);
  }
} else if (mode === 'dates') {
  const db = withSnapshot(() => connect());
  const [dbRun] = (await db.execute('SELECT * FROM projection_runs ORDER BY created_at DESC LIMIT 1')).rows;
  const snap = JSON.parse(readFileSync(new URL('../data/derived/run-snapshot.json', import.meta.url), 'utf8'));
  const run = snap?.run && (!dbRun || snap.run.created_at > dbRun.created_at) ? snap.run : dbRun;
  const readAt = replaying() ? loadSnapshot().meta.read_at : new Date().toISOString().slice(0, 10);
  console.log(`${readAt} ${String(run?.created_at ?? '').slice(0, 10)}`);
} else {
  console.error('usage: data-source.mjs probe|dates');
  process.exit(2);
}
