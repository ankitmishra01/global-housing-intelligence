#!/usr/bin/env node
// Writes out/health.json for the static GitHub Pages build: the facts the production probe
// (sync/probe.js) checks, since the static copy has no /api routes. Read-only.
import { writeFileSync } from 'node:fs';
import { connect } from '../lib/db.js';

const db = connect();
const one = async sql => (await db.execute(sql)).rows[0];
const { n } = await one('SELECT COUNT(*) AS n FROM countries');
const run = await one('SELECT id, created_at FROM projection_runs ORDER BY created_at DESC LIMIT 1');
const health = { countries: Number(n), run_id: run?.id ?? null, run_created_at: run?.created_at ?? null, built_at: new Date().toISOString() };
writeFileSync(new URL('../out/health.json', import.meta.url), `${JSON.stringify(health, null, 2)}\n`);
console.log(`health.json: ${health.countries} countries, run ${health.run_id}`);
