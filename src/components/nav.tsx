"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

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
] as const;

// The static GitHub Pages copy has no server: no scenario re-rendering, Ask AI or API.
const SERVER_ONLY = new Set<string>(["/scenario", "/ask", "/api-docs"]);
const VISIBLE = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? LINKS.filter((l) => !SERVER_ONLY.has(l.href)) : LINKS;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Primary">
      {VISIBLE.map((l) => (
        <Link key={l.href} href={l.href} aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}><span aria-hidden="true">{l.key}</span>{l.label}</Link>
      ))}
    </nav>
  );
}
