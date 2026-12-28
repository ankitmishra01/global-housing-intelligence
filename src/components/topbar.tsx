"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { fmtDay, SNAPSHOT_RUN, snapshotLabel } from "@/lib/labels";

const LABELS: Record<string, string> = {
  "": "Overview", live: "Live", countries: "Countries", indexes: "Indexes", compare: "Compare", scenario: "Scenarios",
  "track-record": "Track record", validation: "Validation report", about: "About this build", ask: "Ask AI", methodology: "Methodology", quality: "Data quality", "api-docs": "API and MCP",
};

// Breadcrumb, live status and actions, styled like the Global Economic Intelligence top bar.
export function Topbar() {
  const path = usePathname();
  // The prerendered home page can report "/index"; it is the overview.
  const parts = path.split("/").filter((p) => p && p !== "index");
  const crumbs = parts.length ? parts.map((p, i) => (i === 0 ? LABELS[p] ?? p : p.toUpperCase().length <= 3 ? p.toUpperCase() : p.replace(/-/g, " "))) : ["Overview"];
  return (
    <div className="topbar">
      <div className="topbar__crumbs">
        <Link href="/">Housing</Link>
        {crumbs.map((c, i) => (
          <span key={i} style={{ display: "contents" }}><span aria-hidden="true">/</span>{i === crumbs.length - 1 ? <strong>{c}</strong> : <span>{c}</span>}</span>
        ))}
      </div>
      {process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? (
        <div className="topbar__actions">
          <span className="topbar__status topbar__status--snapshot" title="Date the data was read from the database, and the projection run it holds"><i aria-hidden="true" />{snapshotLabel()}{SNAPSHOT_RUN ? ` · projections of ${fmtDay(SNAPSHOT_RUN)}` : ""}</span>
          <Link className="topbar__btn topbar__btn--mono" href="/countries">Find economy <kbd>C</kbd></Link>
          <Link className="topbar__btn topbar__btn--mono" href="/methodology">Methodology</Link>
          <Link className="topbar__btn topbar__btn--primary" href="/compare">Compare</Link>
        </div>
      ) : (
        <div className="topbar__actions">
          <span className="topbar__status"><i aria-hidden="true" />Live adjustments · updated daily</span>
          <Link className="topbar__btn" href="/api-docs">API</Link>
          <Link className="topbar__btn" href="/compare">Compare</Link>
          <Link className="topbar__btn topbar__btn--primary" href="/ask">Ask AI</Link>
        </div>
      )}
    </div>
  );
}
