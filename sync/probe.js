#!/usr/bin/env node
// Production health probe: country coverage and projection run age.
// Run: PRODUCTION_URL=https://... node sync/probe.js
// The static GitHub Pages copy (the default while the Vercel deployment is paused) has no API,
// so the probe reads its health.json (written by scripts/pages-health.mjs at build time);
// a full deployment is probed through /api/v1.
const BASE = (process.env.PRODUCTION_URL || 'https://ankitmishra01.github.io/global-housing-intelligence').replace(/\/$/, '');
const MAX_RUN_AGE_DAYS = 40;
const MIN_COUNTRIES = 150;

async function getJson(path) {
  const response = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

// Accepts either a bare array or an object wrapping one.
const listOf = j => (Array.isArray(j) ? j : j.countries || j.data || j.rows || []);

// Run ids look like run_YYYYMMDDHHMM; fall back to any ISO date in the payload.
export function runDate(payload) {
  const text = JSON.stringify(payload);
  const id = text.match(/run_(\d{4})(\d{2})(\d{2})/);
  if (id) return new Date(`${id[1]}-${id[2]}-${id[3]}T00:00:00Z`);
  const iso = text.match(/"(?:created_at|createdAt|generated_at)"\s*:\s*"(\d{4}-\d{2}-\d{2})/);
  return iso ? new Date(`${iso[1]}T00:00:00Z`) : null;
}

async function probeStatic(failures) {
  let health;
  try { health = await getJson('/health.json'); } catch { return false; }
  console.log(`static build ${health.built_at ?? '?'}`);
  console.log(`countries: ${health.countries}`);
  if (!(health.countries >= MIN_COUNTRIES)) failures.push(`only ${health.countries} countries (< ${MIN_COUNTRIES})`);
  const date = runDate(health);
  if (!date) failures.push('health.json: no run id or date');
  else {
    const age = (Date.now() - date.getTime()) / 86_400_000;
    console.log(`latest run: ${date.toISOString().slice(0, 10)} (${age.toFixed(1)} days old)`);
    if (age > MAX_RUN_AGE_DAYS) failures.push(`latest run is ${age.toFixed(0)} days old (> ${MAX_RUN_AGE_DAYS})`);
  }
  try {
    const home = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(30_000) });
    if (!home.ok) failures.push(`home page returned ${home.status}`);
  } catch (e) { failures.push(`home page: ${e.message}`); }
  return true;
}

async function main() {
  const failures = [];
  if (await probeStatic(failures)) {
    if (failures.length) { console.log(`FAILED\n  ${failures.join('\n  ')}`); process.exit(1); }
    console.log('OK');
    return;
  }
  try {
    const n = listOf(await getJson('/api/v1/countries')).length;
    console.log(`countries: ${n}`);
    if (n < MIN_COUNTRIES) failures.push(`only ${n} countries (< ${MIN_COUNTRIES})`);
  } catch (e) { failures.push(`countries: ${e.message}`); }
  try {
    const date = runDate(await getJson('/api/v1/projections?c=USA'));
    if (!date) failures.push('projections: no run id or date in response');
    else {
      const age = (Date.now() - date.getTime()) / 86_400_000;
      console.log(`latest run: ${date.toISOString().slice(0, 10)} (${age.toFixed(1)} days old)`);
      if (age > MAX_RUN_AGE_DAYS) failures.push(`latest run is ${age.toFixed(0)} days old (> ${MAX_RUN_AGE_DAYS})`);
    }
  } catch (e) { failures.push(`projections: ${e.message}`); }
  if (failures.length) { console.log(`FAILED\n  ${failures.join('\n  ')}`); process.exit(1); }
  console.log('OK');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
