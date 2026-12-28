export const TYPE_LABELS: Record<string, string> = {
  house: "Houses (single-family)",
  detached: "Detached",
  semi_detached: "Semi-detached",
  townhouse: "Townhouse / terraced / row",
  condo: "Condos / flats / apartments",
};

export const PERSONA_ORDER = ["investor", "buyer", "renter", "seller"] as const;

export const TARGET_LABELS: Record<string, string> = {
  real_price: "Real house prices",
  nominal_price: "Nominal house prices",
  real_rent: "Real rents",
  nominal_rent: "Nominal rents",
  price_to_rent: "Price-to-rent ratio",
};

// Sign and digits follow the rounded value, so a value that rounds to zero shows as a flat
// "0.0%" (never "+0.0%" or "-0%").
const rounded = (v: number, digits: number) => { const r = Number(v.toFixed(digits)); return r === 0 ? 0 : r; };
// Signed number with the sign taken from the rounded value ("+1.2", "-0.4", "0.0").
export const signedNum = (v: number, digits = 1) => { const r = rounded(v, digits); return `${r > 0 ? "+" : ""}${r.toFixed(digits)}`; };
export const pct = (v: number | null | undefined, digits = 1, signed = true) => {
  if (v == null || !Number.isFinite(v)) return "–";
  const r = rounded(v, digits);
  return `${signed && r > 0 ? "+" : ""}${r.toFixed(digits)}%`;
};

// Index (origin = 100) to percentage change.
export const fromIndex = (index: number | null | undefined) => (index == null ? null : index - 100);

export const fmt = (v: number | null | undefined, digits = 1) =>
  v == null || !Number.isFinite(v) ? "–" : rounded(v, digits).toLocaleString("en", { maximumFractionDigits: digits, minimumFractionDigits: digits });

export const money = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "–" : Math.round(v).toLocaleString("en");

export const flagEmoji = (iso2: string | null | undefined) =>
  iso2 && /^[A-Z]{2}$/.test(iso2) ? String.fromCodePoint(...[...iso2].map((c) => 127397 + c.charCodeAt(0))) : "";

export const EVENT_LABELS: Record<string, string> = {
  armed_conflict: "Armed conflict",
  regional_conflict: "Regional conflict spillover",
  natural_disaster: "Natural disaster",
  currency_crisis: "Currency crisis",
  transaction_slump: "Sales slump",
};

// "2026-12-22" (or a full ISO time) → "22 Dec 2026", read from the string so no time zone moves it.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDay = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
};

// The static build's data dates: when the rows were read from the database, and the projection run.
export const SNAPSHOT_DATE = process.env.NEXT_PUBLIC_SNAPSHOT_DATE || "";
export const SNAPSHOT_RUN = process.env.NEXT_PUBLIC_SNAPSHOT_RUN || "";
export const snapshotLabel = () => (SNAPSHOT_DATE ? `Snapshot of ${fmtDay(SNAPSHOT_DATE)}` : "Snapshot");
