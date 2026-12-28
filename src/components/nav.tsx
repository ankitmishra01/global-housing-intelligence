"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// 14px line icons, as in the Global Economic Intelligence rail.
const ICONS: Record<string, React.ReactNode> = {
  "/": <><rect x="2" y="2" width="4.5" height="4.5" rx="1" /><rect x="9.5" y="2" width="4.5" height="4.5" rx="1" /><rect x="2" y="9.5" width="4.5" height="4.5" rx="1" /><rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1" /></>,
  "/live": <polyline points="1.5,8 4.5,8 6.5,3.5 9.5,12.5 11.5,8 14.5,8" />,
  "/countries": <><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14M8 2C6.2 3.7 5.4 5.7 5.4 8s.8 4.3 2.6 6" /></>,
  "/indexes": <><path d="M2.5 13.5V9M6.2 13.5V5.5M9.8 13.5V7.5M13.5 13.5V2.5" /></>,
  "/track-record": <><circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="3" /><circle cx="8" cy="8" r=".6" /></>,
  "/compare": <><path d="M2.5 5h9M9 2.5 11.5 5 9 7.5M13.5 11h-9M7 8.5 4.5 11 7 13.5" /></>,
  "/scenario": <><path d="M3 2.5v11M8 2.5v11M13 2.5v11" /><circle cx="3" cy="10" r="1.4" /><circle cx="8" cy="5.5" r="1.4" /><circle cx="13" cy="9" r="1.4" /></>,
  "/ask": <path d="M8 1.8 9.3 6.7 14.2 8 9.3 9.3 8 14.2 6.7 9.3 1.8 8 6.7 6.7z" />,
  "/methodology": <><path d="M3 2.5h7l3 3v8H3z" /><path d="M5.5 8h5M5.5 10.5h5" /></>,
  "/api-docs": <path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" />,
  "/validation": <><path d="M3 2.5h10v11H3z" /><path d="m5.3 6 1.2 1.2 2.2-2.4M5.3 10.5h5.4" /></>,
  "/about": <><circle cx="8" cy="8" r="6" /><path d="M8 7.2v4M8 4.8v.2" /></>,
  "/quality": <><path d="M8 1.8 13.5 4v4c0 3-2.4 5.3-5.5 6.2C4.9 13.3 2.5 11 2.5 8V4z" /><path d="m5.6 8 1.7 1.7 3.2-3.4" /></>,
};

const LINKS = [
  { href: "/", label: "Overview", key: "O" },
  { href: "/live", label: "Live", key: "L" },
  { href: "/countries", label: "Countries", key: "C" },
  { href: "/indexes", label: "Indexes", key: "I" },
  { href: "/track-record", label: "Track record", key: "T" },
  { href: "/compare", label: "Compare", key: "V" },
  { href: "/scenario", label: "Scenarios", key: "S" },
  { href: "/ask", label: "Ask AI", key: "A" },
  { href: "/methodology", label: "Methodology", key: "M" },
  { href: "/api-docs", label: "API and MCP", key: "P" },
  { href: "/quality", label: "Data quality", key: "Q" },
  { href: "/validation", label: "Validation report", key: "R" },
  { href: "/about", label: "About this build", key: "B" },
] as const;

// The static GitHub Pages copy has no server: no scenario re-rendering, Ask AI or API.
const SERVER_ONLY = new Set<string>(["/scenario", "/ask", "/api-docs"]);
const VISIBLE = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? LINKS.filter((l) => !SERVER_ONLY.has(l.href)) : LINKS;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Primary">
      {VISIBLE.map((l) => (
        <Link key={l.href} href={l.href} aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}>
          <svg className="ic" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[l.href]}</svg>
          <b>{l.label}</b>
          <span aria-hidden="true">{l.key}</span>
        </Link>
      ))}
    </nav>
  );
}
