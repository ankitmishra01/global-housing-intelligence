import { runs } from "../../lib/engine/narrative.js";

export type ProseSource = { title: string; publisher?: string; url: string; date?: string };

const Rich = ({ text }: { text: string }) => <>{runs(text).map((r: { bold: boolean; text: string }, j: number) => (r.bold ? <strong key={j}>{r.text}</strong> : <span key={j}>{r.text}</span>))}</>;

// Sentence split for the summary: a full stop, question or exclamation mark followed by a space and a capital.
// Decimals ("19.3%") have no space after the point, so they never split.
const sentences = (p: string) => p.split(/(?<=[.!?])\s+(?=[A-Z"“(])/);

// Splits the generated paragraphs into a short lead (the first `lead` sentences) and the rest,
// so the rest reads on from the lead when the disclosure is opened. No text is dropped or rewritten.
export function splitLead(paragraphs: string[], lead = 2) {
  if (!paragraphs.length) return { summary: "", rest: [] as string[] };
  const first = sentences(paragraphs[0]);
  const summary = first.slice(0, lead).join(" ");
  const tail = first.slice(lead).join(" ");
  return { summary, rest: [...(tail ? [tail] : []), ...paragraphs.slice(1)] };
}

export function SourceList({ sources }: { sources?: ProseSource[] }) {
  if (!sources?.length) return null;
  return (
    <details className="disclosure disclosure--sources">
      <summary>Sources ({sources.length})</summary>
      <ol>
        {sources.map((s) => (
          <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>{s.publisher ? `, ${s.publisher}` : ""}{s.date ? ` (${s.date})` : ""}</li>
        ))}
      </ol>
    </details>
  );
}

// Paragraphs from the narrative generator; **marked** figures render in bold. With `collapse`, the
// first two sentences stay visible and the rest sits behind "Read the analysis"; curated notes carry
// their sources, listed behind "Sources (n)".
export function NarrativeProse({ paragraphs, title, sources, collapse = false }: { paragraphs: string[]; title?: string; sources?: ProseSource[]; collapse?: boolean }) {
  const { summary, rest } = collapse ? splitLead(paragraphs) : { summary: "", rest: paragraphs };
  return (
    <div className="brief-prose">
      {title ? <h3 className="brief-prose__title">{title}</h3> : null}
      {collapse ? <p className="brief-prose__lead"><Rich text={summary} /></p> : null}
      {collapse && rest.length ? (
        <details className="disclosure">
          <summary>Read the analysis</summary>
          {rest.map((p, i) => <p key={i}><Rich text={p} /></p>)}
        </details>
      ) : null}
      {!collapse ? rest.map((p, i) => <p key={i}><Rich text={p} /></p>) : null}
      <SourceList sources={sources} />
    </div>
  );
}
