import type { Metadata } from "next";
import Link from "next/link";
import { activeEvents, backtests, eventLibrary, sensitivities, contexts, countries, latestRun, liveStatus, nationalObservations, projections, qualityChecks, trackRecordSummary } from "@/lib/data";
import { ledgers } from "@/lib/ledger";
import { fmt, fmtDay, SNAPSHOT_DATE } from "@/lib/labels";
import { PAGES_CHECKS } from "../../../lib/pages-checks.js";
import { eventWouldShift, OUTLIER_RANKS } from "../../../lib/engine/outlook-notes.js";
import { MIN_SKILL_MARGIN, REALITY_WEIGHTS } from "../../../lib/engine/projections.js";

export const revalidate = 86400;
export const metadata: Metadata = {
  title: "Model validation report",
  description: "What the housing projections are for, the data they rest on, how they were tested, how they are watched and where they are weak, set out the way model-risk guidelines ask for.",
};

const pctFmt = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(d)}%`);
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;
const int = (v: number) => v.toLocaleString("en-US");

export default async function ValidationPage() {
  const [run, list, bt, summary, quality, ctxs, proj, live, events, library, sens] = await Promise.all([latestRun(), countries(), backtests(), trackRecordSummary(), qualityChecks(), contexts(), projections(), liveStatus(), activeEvents(), eventLibrary(), sensitivities()]);
  const causal = sens.filter((x) => x.target.includes("causal"));
  if (!run) return <div className="page"><div className="empty"><h2>No projection run yet</h2></div></div>;
  const s = run.summary;
  const books = ledgers();
  const tier1 = list.filter((c) => c.tier === 1).length;

  // Data lineage: every national observation the site reads, grouped by its recorded source.
  const national = (await Promise.all(list.map((c) => nationalObservations(c.iso3)))).flat();
  const bySource = new Map<string, { rows: number; countries: Set<string>; first: string; last: string }>();
  for (const o of national) {
    const r = bySource.get(o.source) ?? { rows: 0, countries: new Set<string>(), first: o.period, last: o.period };
    r.rows++; r.countries.add(o.country);
    if (o.status === "actual") { if (o.period < r.first) r.first = o.period; if (o.period > r.last) r.last = o.period; }
    bySource.set(o.source, r);
  }
  // The derived income series records each country's household size in its source text; group them.
  const SIZE = /average household size \(([\d.]+) persons?\)/;
  const grouped = new Map<string, { rows: number; countries: Set<string>; first: string; last: string; sizes: number[] }>();
  for (const [src, r] of bySource) {
    const m = SIZE.exec(src);
    const k = m ? src.replace(SIZE, "average household size") : src;
    const g = grouped.get(k) ?? { rows: 0, countries: new Set<string>(), first: r.first, last: r.last, sizes: [] };
    g.rows += r.rows; r.countries.forEach((c) => g.countries.add(c));
    if (r.first < g.first) g.first = r.first; if (r.last > g.last) g.last = r.last;
    if (m) g.sizes.push(Number(m[1]));
    grouped.set(k, g);
  }
  const lineage = [...grouped].map(([src, g]) => [g.sizes.length ? `${src} (${Math.min(...g.sizes)} to ${Math.max(...g.sizes)} persons, by country)` : src, g] as const).sort((a, b) => b[1].rows - a[1].rows);

  // Outcomes: shipped real price backtests and the direction hit rates.
  const price = bt.filter((r) => r.target === "real_price");
  const hit = Object.fromEntries(summary.backtest.filter((r) => r.target === "real_price").map((r) => [r.horizon, r]));
  const p1 = price.find((r) => r.horizon === 1), p10 = price.find((r) => r.horizon === 10);
  const cover = price.map((r) => Number(r.coverage80));

  // Quality checks by category.
  const qc = quality.checks;
  const cats = [...new Set(qc.map((c) => c.category))];
  const n = (sev: string, cat?: string) => qc.filter((c) => c.severity === sev && (!cat || c.category === cat)).length;
  const warns = qc.filter((c) => c.severity === "warn");

  // Canada's mortgage-stress view, from the stored run.
  const can = ctxs.find((c) => c.country === "CAN");
  const stress = can?.details.stress;
  const stressN = ctxs.filter((c) => c.details.stress).length;
  const specs = (s as unknown as { stressComponents?: { key: string; weight: number; direction: number; label: string }[] }).stressComponents ?? [];
  const aff = can?.details.affordability as Record<string, number | string | null> | undefined;

  // Known weaknesses, measured.
  const p10rows = proj.filter((p) => p.target === "real_price" && p.horizon === 10).sort((a, b) => b.median - a.median);
  const name = Object.fromEntries(list.map((c) => [c.iso3, c.name]));
  const staleOrigins = qc.find((c) => c.check_id === "freshness.origins");
  const stressCheck = qc.find((c) => c.check_id === "indexes.stress");
  const ledger = books[0]?.ledger;
  const EVENT_WORDS: Record<string, string> = { transaction_slump: "a sales slump", armed_conflict: "an armed conflict", regional_conflict: "a regional conflict", natural_disaster: "a natural disaster", currency_crisis: "a currency crisis" };
  const priced = new Set(list.filter((c) => c.tier === 1).map((c) => c.iso3));
  const unapplied = events.filter((e) => priced.has(e.country) && eventWouldShift(e, library));
  const stressFlag = s.flagRules.MORTGAGE_STRESS;
  // Which stress components push Canada's score up most, and which pulls it down.
  const ranked = (stress?.components ?? []).filter((x) => x.percentile != null).map((x) => ({ ...x, label: specs.find((sp) => sp.key === x.key)?.label ?? x.key }));
  const highs = ranked.filter((x) => x.percentile! >= 75).sort((a, b) => b.weight * b.percentile! - a.weight * a.percentile!).slice(0, 2);
  const low = ranked.filter((x) => x.percentile! < 50).sort((a, b) => a.percentile! - b.percentile!)[0];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Evidence · data read {fmtDay(SNAPSHOT_DATE || run.created_at)} · projection run {fmtDay(run.created_at)}</p>
          <h1>Model validation report</h1>
          <p className="lede">What the projections are for, the data they rest on, how they were tested, how they are watched and where they are weak. Every figure below is read from the same database rows as the rest of the site when the page is built.</p>
          <p className="note">The structure is built to the discipline model-risk guidelines (OSFI E-23, US SR 11-7) ask for: a stated purpose, data lineage, a reasoned method, outcomes tested out of sample, ongoing monitoring and change control. This is not a financial institution&apos;s model and no one independent of the builder has reviewed it; it is the builder&apos;s own report, published so anyone can repeat the tests.</p>
        </div>
      </header>

      <nav className="panel" aria-label="On this page" style={{ marginBottom: 20 }}>
        <p className="note"><a className="link" href="#v-use">1. Intended use and limits</a> · <a className="link" href="#v-inv">2. Model inventory</a> · <a className="link" href="#v-data">3. Data lineage</a> · <a className="link" href="#v-method">4. Method and why</a> · <a className="link" href="#v-out">5. Out-of-sample results</a> · <a className="link" href="#v-quality">6. Quality checks</a> · <a className="link" href="#v-ledger">7. Frozen forecasts</a> · <a className="link" href="#v-canada">8. Canada&apos;s mortgage stress</a> · <a className="link" href="#v-weak">9. Known weaknesses</a> · <a className="link" href="#v-change">10. Change control</a></p>
      </nav>

      <section className="section prose" id="v-use">
        <div className="section-title"><div><h2>1. Intended use and limits</h2></div></div>
        <p><strong>For:</strong> comparing where real (inflation-adjusted) house prices and rents in {list.length} economies may go over one to ten years, with the uncertainty shown; seeing what drives each projection; and testing how a change in interest rates moves it. Users are analysts, journalists, students, buyers, renters, investors and policy readers.</p>
        <p><strong>Not for:</strong> pricing a property, a lending or investment decision, or any financial commitment. The model sees national price indexes, not homes, cities or neighbourhoods, and it has no inputs for housing supply, buyers from abroad or policy measures such as stamp duties. Every projection page says the figures are statistical estimates with published error rates, not advice.</p>
        <ul>{s.limits.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </section>

      <section className="section" id="v-inv">
        <div className="section-title"><div><h2>2. Model inventory</h2></div></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Model</th><th>Type</th><th>Output</th><th>Where it is used</th></tr></thead>
            <tbody>
              <tr><td>House prices and rents</td><td>Pooled ridge regression, one model per horizon (direct multi-horizon), {s.features.length} inputs; blended with a long-run growth anchor and, from 5 years, with a historical analogue</td><td>Real price index paths for {s.units.real_price} markets and rent paths for {s.units.real_rent}, 1 to 10 years, with 50% and 80% bands</td><td>Every country page, overview, compare, indexes</td></tr>
              <tr><td>Dwelling types</td><td>Pooled ridge regression on the type series</td><td>Paths for {s.units.type_price} dwelling-type series</td><td>Country pages</td></tr>
              <tr><td>Rate sensitivity</td><td>Coefficients on the real policy rate and its change, bootstrapped, scaled by household credit</td><td>Change in the path for a sustained rate move</td><td>Rate toggle, compare, live layer</td></tr>
              <tr><td>Event library</td><td>Residuals after past episodes against the shipped forecast, shrunk toward zero</td><td>Typical effect of a conflict, disaster, currency crisis or sales slump</td><td>Live layer</td></tr>
              <tr><td>Mortgage stress index</td><td>Weighted percentile ranks of {specs.length} components</td><td>0 to 100 score for {stressN} markets with enough data</td><td>Country pages, signals</td></tr>
              <tr><td>Persona indexes</td><td>Weighted percentile ranks</td><td>Investor, buyer, renter and seller scores</td><td>Indexes, country pages</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" id="v-data">
        <div className="section-title"><div><h2>3. Data lineage</h2></div><p>Every national observation the site reads, grouped by the source recorded on the row: {int(national.length)} rows for {list.length} economies. City and region series are listed on each country&apos;s cities page.</p></div>
        <div className="prose">
          <p>All inputs are public. A monthly job fetches each source through its own adapter, validates it against coverage gates and stores every row with its source, vintage and fetch time; a source that fails is carried forward from storage and named in the quality report rather than silently dropped. The static copy you are reading is built from those stored rows{SNAPSHOT_DATE ? `, as read on ${fmtDay(SNAPSHOT_DATE)}` : ""}. Descriptions and licences of each source are on the <Link className="link" href="/methodology">methodology page</Link>.</p>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Source (as recorded)</th><th className="r">Economies</th><th className="r">Rows</th><th>First</th><th>Latest actual</th></tr></thead>
            <tbody>{lineage.map(([src, r]) => (
              <tr key={src}><td>{src}</td><td className="r">{int(r.countries.size)}</td><td className="r">{int(r.rows)}</td><td className="mono">{r.first}</td><td className="mono">{r.last}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="section prose" id="v-method">
        <div className="section-title"><div><h2>4. Method and why it was chosen</h2></div></div>
        <ul>
          <li><strong>One pooled model across markets.</strong> Most markets have one or two housing cycles in their history, too few to fit a model each. Pooling {s.units.real_price} markets lets the model learn from many cycles, and ridge shrinkage keeps {s.features.length} correlated inputs ({s.features.slice(0, 4).join(", ")} and others) from over-fitting.</li>
          <li><strong>A separate model per horizon.</strong> Each horizon is fitted directly on what happened that many years later, rather than chaining one-year steps, so errors do not compound.</li>
          <li><strong>Chosen on early years, judged on later ones.</strong> At each horizon the method (model, model blended with a long-run growth anchor, or a baseline) is picked on the earlier half of past forecast dates; the errors quoted below come only from the later half, which the choice never saw. A model is shipped only if it beats the best simple baseline on both halves and by at least {Math.round(MIN_SKILL_MARGIN * 100)}% on the later one; otherwise the page shows the baseline and says so.</li>
          <li><strong>History as a check at long horizons.</strong> From five years out the path is blended with what the most similar market-years in history went on to do ({Object.entries(REALITY_WEIGHTS as Record<string, number>).filter(([, w]) => w > 0).map(([h, w]) => `${Math.round(w * 100)}% at ${h} years`).join(", ")}). The decades the model learned from were flattered by falling interest rates; in the backtest the blend was more accurate than the model alone at each of these horizons, and the table below quotes the blended error.</li>
          <li><strong>Uncertainty from errors, not assumptions.</strong> {s.uncertainty}</li>
          <li><strong>Why a linear model.</strong> Each projection must be explainable on its country page, where the driver chart splits the model&apos;s part term by term and the text adds the historical analogue and the published quarters, and the same coefficients drive the rate toggle in the browser. With one or two cycles per market, a separate model for each country would have too little history to learn from.</li>
        </ul>
      </section>

      <section className="section" id="v-out">
        <div className="section-title"><div><h2>5. Out-of-sample results</h2></div><p>Real house price projections, scored on forecast dates the method selection never saw. The same table, with rents and dwelling types, is on <Link className="link" href="/track-record">Track record</Link>.</p></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th className="r">Horizon</th><th>Shipped method</th><th className="r">Average miss (pts)</th><th className="r">No-change miss</th><th className="r">Skill</th><th className="r">Right direction</th><th className="r">Inside 80% range</th><th className="r">Forecast dates</th><th className="r">Forecasts</th><th>Basis</th></tr></thead>
            <tbody>{price.map((r) => (
              <tr key={r.horizon}><td className="r">{r.horizon}y</td><td className="note">{r.method}</td><td className="r">{fmt(Number(r.mae), 1)}</td><td className="r">{fmt(Number(r.baseline_mae), 1)}</td><td className="r pos">{pctFmt(Number(r.skill_pct))}</td><td className="r">{hit[r.horizon] ? pctFmt(100 * Number(hit[r.horizon].direction_hit), 0) : "–"}</td><td className="r">{pctFmt(Number(r.coverage80), 0)}</td><td className="r">{r.n_origins}</td><td className="r">{int(Number(r.n_records))}</td><td className="note">{r.basis}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="prose">
          <p>{p1 && p10 ? <>One year out the model cut the no-change forecast&apos;s average miss by {pctFmt(Number(p1.skill_pct))}; ten years out by {pctFmt(Number(p10.skill_pct))}, on {p10.n_origins} forecast dates. </> : null}The 80% ranges were set from errors on the selection dates; on the later dates they contained between {pctFmt(Math.min(...cover), 0)} and {pctFmt(Math.max(...cover), 0)} of outcomes, so they are wider than their name. &ldquo;Right direction&rdquo; counts all backtest forecasts, including the selection dates. Long horizons rest on few independent dates, because ten-year windows overlap.</p>
        </div>
      </section>

      <section className="section" id="v-quality">
        <div className="section-title"><div><h2>6. Quality checks</h2></div><p>Two layers: checks the data pipeline runs after every training run, and checks on the built site before it is published.</p></div>
        <div className="stats">
          <div><span>Pipeline checks</span><strong className="num">{qc.length}</strong><small>run {quality.runAt ? fmtDay(quality.runAt) : "–"}</small></div>
          <div><span>Pass</span><strong className="num pos">{n("pass")}</strong><small>no issue found</small></div>
          <div><span>Warn</span><strong className="num" style={{ color: "var(--gold)" }}>{n("warn")}</strong><small>published, with the caveat stated</small></div>
          <div><span>Fail</span><strong className="num neg">{n("fail")}</strong><small>a fail stops publication</small></div>
          <div><span>Site checks</span><strong className="num">{PAGES_CHECKS.length}</strong><small>on every page before it is published</small></div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Pipeline check category</th><th className="r">Checks</th><th className="r">Pass</th><th className="r">Warn</th><th className="r">Info</th><th className="r">Fail</th></tr></thead>
            <tbody>{cats.map((cat) => (
              <tr key={cat}><td>{cat}</td><td className="r">{qc.filter((c) => c.category === cat).length}</td><td className="r">{n("pass", cat)}</td><td className="r">{n("warn", cat)}</td><td className="r">{n("info", cat)}</td><td className="r">{n("fail", cat)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        {warns.length ? <div className="prose"><p>The warnings, as the pipeline wrote them:</p><ul>{warns.map((w) => <li key={w.check_id}><span className="mono">{w.check_id}</span>: {w.summary}</li>)}</ul></div> : null}
        <div className="prose">
          <p>Before the static site is published, a second set of checks reads every built page; one failure stops the release:</p>
          <ul>{PAGES_CHECKS.map((c: { id: string; text: string }) => <li key={c.id}>{c.text}</li>)}</ul>
          <p>Full results: <Link className="link" href="/quality">Data quality</Link>.</p>
        </div>
      </section>

      <section className="section" id="v-ledger">
        <div className="section-title"><div><h2>7. Frozen forecasts</h2></div><p>Backtests can be tuned after the fact, so published projections are also frozen before the outcome exists.</p></div>
        {ledger ? (
          <div className="prose">
            <p>On {fmtDay(ledger.published)}, {int(ledger.n_forecasts)} real price projections for {ledger.n_countries} markets (horizons 1 to 10 years, from the projection run of {fmtDay(ledger.frozen_from.run_created_at)}) were written to <span className="mono">{books[0].file}</span>, SHA-256 <code className="mono" style={{ wordBreak: "break-all" }}>{books[0].sha256}</code>. The site will not build if the file stops matching that hash, and withdrawals ({books[0].withdrawn.length} so far) go in a separate file with a date and reason. The first are scored after {fmtDay(ledger.forecasts.flatMap((f) => f.horizons.map((h) => h.score_after)).sort()[0])}, once BIS has published every quarter of their target year. <Link className="link" href={`/track-record#ledger-${ledger.ledger}`}>See the ledger</Link>.</p>
          </div>
        ) : <p className="note">No ledger frozen yet.</p>}
      </section>

      <section className="section" id="v-canada">
        <div className="section-title"><div><h2>8. Canada&apos;s mortgage-stress view</h2></div><p>A worked example of one index, end to end, from the stored run.</p></div>
        {stress ? (
          <>
            <div className="stats">
              <div><span>Mortgage stress, Canada</span><strong className="num">{Math.round(stress.score)} / 100</strong><small>rank {stress.rank} of {stressN} markets with enough data</small></div>
              {aff?.mortgageRate != null ? <div><span>Mortgage rate used</span><strong className="num">{fmt(Number(aff.mortgageRate), 2)}%</strong><small>{can?.mortgage_rate_source ?? ""}</small></div> : null}
              {aff?.debtService != null ? <div><span>Household debt service</span><strong className="num">{fmt(Number(aff.debtService), 1)}%</strong><small>of disposable income, {String(aff.debtServiceAsOf ?? "")}</small></div> : null}
              {aff?.rentToIncome != null ? <div><span>Rent to income</span><strong className="num">{fmt(Number(aff.rentToIncome), 1)}%</strong><small>two-bedroom rent × 12 ÷ median income</small></div> : null}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Component</th><th className="r">Weight</th><th className="r">Canada</th><th className="r">Stress percentile</th></tr></thead>
                <tbody>{stress.components.map((x) => {
                  const spec = specs.find((sp) => sp.key === x.key);
                  return <tr key={x.key}><td>{spec?.label ?? x.key}</td><td className="r">{Math.round(100 * x.weight)}%</td><td className="r">{x.value == null ? "–" : fmt(x.value, 2)}</td><td className="r">{x.percentile == null ? "–" : Math.round(x.percentile)}</td></tr>;
                })}</tbody>
              </table>
            </div>
            <div className="prose"><p>Each component is ranked across every market with data, turned around where lower means more stress (real wages), and weighted; a market needs at least half the weight to be scored.{stressFlag ? ` A score of ${stressFlag.threshold} or more raises the “${stressFlag.label}” risk flag and downgrades the buyer and investor signals.` : ""}{highs.length ? ` Canada's score is pushed up most by ${highs.map((x) => `${x.label.toLowerCase()} (stress percentile ${Math.round(x.percentile!)})`).join(" and ")}` : ""}{low ? `; ${low.label.toLowerCase()} pulls the other way (percentile ${Math.round(low.percentile!)})` : ""}{highs.length ? "." : ""} <Link className="link" href="/countries/CAN">Canada&apos;s page</Link> shows the full affordability panel.</p></div>
          </>
        ) : <p className="note">Canada has no stress score in this run.</p>}
      </section>

      <section className="section prose" id="v-weak">
        <div className="section-title"><div><h2>9. Known weaknesses</h2></div></div>
        <ul>
          <li><strong>Ten-year evidence is thin.</strong> The ten-year error rests on {p10?.n_origins ?? "–"} forecast dates whose windows overlap ({p10?.basis ?? ""}), so the skill figure is uncertain.</li>
          <li><strong>Outliers are model output.</strong> {p10rows[0] ? <>The strongest ten-year outlook, {name[p10rows[0].country]} at {sgn(p10rows[0].median - 100)}, and the weakest, {name[p10rows.at(-1)!.country]} at {sgn(p10rows.at(-1)!.median - 100)}, are unadjusted by judgement. Pages for the {OUTLIER_RANKS} highest and {OUTLIER_RANKS} lowest carry a note that breaks the figure into its parts and says what the model cannot see.</> : null}</li>
          <li><strong>The live layer is {live.applied ? "current" : "not applied"}.</strong> {live.applied ? `It last ran ${fmtDay(live.appliedAsOf)}.` : `It last ran on ${fmtDay(live.lastRunAt)}, against an earlier run, so no rate move or event is in the published paths${unapplied.length ? `, including ${unapplied.map((e) => `${EVENT_WORDS[e.class] ?? e.class} in ${name[e.country] ?? e.country}`).join(" and ")}, which meets the rule for an adjustment with a clear historical effect` : ""}. Pages that are affected say so.`}</li>
          {staleOrigins ? <li><strong>Some paths start early.</strong> {staleOrigins.summary}.</li> : null}
          {stressCheck ? <li><strong>Stress coverage.</strong> {stressCheck.summary}.</li> : null}
          <li><strong>Rate effects are associations.</strong> The sensitivity behind the rate toggle is pooled across countries and model-implied, not causal.{causal.length ? ` The methodology page sets it beside a causal estimate from identified monetary-policy shocks (United States and euro area), which ${causal.some((x) => x.valid) ? `is clear enough to use for ${causal.filter((x) => x.valid).length} of ${causal.length} area-horizon estimates` : `finds no statistically clear effect in either area, so the toggle keeps the association`}.` : ""}</li>
          <li><strong>No inputs for supply, foreign demand or policy.</strong> National indexes also hide city and segment differences.</li>
          <li><strong>The builder is also the validator.</strong> The code, the stored data and the checks are open so that anyone can repeat the tests.</li>
        </ul>
      </section>

      <section className="section prose" id="v-change">
        <div className="section-title"><div><h2>10. Change control</h2></div></div>
        <ul>
          <li>Every change is a commit in the <a className="link" href="https://github.com/ankitmishra01/global-housing-intelligence">public repository</a>; the test suite runs in CI on every push to main and every pull request, and again before each static rebuild.</li>
          <li>Each monthly training run is kept with its model version ({s.modelVersion} now), data vintage and backtests; method changes are recorded with the test results that justified them in the commit history and the methodology page.</li>
          <li>The static copy is rebuilt monthly from whatever data is readable: the database, or the stored snapshot of the rows the last build read, with the snapshot&apos;s date on every page. It is published only if every site check passes.</li>
          <li>Frozen forecast files are never edited; their hashes are checked on every build, and withdrawals are appended to a separate file.</li>
        </ul>
        <p className="note">Report built from data read {fmtDay(SNAPSHOT_DATE || run.created_at)}; projection run {run.id}; {tier1} markets with official price indexes.</p>
      </section>
    </div>
  );
}
