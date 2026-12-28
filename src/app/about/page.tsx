import type { Metadata } from "next";
import Link from "next/link";
import { backtests, contexts, countries, latestRun, nationalObservations, qualityChecks } from "@/lib/data";
import { ledgers } from "@/lib/ledger";
import { fmtDay, SNAPSHOT_DATE } from "@/lib/labels";
import { PAGES_CHECKS } from "../../../lib/pages-checks.js";

export const revalidate = 86400;
export const metadata: Metadata = {
  title: "About this build",
  description: "What Global Housing Intelligence shows about the person who built it: official data turned into tested, explained projections, with the record kept in public.",
};

const int = (v: number) => v.toLocaleString("en-US");

export default async function AboutPage() {
  const [run, list, bt, quality, ctxs] = await Promise.all([latestRun(), countries(), backtests(), qualityChecks(), contexts()]);
  const national = (await Promise.all(list.map((c) => nationalObservations(c.iso3)))).flat();
  const sources = new Set(national.map((o) => o.source)).size;
  const tier1 = list.filter((c) => c.tier === 1).length;
  const p1 = bt.find((r) => r.target === "real_price" && r.horizon === 1), p10 = bt.find((r) => r.target === "real_price" && r.horizon === 10);
  const qc = quality.checks, fails = qc.filter((c) => c.severity === "fail").length;
  const book = ledgers()[0];
  const can = ctxs.find((c) => c.country === "CAN")?.details.stress;
  const stressN = ctxs.filter((c) => c.details.stress).length;
  const features = run?.summary.features.length ?? 0;

  const tiles: { label: string; big: string; text: string; href: string }[] = [
    { label: "Official observations", big: int(national.length), text: `for ${list.length} economies, from ${sources} recorded sources, in one database`, href: "/validation#v-data" },
    { label: "Skill ten years out", big: p10 ? `${Number(p10.skill_pct).toFixed(1)}%` : "–", text: `less error than a no-change forecast${p1 ? ` (${Number(p1.skill_pct).toFixed(1)}% one year out)` : ""}, on past dates the model never saw`, href: "/track-record" },
    { label: "Automated checks", big: int(qc.length + PAGES_CHECKS.length), text: `on the data and the built site; ${fails ? `${fails} failing` : "none failing"} in the run shown`, href: "/validation#v-quality" },
    { label: "Frozen forecasts", big: book ? int(book.ledger.n_forecasts) : "–", text: book ? `frozen on ${fmtDay(book.ledger.published)} with a SHA-256 hash, to be scored against BIS data` : "to be frozen with a hash before the outcome", href: "/track-record" },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">About this build</p>
          <h1>What this build shows</h1>
          <p className="lede">Global Housing Intelligence was built by <a className="link" href="https://www.ankitmishra.ca">Ankit Mishra</a>, an economist and AI builder, to show one thing end to end: messy official statistics turned into projections anyone can check, with the method explained, the errors published and the forecasts kept on the record.</p>
        </div>
      </header>

      <div className="stats" aria-label="The build in four numbers">
        {tiles.map((t) => (
          <div key={t.label}><span>{t.label}</span><strong className="num">{t.big}</strong><small>{t.text} · <Link href={t.href} style={{ color: "inherit", textDecoration: "underline" }}>check</Link></small></div>
        ))}
      </div>

      <section className="section">
        <div className="section-title"><div><h2>What it shows</h2></div><p>Four kinds of work, each with the page where you can check it.</p></div>
        <div className="grid-2">
          <article className="panel">
            <h3>Data engineering</h3>
            <p>Price, rent, credit, income and interest-rate series from the BIS, the OECD, the IMF, the World Bank and national agencies, harmonised into one database for {list.length} economies ({tier1} with official house price indexes), with coverage gates, freshness checks and cross-source comparisons on every refresh.</p>
            <p><Link className="link" href="/validation#v-data">See the data lineage</Link></p>
          </article>
          <article className="panel">
            <h3>Economics</h3>
            <p>Affordability and mortgage stress measured the same way across markets.{can ? ` Canada scores ${Math.round(can.score)} out of 100 on the mortgage stress index, ${can.rank === 1 ? "the highest" : `rank ${can.rank}`} of ${stressN} markets with enough data, and every component behind that figure is published.` : ""} Interest-rate effects are estimated two ways, as an association and from identified monetary-policy shocks, and labelled for what they are.</p>
            <p><Link className="link" href="/validation#v-canada">Canada&apos;s mortgage-stress view</Link></p>
          </article>
          <article className="panel">
            <h3>Forecasting tested against reality</h3>
            <p>A pooled model with {features} inputs, chosen on early years and scored only on later years it never saw, shipped only where it beats a simple baseline, with the uncertainty taken from its own past errors. Published projections are frozen with a hash before the outcome exists.</p>
            <p><Link className="link" href="/track-record">See the track record</Link></p>
          </article>
          <article className="panel">
            <h3>AI-built, with quality gates</h3>
            <p>Written with Claude Code. Statistical code produces every number and the page only renders it; an AI may explain a number but never makes one up. Nothing is published unless the data pipeline&apos;s checks and the {PAGES_CHECKS.length} checks on the built site pass.</p>
            <p><Link className="link" href="/validation">Read the validation report</Link></p>
          </article>
        </div>
      </section>

      <section className="section prose">
        <div className="section-title"><div><h2>How it was built</h2></div></div>
        <p>One person, working with Claude Code as the engineer. The AI wrote most of the code; the economist set the questions, chose the methods, read the results against the sources and decided what could be published. The working rules:</p>
        <ul>
          <li><strong>No typed numbers.</strong> Every figure on the site is computed from the stored data when the page is built, including the figures on this page.</li>
          <li><strong>Test on what the model never saw.</strong> Methods are chosen on early forecast dates and their errors quoted on later ones.</li>
          <li><strong>Say what the model cannot see.</strong> Where an outlook is extreme, or an event is not yet in a projection, the page says so in plain words.</li>
          <li><strong>Freeze predictions before the outcome.</strong> Forecast files are published with a SHA-256 hash and never edited; withdrawals go in a separate file with the date and reason.</li>
          <li><strong>Be honest about freshness.</strong> Every page carries the date its data was read{SNAPSHOT_DATE ? ` (${fmtDay(SNAPSHOT_DATE)} for this copy)` : ""}, and the live layer says when it is not applied.</li>
        </ul>
        <p>The code, the stored data snapshot and the checks are open: <a className="link" href="https://github.com/ankitmishra01/global-housing-intelligence">source code</a>. A sister project applies the same approach to the wider economy: <a className="link" href={process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? "https://ankitmishra01.github.io/global-economic-intelligence/" : "https://g20-gamma.vercel.app"}>Global Economic Intelligence</a>.</p>
      </section>

      <section className="section prose">
        <div className="section-title"><div><h2>Who built it</h2></div></div>
        <p><strong>Ankit Mishra</strong> is an economist and AI builder. His work spans economic analysis, strategy and venture building, from research for the OECD and the IEA to growth roles at venture-backed startups in data and fintech. He builds and runs teams of AI agents that turn public and firm-level data into decisions, and teaches as an Entrepreneur-in-Residence at Ivey Business School and a mentor at Sciences Po.</p>
        <p><a className="link" href="https://www.ankitmishra.ca">ankitmishra.ca</a> · <a className="link" href="https://github.com/ankitmishra01">GitHub</a></p>
      </section>
    </div>
  );
}
