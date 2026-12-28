#!/usr/bin/env node
// Release gate for the static GitHub Pages copy: reads the built site in ./out and runs every
// check in lib/pages-checks.js. Writes out/verify.json; exits non-zero on any failure, and
// scripts/deploy-pages.sh refuses to publish without a passing out/verify.json.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PAGES_CHECKS } from '../lib/pages-checks.js';

const OUT = 'out';
const results = [];
const rec = (id, ok, detail) => results.push({ id, status: ok ? 'PASS' : 'FAIL', detail });
const read = p => readFileSync(path.join(OUT, p), 'utf8');
const text = html => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#x27;|&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const htmlFiles = dir => readdirSync(path.join(OUT, dir)).flatMap(f => {
  const rel = path.join(dir, f);
  return statSync(path.join(OUT, rel)).isDirectory() ? htmlFiles(rel) : f.endsWith('.html') ? [rel] : [];
});

const health = JSON.parse(read('health.json'));
const pages = htmlFiles('.');
const page = p => (existsSync(path.join(OUT, p)) ? text(read(p)) : null);

// routes
const countryPages = readdirSync(path.join(OUT, 'countries')).filter(d => /^[A-Z]{3}$/.test(d) && existsSync(path.join(OUT, 'countries', d, 'index.html')));
const needed = ['index.html', 'live/index.html', 'track-record/index.html', 'validation/index.html', 'about/index.html', 'quality/index.html', 'methodology/index.html', 'countries/index.html'];
const missing = needed.filter(p => !existsSync(path.join(OUT, p)));
rec('routes', !missing.length && countryPages.length === health.countries, `${pages.length} pages; ${countryPages.length} country pages for ${health.countries} economies${missing.length ? `; missing ${missing.join(', ')}` : ''}`);

// snapshot-label
const want = `Snapshot of ${(() => { const [y, m, d] = health.data.read_at.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; })()}`;
const noLabel = [], liveBadge = [];
for (const p of pages) {
  const h = read(p);
  if (!h.includes('rail__live')) continue;
  if (!h.includes(want)) noLabel.push(p);
  if (/rail__live">LIVE</.test(h)) liveBadge.push(p);
}
rec('snapshot-label', !noLabel.length && !liveBadge.length, `"${want}" (data ${health.data.mode}) on every page${noLabel.length ? `; missing on ${noLabel.length}, e.g. ${noLabel.slice(0, 3).join(', ')}` : ''}${liveBadge.length ? `; LIVE badge on ${liveBadge.length}` : ''}`);

// live-status
const live = page('live/index.html') ?? '', home = page('index.html') ?? '';
const liveProblems = [];
if (!health.live.applied) {
  if (/Applied to projections now/.test(live)) liveProblems.push('live page says "Applied to projections now"');
  if (!/not applied to these projections/.test(live)) liveProblems.push('live page does not say the layer is not applied');
  if (/has not run yet/.test(live) && /updated \d{4}-\d{2}-\d{2}/.test(live)) liveProblems.push('live page says both "updated" and "has not run yet"');
  if (/rate moves applied/.test(home)) liveProblems.push('overview says rate moves are applied');
} else if (!/applied to these projections, as of/.test(live)) liveProblems.push('live page does not state the as-of date');
rec('live-status', !liveProblems.length, liveProblems.length ? liveProblems.join('; ') : `live layer ${health.live.applied ? `applied as of ${health.live.applied_as_of}` : `not applied (last ran ${health.live.last_run_at})`}, stated consistently`);

// pipeline-quality
rec('pipeline-quality', health.quality.checks > 0 && health.quality.fail === 0, `${health.quality.checks} pipeline checks (${health.quality.pass} pass, ${health.quality.warn} warn, ${health.quality.info} info, ${health.quality.fail} fail), run ${health.quality.run_at}`);

// ledger-hash
const LED = 'public/ledger';
let ledgerProblems = [], ledgers = [];
if (existsSync(`${LED}/hashes.json`)) {
  const hashes = JSON.parse(readFileSync(`${LED}/hashes.json`, 'utf8')).sha256;
  for (const [f, sha] of Object.entries(hashes)) {
    for (const where of [`${LED}/${f}`, `${OUT}/ledger/${f}`]) {
      if (!existsSync(where)) { ledgerProblems.push(`${where} missing`); continue; }
      const have = createHash('sha256').update(readFileSync(where)).digest('hex');
      if (have !== sha) ledgerProblems.push(`${where} sha ${have.slice(0, 12)} vs recorded ${sha.slice(0, 12)}`);
    }
    ledgers.push({ file: f, sha, data: JSON.parse(readFileSync(`${LED}/${f}`, 'utf8')) });
  }
  let before = null;
  try { before = JSON.parse(execFileSync('git', ['show', `HEAD:${LED}/hashes.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).sha256; } catch { /* first commit of the ledger */ }
  if (before) for (const [f, sha] of Object.entries(before)) if (hashes[f] !== sha) ledgerProblems.push(`recorded hash of ${f} changed or removed since HEAD`);
}
rec('ledger-hash', !ledgerProblems.length, ledgerProblems.length ? ledgerProblems.join('; ') : `${ledgers.length} ledger file(s) match their recorded SHA-256: ${ledgers.map(l => `${l.file} ${l.sha.slice(0, 12)}`).join(', ') || 'none yet'}`);

// ledger-vs-pages
const mismatches = [];
let compared = 0;
const fmt1 = v => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(1)}%`;
for (const l of ledgers.filter(x => x.data.frozen_from.run_id === health.run_id)) {
  for (const f of l.data.forecasts) {
    const h10 = f.horizons.find(h => h.h === 10);
    if (!h10) continue;
    compared++;
    if (Math.abs(h10.median_pct - health.price10[f.country]) > 0.005) mismatches.push(`${f.country} ledger ${h10.median_pct} vs data ${health.price10[f.country]}`);
    const t = page(`countries/${f.country}/index.html`) ?? '';
    // The page rounds the unrounded stored median; the ledger keeps two decimals of the same value.
    const shown = fmt1(health.price10[f.country]), alt = shown.replace('-', '−');
    if (!t.includes(`Real price, 10y ${shown}`) && !t.includes(`Real price, 10y ${alt}`)) mismatches.push(`${f.country} page does not show ${shown}`);
  }
}
rec('ledger-vs-pages', !mismatches.length, mismatches.length ? mismatches.slice(0, 8).join('; ') : `${compared} country pages show the ledger's 10-year median${compared ? '' : ' (no ledger from this run)'}`);

// outlier-notes
const lacking = [...health.outliers.top, ...health.outliers.bottom].filter(c => !/stands out/.test(page(`countries/${c}/index.html`) ?? ''));
rec('outlier-notes', !lacking.length, lacking.length ? `no note on ${lacking.join(', ')}` : `notes on ${[...health.outliers.top, ...health.outliers.bottom].join(', ')}`);

// same-number
const val = page('validation/index.html') ?? '', tr = page('track-record/index.html') ?? '';
const skill = health.skill10 != null ? `${Number(health.skill10).toFixed(1)}%` : null;
const sameProblems = [];
if (skill && !val.includes(`ten years out by ${skill}`)) sameProblems.push(`validation report lacks 10-year skill ${skill}`);
if (skill && !tr.includes(skill)) sameProblems.push(`track record lacks ${skill}`);
for (const l of ledgers) {
  const n = l.data.n_forecasts.toLocaleString('en-US');
  if (!val.includes(`${n} real price projections`)) sameProblems.push(`validation report count differs from ${l.file} (${n})`);
  if (!tr.includes(l.sha)) sameProblems.push(`track record does not show the hash of ${l.file}`);
}
rec('same-number', !sameProblems.length, sameProblems.length ? sameProblems.join('; ') : `10-year skill ${skill} on both pages; ledger counts and hashes match`);

// wording
const wordingProblems = [];
for (const p of ['validation/index.html', 'about/index.html']) if (/\b(compliant|compliance with|validated)\b/i.test(page(p) ?? '')) wordingProblems.push(`${p} claims compliance or validation`);
// Names that must not appear on any page, passed in (not stored in this public repository).
const banned = (process.env.PAGES_BANNED_NAMES || '').split(',').map(s => s.trim()).filter(Boolean);
for (const p of pages) { const t = text(read(p)); for (const b of banned) if (new RegExp(`\\b${b}\\b`, 'i').test(t)) wordingProblems.push(`${p} names ${b}`); }
rec('wording', !wordingProblems.length, wordingProblems.length ? wordingProblems.slice(0, 5).join('; ') : `no compliance or validation claim; ${banned.length} banned name(s) absent from ${pages.length} pages`);

const known = new Set(PAGES_CHECKS.map(c => c.id));
for (const r of results) if (!known.has(r.id)) throw new Error(`check ${r.id} is not listed in lib/pages-checks.js`);
for (const c of PAGES_CHECKS) if (!results.some(r => r.id === c.id)) throw new Error(`check ${c.id} listed but not run`);
const ok = results.every(r => r.status === 'PASS');
writeFileSync(path.join(OUT, 'verify.json'), `${JSON.stringify({ ok, at: new Date().toISOString(), run_id: health.run_id, data: health.data, results }, null, 2)}\n`);
for (const r of results) console.log(`${r.status}  ${r.id.padEnd(17)} ${r.detail}`);
console.log(ok ? `All ${results.length} site checks pass.` : 'Site checks FAILED: not publishable.');
process.exit(ok ? 0 : 1);
