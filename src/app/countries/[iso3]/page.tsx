import type { Metadata } from "next";
import { countries as allCountries } from "@/lib/data";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CountryExplorer, type ExplorerProps } from "@/components/country-explorer";
import { PredictedActualLine } from "@/components/track-record-chart";
import { NarrativeProse } from "@/components/narrative-prose";
import { buildNarrativeInput } from "@/lib/narrative-input";
import { buildCountryNarrative, names } from "../../../../lib/engine/narrative.js";
import { liveGapNote, outlierNote } from "../../../../lib/engine/outlook-notes.js";
import { activeEvents, eventLibrary, liveStatus } from "@/lib/data";
import { liveSignals } from "@/lib/signals-view";
import { applyLive, citySummaries, countryTrackRecord, regionsFor, country, countryPanel, contexts, flags, latestRun, liveShifts, liveState, nationalObservations, personaRows, projections, rebased, sensitivities, indicatorLabels, newerPolicyReading, type IndexComponent, type LiveShift, type LiveState, type Projection, type Sensitivity, type Context } from "@/lib/data";
import { flagEmoji, fmt, money, TYPE_LABELS, signedNum } from "@/lib/labels";
import type { Band, SensMap } from "@/lib/toggle";

export const revalidate = 86400;

// Prerender every Tier 1 country at build time; others (and lowercase codes) render on
// first request and are then cached the same way. The daily live cron revalidates all of them.
export async function generateStaticParams() {
  const list = await allCountries();
  // The static GitHub Pages copy has no server, so every country is built.
  if (process.env.STATIC_EXPORT === "1") return list.map((c) => ({ iso3: c.iso3 }));
  return list.filter((c) => c.tier === 1).map((c) => ({ iso3: c.iso3 }));
}

export async function generateMetadata({ params }: { params: Promise<{ iso3: string }> }): Promise<Metadata> {
  const c = await country((await params).iso3);
  return { title: c ? `${c.name} housing outlook` : "Country" };
}

// Euro area members. One without its own BIS policy series (Bulgaria, in the euro since 2026) uses the ECB rate.
const EURO_AREA = new Set(["AUT", "BEL", "BGR", "CYP", "DEU", "ESP", "EST", "FIN", "FRA", "GRC", "HRV", "IRL", "ITA", "LTU", "LUX", "LVA", "MLT", "NLD", "PRT", "SVK", "SVN"]);
const toPct = (logPts: number) => 100 * (Math.exp(logPts / 100) - 1);
// Index components that follow the live-adjusted projections, as the hero figures do.
const LIVE_COMPONENTS: Record<string, [string, number]> = { proj3Price: ["real_price", 3], proj10Price: ["real_price", 10], proj10Rent: ["real_rent", 10] };

const DRIVERS = ["POP_GROWTH", "URBAN_GROWTH", "URBAN_SHARE", "GDP_PC_GROWTH", "GDP_PC_USD", "INFLATION", "LENDING_RATE", "REAL_RATE", "PRIVATE_CREDIT", "HH_CREDIT", "CREDIT_GAP", "PTI_AVG", "PTR_AVG"];
const NATIONAL = ["AVG_PRICE", "MEDIAN_PRICE", "AVG_RENT", "AVG_RENT_2BR", "VACANCY_RATE", "HOUSING_STARTS", "NEW_HOUSING_PRICE", "MORTGAGE_RATE", "RENT_CPI", "TYPE_PRICE_LEVEL", "SALES_COUNT", "MEDIAN_PSF", "DLD_PRICE_INDEX", "GROSS_YIELD", "CITY_PRICE", "MEDIAN_HH_INCOME"];

const bands = (list: Projection[], target: string, live?: Record<string, Record<number, LiveShift>>): Band[] =>
  applyLive(list.filter((p) => p.target === target).map((p) => ({ horizon: p.horizon, year: p.year, p10: p.p10, p25: p.p25, median: p.median, p75: p.p75, p90: p.p90 })), live?.[target]);
const sensMap = (list: Sensitivity[], target: string): SensMap | undefined => {
  const rows = list.filter((s) => s.target === target);
  return rows.length ? Object.fromEntries(rows.map((s) => [s.horizon, { coef: s.coef, se: s.se, valid: !!s.valid }])) : undefined;
};

// Live shifts move the projection-based index components the same way they move the charts.
function liveComponents(base: Record<string, number | null>, shifts?: Record<string, Record<number, LiveShift>>) {
  if (!shifts) return base;
  const add = (v: number | null, s?: LiveShift) => (v == null || !s ? v : v + s.shift);
  return { ...base, proj3Price: add(base.proj3Price, shifts.real_price?.[3]), proj10Price: add(base.proj10Price, shifts.real_price?.[10]), proj10Rent: add(base.proj10Rent, shifts.real_rent?.[10]) };
}

type RateSens = { householdCreditShare?: number; imputed?: boolean } & Record<string, Record<string, { coef: number; se: number; valid: number }> | number | boolean | undefined>;
function countrySens(rs: RateSens | null | undefined) {
  if (!rs) return null;
  const pick = (t: string): SensMap | undefined => {
    const m = rs[t];
    return m && typeof m === "object" ? Object.fromEntries(Object.entries(m).map(([h, v]) => [Number(h), { coef: v.coef, se: v.se, valid: !!v.valid }])) : undefined;
  };
  return { real_price: pick("real_price"), real_rent: pick("real_rent"), type_price: pick("type_price") };
}

export default async function CountryPage({ params }: { params: Promise<{ iso3: string }> }) {
  const iso3 = (await params).iso3.toUpperCase();
  const c = await country(iso3);
  if (!c) notFound();
  const [run, proj, sens, allFlags, personas, ctxs, { panel, monthly, observations }, labels, live, shiftsAll] = await Promise.all([latestRun(), projections(iso3), sensitivities(), flags(), personaRows(), contexts(), countryPanel(iso3), indicatorLabels(), liveState(iso3), liveShifts(iso3)]);
  const shifts = shiftsAll[iso3];
  const [record, regionList, cities] = await Promise.all([countryTrackRecord(iso3), regionsFor(iso3), citySummaries(iso3)]);
  const ctx = ctxs.find((x) => x.country === iso3);
  const myFlags = allFlags.filter((f) => f.country === iso3);
  // A euro member with no policy series of its own takes the ECB rate (and its monthly history) from Germany.
  const euroProxy = ctx && ctx.policy_rate == null && EURO_AREA.has(iso3) ? ctxs.find((x) => x.country === "DEU") : undefined;
  const [proxyLive, proxyObs] = euroProxy ? await Promise.all([liveState("DEU"), nationalObservations("DEU")]) : [null, []];
  const rateCtx = euroProxy && ctx ? { ...ctx, policy_rate: euroProxy.policy_rate, policy_rate_as_of: euroProxy.policy_rate_as_of } : ctx;
  const liveRate = proxyLive && live ? { ...live, policy_rate_now: proxyLive.policy_rate_now, policy_rate_date: proxyLive.policy_rate_date } : live;
  // An official decision published after the run and the last live job (data/derived/policy-rates-latest.json)
  // stands in for the daily live reading: rate only, no live shift, so the projections are unchanged.
  const official = rateCtx ? newerPolicyReading(euroProxy ? "DEU" : iso3, [rateCtx.policy_rate_as_of, liveRate?.policy_rate_date].filter(Boolean).sort().at(-1)) : null;
  const rateLive: LiveState | null = official
    ? { ...(liveRate ?? { country: iso3, as_of: official.date, run_id: run?.id ?? "", policy_rate_origin: null, rate_delta: null, events: [], shift10_price: null, shift10_rent: null, explanation: [] }), policy_rate_now: official.rate, policy_rate_date: official.date }
    : liveRate;
  // Today's policy rate: the daily live reading when it is newer than the monthly series in the run.
  const liveRateNewer = !!(rateCtx && rateLive?.policy_rate_now != null && rateLive.policy_rate_date && (!rateCtx.policy_rate_as_of || rateLive.policy_rate_date.slice(0, 7) > rateCtx.policy_rate_as_of));
  const rateNow = rateCtx ? {
    policy: liveRateNewer ? rateLive!.policy_rate_now! : rateCtx.policy_rate,
    asOf: liveRateNewer ? rateLive!.policy_rate_date! : rateCtx.policy_rate_as_of,
    mortgage: liveRateNewer && rateCtx.mortgage_rate_source?.startsWith("policy") ? Math.max(0.1, rateLive!.policy_rate_now! + (run?.summary.mortgageSpread ?? 2)) : rateCtx.mortgage_rate,
  } : null;
  // Signal reasons are rebuilt from the stored components (src/lib/signals-view.ts).
  if (ctx) ctx.details = { ...ctx.details, signals: liveSignals({ iso3, ctx, personas, flags: myFlags, proj, shifts, hasQuarterly: !!monthly.REAL_PRICE_Q }) };


  const latest = (indicator: string, opts: { region?: string; type?: string; freq?: string } = {}) =>
    observations.filter((o) => o.indicator === indicator && o.region === (opts.region ?? "") && o.dwelling_type === (opts.type ?? "") && o.frequency === (opts.freq ?? "A") && o.status === "actual").at(-1);

  const drivers = DRIVERS.map((k) => ({ k, o: latest(k) })).filter((d) => d.o);
  // Registry flows show their latest month (or quarter for the DLD index); everything else its latest year.
  const FRESH = ["SALES_COUNT", "MEDIAN_PSF", "DLD_PRICE_INDEX"];
  const nationalRows = observations.filter((o) => NATIONAL.includes(o.indicator) && (FRESH.includes(o.indicator) ? o.frequency !== "A" : o.frequency === "A"));
  const nationalLatest = [...new Map(nationalRows.map((o) => [`${o.indicator}|${o.region}|${o.dwelling_type}`, o])).values()];
  const cityRows = nationalLatest.filter((o) => o.region);
  const nationalTop = nationalLatest.filter((o) => !o.region);

  let explorer: ExplorerProps | null = null;
  if (ctx && run) {
    const typeKeys = Object.keys(ctx.details.types ?? {});
    const priceSens = sens.filter((s) => s.target === "real_price");
    const rentSens = sens.find((s) => s.target === "real_rent");
    const priceLevel = latest("AVG_PRICE") ?? latest("MEDIAN_PRICE");
    const rentLevel = latest("AVG_RENT") ?? latest("AVG_RENT_2BR", { region: "Toronto" }) ?? latest("AVG_RENT", { region: "Dubai", type: "condo" });
    explorer = {
      name: c.name,
      history: {
        price: rebased(panel.PRICE, ctx.origin_year),
        rent: rebased(panel.REAL_RENT, ctx.rent_origin_year),
        types: Object.fromEntries(typeKeys.map((t) => [t, rebased(panel.TYPE_REAL?.[t], ctx.details.types[t].origin)])),
      },
      bands: {
        real_price: bands(proj, "real_price", shifts), nominal_price: bands(proj, "nominal_price", shifts), real_rent: bands(proj, "real_rent", shifts), nominal_rent: bands(proj, "nominal_rent", shifts),
        types: Object.fromEntries(typeKeys.map((t) => [t, bands(proj, `real_price:${t}`, shifts)]).filter(([, b]) => b.length)),
      },
      methods: { price10: proj.find((p) => p.target === "real_price" && p.horizon === 10)?.method ?? "–", rent10: proj.find((p) => p.target === "real_rent" && p.horizon === 10)?.method ?? "–" },
      sens: countrySens(ctx.details.rateSens) ?? { real_price: sensMap(sens, "real_price"), real_rent: sensMap(sens, "real_rent"), type_price: sensMap(sens, "type_price") },
      sensScope: (() => {
        const note = (t: string) => sens.find((x) => x.target === t)?.note ?? "";
        const share = ctx.details.rateSens?.householdCreditShare;
        const scaled = (t: string) => note(t).startsWith("quoted at the median");
        const debt = share != null ? `household credit of ${Math.round(share * 100)}% of GDP${ctx.details.rateSens?.imputed ? " (median used: no BIS series)" : ""}` : "household credit";
        return `Price effects ${scaled("real_price") ? `scale with this country's ${debt}` : "are pooled across countries, because household debt did not clearly change them"}; rent effects ${scaled("real_rent") ? `scale with its ${debt}` : "are pooled"}.`;
      })(),
      sensNotes: { price: priceSens[0]?.note ?? "", rent: rentSens?.note ? "Higher rates can push would-be buyers into renting, so the rent effect's sign is estimated, not assumed." : "", priceValid: priceSens.length > 0 && !!priceSens[0].valid },
      rates: { policy: rateNow!.policy, policyAsOf: rateNow!.asOf, mortgage: rateNow!.mortgage, mortgageSource: ctx.mortgage_rate_source },
      personas: {
        specs: run.summary.personas, components: liveComponents(ctx.details.components, shifts), distributions: run.summary.distributions,
        base: Object.fromEntries(["investor", "buyer", "renter", "seller"].map((k) => [k, personas.find((r) => r.country === iso3 && r.persona === k)?.score ?? null])),
      },
      calculator: {
        price: priceLevel?.value ?? null, priceLabel: priceLevel ? `${labels[priceLevel.indicator]?.label ?? priceLevel.indicator}, ${priceLevel.period} (${priceLevel.source})` : null,
        rent: rentLevel?.value ?? null, rentLabel: rentLevel ? `${labels[rentLevel.indicator]?.label ?? rentLevel.indicator}${rentLevel.region ? `, ${rentLevel.region}` : ""}, ${rentLevel.period} (${rentLevel.source})` : null,
      },
    };
  }

  // Written analysis beside each chart, generated from the stored figures only.
  const narrativeInput = await buildNarrativeInput({ c, ctx: rateCtx, run, live: rateLive, panel, explorer,
    observations: euroProxy ? [...observations, ...proxyObs.filter((o) => o.indicator === "POLICY_RATE" && o.frequency === "M")] : observations, allCountries: await allCountries(),
    flagLabels: myFlags.map((f) => run?.summary.flagRules[f.flag]?.label ?? f.flag), flagIds: myFlags.map((f) => f.flag) });
  const narrative = buildCountryNarrative(narrativeInput) as { headline: string; kpis: { label: string; value: string; period: string }[]; sections: { id: string; title: string; paragraphs: string[]; chart: string | null; sources?: { title: string; publisher?: string; url: string; date?: string }[] }[] };
  // Notes that qualify the headline: an outlier outlook, or an event adjustment not yet applied.
  const [events, library, status] = await Promise.all([activeEvents(), eventLibrary(), liveStatus()]);
  type Note = { id: string; title: string; paragraphs: string[]; parts?: string[]; after?: string[] };
  const notes = ([c.tier === 1 && ctx ? outlierNote(narrativeInput) : null, liveGapNote(narrativeInput, events.filter((e) => e.country === iso3), library, status)] as (Note | null)[]).filter((n): n is Note => !!n);
  const dataYear = ctx?.origin_year ?? (observations.filter((o) => o.frequency === "A" && o.status === "actual").map((o) => o.period).sort().at(-1) ?? "");
  const series = (indicator: string, freq = "A") => observations.filter((o) => o.indicator === indicator && !o.region && !o.dwelling_type && o.frequency === freq && o.status === "actual" && Number(o.period.slice(0, 4)) >= Number(dataYear) - 24).map((o) => ({ period: o.period.slice(0, 4), value: Number(o.value) }));
  const labourSeries = [
    { name: "Unemployment %", color: "var(--line)", points: series("UNEMPLOYMENT") },
    { name: "Household debt service, % of income", color: "var(--gold)", points: series("DSR_HH") },
  ].filter((x) => x.points.length >= 3);
  if (explorer) {
    explorer.narrative = { sections: narrative.sections };
    explorer.drivers = (narrativeInput as { drivers?: { h10?: unknown } }).drivers?.h10 as never ?? null;
    explorer.countryName = names(c.name).short;
    explorer.rateInput = { name: c.name, rates: { policy: rateNow?.policy ?? null, mortgage: rateNow?.mortgage ?? null } };
    explorer.labourSeries = labourSeries;
    explorer.live = live && live.explanation.length ? { asOf: live.as_of, items: live.explanation } : null;
    explorer.signals = ctx?.details.signals;
    explorer.signalDisclaimer = (run?.summary as unknown as { signalDisclaimer?: string })?.signalDisclaimer;
    explorer.regions = regionList;
    explorer.iso3 = iso3;
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><Link href="/countries">Countries</Link> · {c.region}</p>
          <h1>{flagEmoji(c.iso2)} {c.name}</h1>
          <p className="lede">
            {c.tier === 1
              ? `Official house price index from ${panel.PRICE_SOURCE ?? "BIS/OECD"}${c.has_rent ? " and an OECD rent index" : ""}. Projections start in ${ctx?.origin_year ?? "the latest full year"}${ctx && run && ctx.origin_year <= run.summary.latestYear - 2 ? `, the latest year the official index covers${observations.some((o) => (o.region || c.has_national) && Number(o.period.slice(0, 4)) > ctx.origin_year + 1 && o.status === "actual" && ["SALES_COUNT", "MEDIAN_PSF", "AVG_PRICE", "AVG_RENT"].includes(o.indicator)) ? "; newer registry data appears below but is too short to model yet" : "; newer national data is not yet in the public datasets"}` : ""}.`
              : "No official house price index is published for this economy in the BIS or OECD datasets, so prices and rents are not projected. The housing drivers below are what the data supports."}
          </p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <span className={`badge ${c.tier === 1 ? "badge--t1" : ""}`}>Tier {c.tier}</span>
          {c.has_national ? <span className="badge">National agency data</span> : null}
          {myFlags.length ? <span className="badge badge--flag">{myFlags.length} risk flag{myFlags.length > 1 ? "s" : ""}</span> : null}
          {ctx && run && ctx.origin_year <= run.summary.latestYear - 2 ? <span className="badge badge--warn">Price data to {ctx.origin_year}</span> : null}
          {ctx && run && ctx.rent_origin_year != null && ctx.rent_origin_year <= run.summary.latestYear - 2 ? <span className="badge badge--warn">Rent data to {ctx.rent_origin_year}</span> : null}
        </div>
        <HeroStats explorer={explorer} ctx={ctx} live={live} latest={latest} rateNow={rateNow} />
      </header>

      <nav className="country-tools" aria-label="Share and follow">
        <Link className="chip" href={`/countries/${iso3}/brief`}>Share or print brief</Link>
        {process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? null : <>
          <a className="chip" href={`/countries/${iso3}/feed.xml`}>Follow changes (RSS)</a>
          <a className="chip" href={`/api/v1/countries/${iso3}`}>Data as JSON</a>
        </>}
        {cities.length ? <Link className="chip" href={`/countries/${iso3}/cities`}>{cities.length} {cities.length === 1 ? "region" : "cities and regions"}</Link> : null}
      </nav>

      {/* The key figures live in the hero strip above; the brief card carries the one-line headline and the risk flags. */}
      <section className="brief-card" aria-label="Country brief">
        <h2 className="brief-card__headline">{narrative.headline}</h2>
        <p className="brief-card__meta">Data {dataYear}{rateNow?.asOf ? `, rates as of ${rateNow.asOf}` : ""}{live?.as_of ? `, live adjustments ${live.as_of}` : ""}</p>
        {myFlags.length ? (
          <div className="flag-strip">
            <span className="flag-strip__label">{myFlags.length} risk flag{myFlags.length > 1 ? "s" : ""}</span>
            <ul className="flag-strip__chips">
              {myFlags.map((f) => <li key={f.flag} className="flag-chip" title={run?.summary.flagRules[f.flag]?.label}>{FLAG_SHORT[f.flag] ?? run?.summary.flagRules[f.flag]?.label ?? f.flag}<b className="num">{fmt(f.value)}</b></li>)}
            </ul>
            <details className="disclosure disclosure--compact flag-strip__detail">
              <summary>What the flags mean</summary>
              <table className="data-table flag-table">
                <thead><tr><th>Flag</th><th className="r">Reading</th><th className="r">Threshold</th><th className="r">As of</th></tr></thead>
                <tbody>{myFlags.map((f) => <tr key={f.flag}><td>{run?.summary.flagRules[f.flag]?.label ?? f.flag}</td><td className="r num">{fmt(f.value)}</td><td className="r num">{f.threshold}</td><td className="r num">{f.as_of}</td></tr>)}</tbody>
              </table>
            </details>
          </div>
        ) : null}
      </section>

      {notes.map((n) => (
        <aside key={n.id} id={`note-${n.id}`} className="callout" role="note" aria-label={n.title}>
          <h2>{n.title}</h2>
          {n.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          {n.parts?.length ? <ul>{n.parts.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          {n.after?.map((p, i) => <p key={`a${i}`}>{p}</p>)}
        </aside>
      ))}

      {explorer ? <CountryExplorer {...explorer} /> : narrative.sections.map((sec) => (
        <section key={sec.id} className={`section brief-section${sec.chart === "drivers" && drivers.length ? "" : " brief-section--full"}`}>
          <NarrativeProse title={sec.title} paragraphs={sec.paragraphs} sources={sec.sources} collapse />
          {sec.chart === "drivers" && drivers.length ? (
            <div className="brief-section__chart table-wrap">
              <table className="data-table">
                <thead><tr><th>Driver</th><th className="r">Latest</th><th>Year</th></tr></thead>
                <tbody>{drivers.map(({ k, o }) => <tr key={k}><td>{labels[k]?.label ?? k}</td><td className="r">{o!.value > 1000 ? money(o!.value) : fmt(o!.value, 2)}</td><td className="mono">{o!.period}</td></tr>)}</tbody>
              </table>
            </div>
          ) : null}
        </section>
      ))}

      {record ? (
        <section className="section">
          <div className="section-title">
            <div><h2>How the model did here</h2></div>
            <p>Pseudo-out-of-sample backtest: 1-year real price projections made at past dates with only the data available then, against what happened. <Link className="link" href="/track-record">All countries</Link></p>
          </div>
          <div className="grid-2">
            <div className="card"><PredictedActualLine points={record.points} label={`${c.name}: projected versus actual 1-year real price change`} /></div>
            <div className="tile-grid tile-grid--2">
              <div className="tile"><h4 className="tile__label">Average miss</h4><div className="tile__value num">{fmt(record.mae, 1)}<small>pp</small></div><p className="tile__note">percentage points of real price change, 1 year ahead</p></div>
              <div className="tile"><h4 className="tile__label">Right direction</h4><div className="tile__value num">{Math.round(record.hit * 100)}%</div><p className="tile__note">of {record.n} forecasts got up or down right ({record.first + 1}–{record.last + 1})</p></div>
            </div>
          </div>
        </section>
      ) : null}

      {ctx?.details.affordability || ctx?.details.signals ? <AffordabilitySection ctx={ctx} disclaimer={run?.summary && (run.summary as unknown as { signalDisclaimer?: string }).signalDisclaimer} /> : null}

      {nationalTop.length || cityRows.length ? (
        <section className="section">
          <div className="section-title"><div><p className="eyebrow">National agency data</p><h2>From the country&apos;s own housing agencies</h2></div><p>Latest annual readings in local currency, straight from the national source.</p></div>
          {nationalTop.length ? <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Measure</th><th>Type</th><th className="r">Latest</th><th>Year</th><th>Source</th></tr></thead>
              <tbody>{nationalTop.map((o) => (
                <tr key={`${o.indicator}|${o.dwelling_type}`}><td>{labels[o.indicator]?.label ?? o.indicator}</td><td>{o.dwelling_type ? TYPE_LABELS[o.dwelling_type] ?? o.dwelling_type : "All"}</td>
                  <td className="r">{o.value > 1000 ? money(o.value) : fmt(o.value, 2)}</td><td className="mono">{o.period}</td><td className="note">{o.source}</td></tr>
              ))}</tbody>
            </table>
          </div> : null}
        </section>
      ) : null}

      {cities.length ? (
        <section className="section" id="regions">
          <div className="section-title"><div><p className="eyebrow">Cities and regions</p><h2>{cities.length} {cities.length === 1 ? "city or region" : "cities and regions"} with their own data</h2></div><p>Published by national agencies and research providers. <Link className="link" href={`/countries/${iso3}/cities`}>See all {cities.length}, sortable</Link></p></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>City or region</th><th className="r">Price</th><th className="r">1y change</th><th className="r">5y change</th><th className="r">Rent</th><th className="r">Vacancy</th></tr></thead>
              <tbody>{topCities(cities).map((c) => (
                <tr key={c.slug}>
                  <td><Link href={`/countries/${iso3}/${c.slug}`}>{c.name}</Link></td>
                  <td className="r">{c.price ? (c.price.kind === "level" ? money(c.price.value) : fmt(c.price.value, 1)) : "–"}</td>
                  <td className="r">{c.price?.change1y != null ? `${signedNum(c.price.change1y, 1)}%` : "–"}</td>
                  <td className="r">{c.price?.change5y != null ? `${signedNum(c.price.change5y, 1)}%` : "–"}</td>
                  <td className="r">{c.rent ? money(c.rent.value) : "–"}</td>
                  <td className="r">{c.vacancy ? `${c.vacancy.value.toFixed(1)}%` : "–"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {cities.length > 12 ? <p className="note"><Link className="link" href={`/countries/${iso3}/cities`}>All {cities.length} cities and regions</Link></p> : null}
        </section>
      ) : null}

      <section className="section">
        <div className="section-title"><div><p className="eyebrow">Drivers</p><h2>What moves housing here</h2></div><p>Latest annual readings from the World Bank, IMF, BIS and OECD.</p></div>
        {drivers.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Driver</th><th className="r">Latest</th><th>Unit</th><th>Year</th><th>Source</th></tr></thead>
              <tbody>{drivers.map(({ k, o }) => (
                <tr key={k}><td>{labels[k]?.label ?? k}</td><td className="r">{o!.value > 1000 ? money(o!.value) : fmt(o!.value, 2)}</td><td className="note">{labels[k]?.unit}</td><td className="mono">{o!.period}</td><td className="note">{o!.source}</td></tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="note">No driver data loaded yet.</p>}
      </section>
    </div>
  );
}

type Ctx = NonNullable<Awaited<ReturnType<typeof contexts>>[number]>;
// Short chip labels for the risk flags; the full rule is in the tooltip and the flag table.
const FLAG_SHORT: Record<string, string> = { PTI_HIGH: "Price-to-income high", PTR_HIGH: "Price-to-rent high", PRICES_HOT: "Prices running hot", CREDIT_GAP: "Credit gap", RENT_OUTPACING: "Rents outpacing GDP", UNEMPLOYMENT_RISING: "Unemployment rising", WAGE_STAGNATION: "Wages stagnant", MORTGAGE_STRESS: "Mortgage stress", DEBT_SERVICE_HIGH: "Debt service high" };
const STRESS_NAMES: Record<string, string> = { mortgageToIncome: "Mortgage / income", ptiVsHistory: "Price-to-income vs history", debtServiceGap: "Debt service vs average", unemploymentChange12m: "Unemployment change, 12m", realWageGrowth3y: "Real wage growth, 3y", hhDebt: "Household debt % GDP" };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function AffordabilitySection({ ctx }: { ctx: Ctx; disclaimer?: string }) {
  const a = (ctx.details.affordability ?? {}) as Record<string, number | string | boolean | null>;
  const stress = ctx.details.stress;
  const tiles: { label: string; value: string; note?: string | null; warn?: boolean }[] = [
    { label: "House price to income", value: num(a.priceToIncome) != null ? `${num(a.priceToIncome)!.toFixed(1)}×` : "–", note: (a.priceToIncomeBasis as string) ?? "No national price level to compare with income" },
    { label: "Price-to-income vs history", value: num(a.ptiVsHistory) != null ? `${signedNum(num(a.ptiVsHistory)!, 0)}%` : "–", note: "OECD ratio vs its long-run average", warn: (num(a.ptiVsHistory) ?? 0) > 20 },
    { label: "Mortgage payment / income", value: num(a.mortgageToIncome) != null ? `${num(a.mortgageToIncome)!.toFixed(0)}%` : "–", note: (a.mortgageToIncomeBasis as string) ?? null, warn: (num(a.mortgageToIncome) ?? 0) > 30 },
    { label: "Rent / income", value: num(a.rentToIncome) != null ? `${num(a.rentToIncome)!.toFixed(0)}%` : "–", note: (a.rentToIncomeBasis as string) ?? null, warn: (num(a.rentToIncome) ?? 0) > 30 },
    { label: "Household debt service", value: num(a.debtService) != null ? `${num(a.debtService)!.toFixed(1)}% of income` : "–", note: num(a.debtServiceGap) != null ? `${signedNum(num(a.debtServiceGap)!, 1)}pp vs 15-year average (BIS, ${a.debtServiceAsOf})` : "BIS debt service ratio", warn: (num(a.debtServiceGap) ?? 0) >= 2 },
    { label: "Unemployment", value: num(a.unemployment) != null ? `${num(a.unemployment)!.toFixed(1)}%` : "–", note: num(a.unemploymentChange12m) != null ? `${signedNum(num(a.unemploymentChange12m)!, 1)}pp over 12 months${a.unemploymentRising ? " · rising fast" : ""} (${a.unemploymentAsOf})` : null, warn: !!a.unemploymentRising },
    { label: "Real wage growth (3y avg)", value: num(a.realWageGrowth3y) != null ? `${signedNum(num(a.realWageGrowth3y)!, 1)}%` : "–", note: a.wageStagnation ? "Stagnant: 0.5% a year or less (OECD)" : "OECD average annual wages, constant prices", warn: !!a.wageStagnation },
    { label: "Household debt", value: num(a.hhDebt) != null ? `${num(a.hhDebt)!.toFixed(0)}% of GDP` : "–", note: "BIS credit to households" },
  ];
  // Measures with no reading for this economy are left out, and the grid takes 3 or 4 columns so rows stay full.
  const shown = tiles.filter((t) => t.value !== "–");
  const cols = shown.length % 4 && !(shown.length % 3) ? " tile-grid--3" : "";
  return (
    <section className="section">
      <div className="section-title">
        <div><p className="eyebrow">Affordability and mortgage stress</p><h2>Can households carry it?</h2></div>
        <p>Income ratios, debt service, unemployment and wages. Rising unemployment, stagnant wages and high debt service raise mortgage stress and pull the buyer and investor signals down.</p>
      </div>
      {shown.length ? <div className={`tile-grid${cols}`}>
        {shown.map((t) => (
          <div key={t.label} className={`tile${t.warn ? " tile--warn" : ""}`}>
            <h4 className="tile__label">{t.label}</h4>
            <div className="tile__value num">{t.value}</div>
            {t.note ? <p className="tile__note">{t.note}</p> : null}
          </div>
        ))}
      </div> : <p className="note">No affordability measures are published for this economy.</p>}
      {stress ? (
        <div className="card stress-card">
          <div className="card__head"><h3 className="card__title">Mortgage stress index</h3><span className="card__meta">higher is more stress</span></div>
          <p className="stress-card__score"><strong className="num">{stress.score.toFixed(0)}</strong><span className="note"> / 100 · rank {stress.rank} of the economies with enough data</span></p>
          <div className="meter"><i style={{ width: `${stress.score}%`, background: stress.score >= 75 ? "var(--neg)" : "var(--accent)" }} /></div>
          <p className="note">{stress.components.filter((c) => c.percentile != null).map((c) => `${STRESS_NAMES[c.basis] ?? c.basis}: ${c.value} (${Math.round(c.percentile!)}th percentile)`).join(" · ")}</p>
        </div>
      ) : null}
    </section>
  );
}

// Key figures inside the dark hero, as on the economic app's country pages.
function HeroStats({ explorer, ctx, live, latest, rateNow }: { rateNow: { policy: number | null; asOf: string | null; mortgage: number | null } | null; explorer: ExplorerProps | null; ctx: Ctx | undefined; live: Awaited<ReturnType<typeof liveState>>; latest: (indicator: string) => { value: number; period: string } | undefined }) {
  const at = (rows: Band[] | undefined, h: number) => rows?.find((r) => r.horizon === h)?.median;
  const chg = (v: number | undefined) => (v == null ? "–" : `${signedNum(v - 100, 1)}%`);
  const a = (ctx?.details.affordability ?? {}) as Record<string, number | string | boolean | null>;
  const cells: { label: string; value: string; note?: string; tone?: "pos" | "warn" | "neg" }[] = explorer
    ? [
        { label: "Real price, 10y", value: chg(at(explorer.bands.real_price, 10)), note: `3y ${chg(at(explorer.bands.real_price, 3))}` },
        { label: "Real rent, 10y", value: explorer.bands.real_rent.length ? chg(at(explorer.bands.real_rent, 10)) : "–", note: explorer.bands.real_rent.length ? "after inflation" : "no rent index" },
        { label: "Policy rate", value: rateNow?.policy != null ? `${rateNow.policy.toFixed(2)}%` : "–", note: live?.rate_delta != null ? (Math.abs(live.rate_delta) < 0.005 ? `unchanged since ${ctx?.origin_year}` : `${live.rate_delta > 0 ? "▲" : "▼"} ${Math.abs(live.rate_delta).toFixed(2)} since ${ctx?.origin_year}`) : rateNow?.asOf ?? undefined, tone: live?.rate_delta != null && live.rate_delta > 0 ? "warn" : "pos" },
        { label: "Mortgage rate", value: rateNow?.mortgage != null ? `${rateNow.mortgage.toFixed(2)}%` : "–", note: ctx?.mortgage_rate_source?.startsWith("policy") ? "policy + 2.0pp proxy" : "national series" },
        { label: "Unemployment", value: typeof a.unemployment === "number" ? `${a.unemployment.toFixed(1)}%` : "–", note: typeof a.unemploymentChange12m === "number" ? `${signedNum(a.unemploymentChange12m, 1)}pp in 12m` : undefined, tone: a.unemploymentRising ? "neg" : "pos" },
        { label: "Mortgage stress", value: ctx?.details.stress ? `${ctx.details.stress.score.toFixed(0)}/100` : "–", note: ctx?.details.stress ? `rank ${ctx.details.stress.rank}` : "not enough data", tone: (ctx?.details.stress?.score ?? 0) >= 75 ? "neg" : (ctx?.details.stress?.score ?? 0) >= 60 ? "warn" : "pos" },
      ]
    : [
        { label: "Population growth", value: latest("POP_GROWTH") ? `${fmt(latest("POP_GROWTH")!.value, 1)}%` : "–", note: latest("POP_GROWTH")?.period },
        { label: "Urban population growth", value: latest("URBAN_GROWTH") ? `${fmt(latest("URBAN_GROWTH")!.value, 1)}%` : "–", note: latest("URBAN_GROWTH")?.period },
        { label: "Inflation", value: latest("INFLATION") ? `${fmt(latest("INFLATION")!.value, 1)}%` : "–", note: latest("INFLATION")?.period },
        { label: "GDP per head", value: latest("GDP_PC_USD") ? `$${Math.round(latest("GDP_PC_USD")!.value).toLocaleString("en")}` : "–", note: latest("GDP_PC_USD")?.period },
        { label: "Lending rate", value: latest("LENDING_RATE") ? `${fmt(latest("LENDING_RATE")!.value, 1)}%` : "–", note: latest("LENDING_RATE")?.period },
        { label: "Private credit", value: latest("PRIVATE_CREDIT") ? `${latest("PRIVATE_CREDIT")!.value.toFixed(0)}% GDP` : "–", note: latest("PRIVATE_CREDIT")?.period },
      ];
  return (
    <div className="hero-stats">
      {cells.map((c) => (
        <div key={c.label}><span>{c.label}</span><strong className="num">{c.value}</strong>{c.note ? <small className={c.tone === "neg" ? "neg-on-ink" : c.tone === "warn" ? "warn-on-ink" : undefined}>{c.note}</small> : null}</div>
      ))}
    </div>
  );
}

// Preview on the country page: the 12 cities with the richest data (price, rent and vacancy first), then alphabetical.
function topCities<T extends { name: string; price: unknown; rent: unknown; vacancy: unknown; indicators: string[] }>(list: T[]) {
  const score = (c: T) => (c.price ? 4 : 0) + (c.rent ? 2 : 0) + (c.vacancy ? 1 : 0) + c.indicators.length / 100;
  return [...list].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name)).slice(0, 12);
}
