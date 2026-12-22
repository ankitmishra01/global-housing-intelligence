"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { flagEmoji, fmt, PERSONA_ORDER } from "@/lib/labels";

type Spec = { label: string; question: string; components: { key: string; weight: number; direction: number; label: string }[] };
type Row = { country: string; persona: string; score: number; rank: number; components: { key: string; value: number | null; percentile: number | null; weight: number }[] };

// Column labels drop their bracketed detail (kept in the tooltip); headers wrap instead of truncating.
const short = (s: string) => s.split(" (")[0];

export function IndexTable({ specs, rows, names, initial }: { specs: Record<string, Spec>; rows: Row[]; names: Record<string, { name: string; iso2: string }>; initial: string }) {
  const [persona, setPersona] = useState<string>((PERSONA_ORDER as readonly string[]).includes(initial) ? initial : "investor");
  const spec = specs[persona];
  const list = rows.filter((r) => r.persona === persona).sort((a, b) => a.rank - b.rank);
  // Components with no reading for any economy are left out of the table (they still count in the weights note).
  const cols = (spec?.components ?? []).filter((c) => list.some((r) => r.components.find((x) => x.key === c.key)?.percentile != null));
  // The static build pre-renders the default persona; pick up ?persona= from the address on load.
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("persona");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (k && (PERSONA_ORDER as readonly string[]).includes(k)) setPersona(k);
  }, []);
  const select = (k: string) => {
    setPersona(k);
    const url = new URL(window.location.href); url.searchParams.set("persona", k); window.history.replaceState(null, "", url);
  };
  return (
    <>
      <div className="chips" role="tablist" aria-label="Persona">
        {PERSONA_ORDER.map((k) => <button key={k} role="tab" className="chip" aria-selected={persona === k} aria-pressed={persona === k} onClick={() => select(k)}>{specs[k]?.label ?? k}</button>)}
      </div>
      <p className="table-question">{spec?.question}</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="r">#</th><th>Country</th><th className="r">Score</th>
              {cols.map((c) => <th key={c.key} className="r th-wrap" title={c.label}>{short(c.label)}</th>)}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.country}>
                <td className="r num">{r.rank}</td>
                <td className="td-name"><Link href={`/countries/${r.country}`}><span aria-hidden="true">{flagEmoji(names[r.country]?.iso2)}</span> {names[r.country]?.name ?? r.country}</Link></td>
                <td className="r td-score"><span className="score-cell"><span className="meter"><i style={{ width: `${r.score}%` }} /></span><span className="num">{r.score.toFixed(1)}</span></span></td>
                {cols.map((c) => {
                  const part = r.components.find((x) => x.key === c.key);
                  return <td key={c.key} className="r num" title={part?.value != null ? `Raw value: ${fmt(part.value, 2)}` : "No data"}>{part?.percentile != null ? part.percentile.toFixed(0) : "–"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note table-note">
        Columns show each component&apos;s percentile (0 to 100, oriented so higher is better for this persona); hover for the raw value. Weights:{" "}
        {spec?.components.map((c) => `${short(c.label)} ${Math.round(c.weight * 100)}%`).join(" · ")}. Missing components are re-weighted; a score needs at least half the weight.
      </p>
    </>
  );
}
