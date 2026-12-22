import { contexts, liveStates } from "@/lib/data";

const MAJORS = ["USA", "CAN", "GBR", "AUS", "DEU", "JPN", "CHE", "NZL", "KOR", "SWE", "BRA", "ARE"];
const NAMES: Record<string, string> = { USA: "Fed", CAN: "BoC", GBR: "BoE", AUS: "RBA", DEU: "ECB", JPN: "BoJ", CHE: "SNB", NZL: "RBNZ", KOR: "BoK", SWE: "Riksbank", BRA: "BCB", ARE: "CBUAE" };

type Item = { country: string; rate: number; delta: number | null; date: string | null };

// Policy rates strip, the housing counterpart of the economic app's markets strip.
// Uses the daily live layer when it has run against the latest projection run; otherwise the
// monthly policy rates stored with that run (labelled as monthly, with their as-of month).
export async function RatesTicker() {
  const states = await liveStates().catch(() => []);
  let label = "Rates · daily";
  let items: Item[] = MAJORS.map((c) => states.find((s) => s.country === c))
    .filter((s) => s && s.policy_rate_now != null)
    .map((s) => ({ country: s!.country, rate: s!.policy_rate_now!, delta: s!.rate_delta, date: s!.policy_rate_date }));
  if (!items.length) {
    const ctx = await contexts().catch(() => []);
    label = "Policy rates · monthly";
    items = MAJORS.map((c) => ctx.find((x) => x.country === c))
      .filter((x) => x && x.policy_rate != null && Number.isFinite(Number(x.policy_rate)))
      .map((x) => ({ country: x!.country, rate: Number(x!.policy_rate), delta: null, date: x!.policy_rate_as_of }));
  }
  if (!items.length) return null;
  const asOf = items.map((r) => r.date).filter(Boolean).sort().at(-1);
  return (
    <div className="ticker" aria-label="Central bank policy rates">
      <span className="ticker__label"><i aria-hidden="true" />{label}</span>
      {items.map((s) => (
        <span key={s.country} className="ticker__item">
          {NAMES[s.country]}<b>{s.rate.toFixed(2)}%</b>
          {s.delta != null && Math.abs(s.delta) >= 0.01 ? <span className={s.delta > 0 ? "ticker__up" : "ticker__down"}>{s.delta > 0 ? "▲" : "▼"} {Math.abs(s.delta).toFixed(2)} vs origin</span> : null}
        </span>
      ))}
      {asOf ? <span className="badge badge--t1">as of {asOf}</span> : null}
    </div>
  );
}
