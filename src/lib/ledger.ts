import "server-only";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Frozen forecast ledgers (public/ledger, written once by scripts/ledger-freeze.mjs). Read at build
// time; a file that no longer matches its recorded SHA-256 stops the build, so a published page can
// never show an edited ledger.
export type LedgerHorizon = { h: number; target_year: number; median_pct: number; p10_pct: number; p90_pct: number; score_after: string };
export type LedgerForecast = { country: string; name: string; origin_year: number; price_source: string | null; horizons: LedgerHorizon[] };
export type Ledger = {
  ledger: string; published: string; latest_data_year: number; n_countries: number; n_forecasts: number; n_excluded: number;
  frozen_from: { run_id: string; run_created_at: string; model_version: string; data_read: string; live_adjustments_applied: boolean };
  measure: string; outcome: string; scoring: string; excluded: string; forecasts: LedgerForecast[];
};
export type LedgerEntry = { file: string; sha256: string; ledger: Ledger; withdrawn: { country: string; h?: number; date: string; why: string }[] };

const DIR = path.join(process.cwd(), "public/ledger");

export function ledgers(): LedgerEntry[] {
  const hp = path.join(DIR, "hashes.json");
  if (!existsSync(hp)) return [];
  const recorded = (JSON.parse(readFileSync(hp, "utf8")) as { sha256: Record<string, string> }).sha256;
  return Object.entries(recorded).sort((a, b) => b[0].localeCompare(a[0])).map(([file, want]) => {
    const bytes = readFileSync(path.join(DIR, file));
    const have = createHash("sha256").update(bytes).digest("hex");
    if (have !== want) throw new Error(`Frozen ledger ${file} does not match its recorded SHA-256 (${have.slice(0, 12)} vs ${want.slice(0, 12)}); a frozen file must never be edited`);
    const wp = path.join(DIR, file.replace(/\.json$/, ".withdrawn.json"));
    const withdrawn = existsSync(wp) ? (JSON.parse(readFileSync(wp, "utf8")) as { withdrawn: LedgerEntry["withdrawn"] }).withdrawn : [];
    return { file, sha256: have, ledger: JSON.parse(bytes.toString("utf8")) as Ledger, withdrawn };
  });
}
