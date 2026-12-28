import type { Metadata } from "next";
import Link from "next/link";
import { activeEvents, countries, eventLibrary, LIVE_TRIGGERS, liveLog, liveStates, liveStatus, recentEvents } from "@/lib/data";
import { EVENT_LABELS, flagEmoji, fmt, fmtDay, pct } from "@/lib/labels";
import { eventWouldShift, logLineUpdate } from "../../../lib/engine/outlook-notes.js";

export const revalidate = 3600;
export const metadata: Metadata = { title: "Live adjustments" };

const toPct = (logPts: number | null | undefined) => (logPts == null ? null : 100 * (Math.exp(logPts / 100) - 1));

export default async function LivePage() {
  const [list, states, active, recent, log, library, status] = await Promise.all([countries(), liveStates(), activeEvents(), recentEvents(), liveLog(), eventLibrary(), liveStatus()]);
  const byIso = Object.fromEntries(list.map((c) => [c.iso3, c]));
  const moved = [...states].filter((s) => s.shift10_price != null && Math.abs(s.shift10_price) >= 0.05).sort((a, b) => Math.abs(b.shift10_price!) - Math.abs(a.shift10_price!));
  const evidence = (raw: string) => { try { const e = JSON.parse(raw); return Object.entries(e).filter(([k, v]) => k !== "applies" && typeof v !== "object").slice(0, 4).map(([k, v]) => `${k}: ${typeof v === "number" ? fmt(v, 2) : v}`).join(" · "); } catch { return ""; } };
  const lib = (cls: string, target: string, h: number) => library.find((r) => r.class === cls && r.target === target && r.horizon === h);
  const lastRun = status.lastRunAt ? `${fmtDay(status.lastRunAt)}, ${status.lastRunAt.slice(11, 16)} UTC` : null;
  const trigger = status.lastTrigger ? LIVE_TRIGGERS[status.lastTrigger] ?? status.lastTrigger : null;
  const runDay = fmtDay(status.runCreatedAt);
  const eventRows = (rows: typeof active) => rows.map((e) => {
    const l = lib(e.class, "real_price", 3);
    return (
      <tr key={e.id}>
        <td><Link href={`/countries/${e.country}`}>{flagEmoji(byIso[e.country]?.iso2)} {byIso[e.country]?.name ?? e.country}</Link>{byIso[e.country]?.tier === 2 ? <span className="badge" style={{ marginLeft: 6 }}>no price index</span> : null}</td>
        <td>{EVENT_LABELS[e.class] ?? e.class}</td>
        <td className="mono">{e.onset}</td>
        <td className="r">{fmt(e.intensity, 1)} <span className="note">{e.metric}</span></td>
        <td className="r">{l ? `${pct(toPct(l.effect))} ± ${fmt(l.se, 1)} (${l.n_episodes} ep.)` : "–"}</td>
        <td className="note">{evidence(e.evidence)} · {e.source}</td>
      </tr>
    );
  });
  const shifts = (e: (typeof active)[number]) => byIso[e.country]?.tier === 1 && eventWouldShift(e, library);
  const meets = active.filter(shifts), noted = active.filter((e) => !shifts(e));
  const head = <thead><tr><th>Country</th><th>Event</th><th>Since</th><th className="r">Intensity</th><th className="r">Typical 3y price effect</th><th>Evidence</th></tr></thead>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><span className="live-dot" aria-hidden="true" style={status.applied ? undefined : { background: "var(--muted)", boxShadow: "none" }} />Live layer {status.applied ? `· applied to these projections, as of ${status.appliedAsOf}` : lastRun ? `· last ran ${lastRun}${trigger ? ` (${trigger})` : ""} · not applied to these projections` : "· has never run"}</p>
          <h1>What changed, and what it did to the outlook</h1>
          <p className="lede">When it runs, the live layer reads current central bank rates, global news events (GDELT), disaster alerts (GDACS) and exchange rates. Rate moves and detected events then adjust the projections, using effects measured from history.</p>
        </div>
      </header>

      {!status.lastRunAt ? <div className="empty"><h2>The live layer has never run</h2><p>No rate move or event adjusts any projection on this site.</p></div> : !status.applied ? (
        <div className="callout callout--warn" role="note">
          <h2>Nothing on this page changes the published projections</h2>
          <p>The live layer last ran on {lastRun}{trigger ? `, by the ${trigger}` : ""}, against an earlier projection run. The projections on this site come from the run of {runDay}, and the live layer has not run since: its daily job runs on the full deployment, which is paused. So no rate move or event below is applied to any figure on the site. The tables show what that last run recorded.</p>
        </div>
      ) : null}

      <section className="section">
        <div className="section-title"><div><p className="eyebrow">Active events{lastRun ? ` · as recorded ${fmtDay(status.lastRunAt)}` : ""}</p><h2>{status.applied ? "Applied to projections now" : "Would adjust the projections, not applied"}</h2></div><p>{status.applied ? "Each one applies the typical effect of its event class, measured on past episodes." : "Each meets its class rule and past episodes show a clear effect; it would shift the projections once the live layer runs against the current run."}</p></div>
        {meets.length ? <div className="table-wrap"><table className="data-table">{head}<tbody>{eventRows(meets)}</tbody></table></div> : <p className="note">None.</p>}
      </section>

      {noted.length ? (
        <section className="section">
          <div className="section-title"><div><p className="eyebrow">Noted only</p><h2>Detected, with no adjustment by rule</h2></div><p>Ongoing conflicts are already in the data the model trained on; Orange disaster alerts do not move national paths; classes whose past episodes show no clear effect are noted only; economies without a price index have no projection to adjust.</p></div>
          <div className="table-wrap"><table className="data-table">{head}<tbody>{eventRows(noted)}</tbody></table></div>
        </section>
      ) : null}

      <section className="section">
        <div className="section-title"><div><p className="eyebrow">Biggest moves</p><h2>Live change to the 10-year real price path</h2></div><p>{status.applied ? "Rate changes since the projection origin plus active events." : "None: the live layer has no state for the current projection run."}</p></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Country</th><th className="r">Policy rate now</th><th className="r">At origin</th><th className="r">10y price shift</th><th className="r">10y rent shift</th><th>Why</th></tr></thead>
            <tbody>{moved.slice(0, 30).map((s) => (
              <tr key={s.country}>
                <td><Link href={`/countries/${s.country}`}>{flagEmoji(byIso[s.country]?.iso2)} {byIso[s.country]?.name ?? s.country}</Link></td>
                <td className="r">{s.policy_rate_now != null ? `${fmt(s.policy_rate_now, 2)}%` : "–"}</td>
                <td className="r">{s.policy_rate_origin != null ? `${fmt(s.policy_rate_origin, 2)}%` : "–"}</td>
                <td className={`r ${(s.shift10_price ?? 0) < 0 ? "neg" : "pos"}`}>{pct(toPct(s.shift10_price))}</td>
                <td className="r">{pct(toPct(s.shift10_rent))}</td>
                <td className="note">{s.explanation.map((e) => e.text).join(" ")}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="section grid-2">
        <div>
          <div className="section-title"><div><p className="eyebrow">Change log</p><h2>Timeline</h2></div><p>Each line is written once, when a change is first seen, and is not rewritten later. An event&apos;s current status is in the tables above.</p></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Country</th><th>Change</th></tr></thead>
              <tbody>{log.length ? log.map((l) => (
                <tr key={l.id}><td className="mono">{l.date}</td><td>{byIso[l.country]?.name ?? l.country}</td><td>{l.message}{l.delta10 != null ? <span className="note"> ({pct(toPct(l.delta10))} on 10y)</span> : null}{logLineUpdate(l, active, library) ? <span className="note"> {logLineUpdate(l, active, library)}</span> : null}</td></tr>
              )) : <tr><td colSpan={3} className="note">No changes logged yet.</td></tr>}</tbody>
            </table>
          </div>
        </div>
        <div>
          <div className="section-title"><div><p className="eyebrow">Event library</p><h2>How past events moved housing</h2></div></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Event class</th><th className="r">Price 1y</th><th className="r">Price 3y</th><th className="r">Rent 3y</th><th className="r">Episodes</th></tr></thead>
              <tbody>{[...new Set(library.map((r) => r.class))].map((cls) => (
                <tr key={cls}>
                  <td>{EVENT_LABELS[cls] ?? cls}</td>
                  <td className="r">{pct(toPct(lib(cls, "real_price", 1)?.effect))}</td>
                  <td className="r">{pct(toPct(lib(cls, "real_price", 3)?.effect))}</td>
                  <td className="r">{pct(toPct(lib(cls, "real_rent", 3)?.effect))}</td>
                  <td className="r">{lib(cls, "real_price", 3)?.n_episodes ?? "–"}</td>
                </tr>
              ))}</tbody>
            </table>
            <p className="note" style={{ padding: "0 12px 10px" }}>Real price and rent moves versus what the model expected just before each episode, shrunk toward zero when episodes are few. <Link className="link" href="/methodology">Method</Link></p>
          </div>
          <div className="section-title section-title--spaced"><h2>Recently seen</h2></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Country</th><th>Event</th><th>Status</th><th>Last seen</th></tr></thead>
              <tbody>{recent.slice(0, 20).map((e) => <tr key={e.id}><td>{byIso[e.country]?.name ?? e.country}</td><td>{EVENT_LABELS[e.class] ?? e.class}</td><td><span className={`badge ${e.status === "active" ? "badge--flag" : ""}`}>{e.status}</span></td><td className="mono">{e.last_seen}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
