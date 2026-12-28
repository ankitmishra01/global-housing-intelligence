// Plain-language notes shown on a country page when a headline needs qualifying:
//  - outlier: the 10-year real price outlook is among the three highest or lowest of the markets
//    with official price data. The note splits the figure into what the model, the historical
//    analogue and the published quarters each contribute, and says what the model cannot see.
//  - live: an event the live layer flagged meets its rule for an adjustment, but the live layer has
//    not run against the current projection run, so the adjustment is not in the published path.
// Every number comes from the narrative input (the stored run) and the stored events; nothing is
// typed here. Rule: OUTLIER_RANKS from either end.
import { isSignificant } from '../live/shifts.js';
import { names } from './narrative.js';

export const OUTLIER_RANKS = 3;

// An event the live layer would turn into a shift: it meets its class rule (evidence.applies) and
// the class's past effect is statistically clear for prices or rents (the live layer's own test).
export function eventWouldShift(e, library) {
  let ev = {};
  try { ev = typeof e.evidence === 'string' ? JSON.parse(e.evidence || '{}') : (e.evidence ?? {}); } catch { /* keep empty */ }
  const lib = library.map(r => ({ ...r, effect: Number(r.effect), se: Number(r.se) }));
  return !!ev.applies && (isSignificant(lib, e.class, 'real_price') || isSignificant(lib, e.class, 'real_rent'));
}

const FEATURE_WORDS = {
  'own 1y real growth': 'last year\'s real price change', 'own 3y average real growth': 'the three-year real price trend',
  'price-to-income vs trailing 20 years': 'prices against incomes', 'price-to-rent vs trailing 20 years': 'prices against rents',
  'real policy rate': 'the real policy rate', 'policy rate change': 'the latest policy rate change', 'household credit change (3y)': 'household credit over three years',
  'credit-to-GDP gap': 'the credit-to-GDP gap', 'population growth': 'population growth', 'real GDP growth': 'real GDP growth',
  'unemployment change (1y)': 'the change in unemployment', 'real wage growth': 'real wage growth', 'household debt-service gap': 'household debt service',
};

const finite = v => typeof v === 'number' && Number.isFinite(v);
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
const signed = v => `${v >= 0 ? '+' : '−'}${f1(Math.abs(v))}%`;
const pts = v => `${f1(Math.abs(v))} points`;
const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? ''); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };

export function outlierNote(input) {
  const t = input?.tier1, h10 = input?.price?.h10, d = input?.drivers?.h10;
  if (!t || !h10 || !finite(h10.median) || !finite(t.priceRank) || !finite(t.priceRankLow)) return null;
  const top = t.priceRank <= OUTLIER_RANKS, bottom = t.priceRankLow <= OUTLIER_RANKS;
  if (!top && !bottom) return null;
  const n = names(input.name), subject = n.subject;
  const rankText = top ? (t.priceRank === 1 ? 'the highest' : `the ${ordinal(t.priceRank)} highest`) : (t.priceRankLow === 1 ? 'the lowest' : `the ${ordinal(t.priceRankLow)} lowest`);
  const paragraphs = [`${n.Possessive} 10-year real price outlook, ${signed(h10.median)} with an 80% range from ${signed(h10.p10)} to ${signed(h10.p90)}, is ${rankText} of ${t.count} markets with official price data (median ${signed(t.medianPrice10)}). It is the model's output with no judgement applied on top, so here is what it is made of.`];
  const parts = [];
  const rl = d?.reality;
  if (d && rl) {
    parts.push(`${pts(rl.share)} from history: the ${rl.n} market-years most like ${subject} today, by recent price momentum, real interest rates and credit growth, ${rl.analogPct >= 0 ? 'gained' : 'lost'} ${f1(Math.abs(rl.analogPct))}% on average over the next decade (most between ${signed(rl.p10Pct)} and ${signed(rl.p90Pct)}). This view carries ${Math.round(rl.weight * 100)}% of the weight.`);
    parts.push(`${pts(d.totalPct - rl.share)} from the pooled regression model, whose own reading is ${signed(rl.modelPct)}, at ${Math.round((1 - rl.weight) * 100)}% weight.`);
  } else if (d) {
    parts.push(`${pts(d.totalPct)} from the pooled regression model.`);
  }
  const dv = input.drivers ?? {};
  if (finite(dv.rebaseGap10) && Math.abs(dv.rebaseGap10) >= 0.1) {
    const nc = input.nowcast;
    parts.push(`${dv.rebaseGap10 >= 0 ? '' : 'minus '}${pts(dv.rebaseGap10)} from the ${dv.rebaseQuarters ?? ''} published quarter${dv.rebaseQuarters === 1 ? '' : 's'} of ${dv.rebaseYear ?? input.originYear + 1}${nc && finite(nc.changePct) ? ` (the latest, ${nc.quarter}, sits ${f1(Math.abs(nc.changePct))}% ${nc.changePct >= 0 ? 'above' : 'below'} the ${input.originYear} average)` : ''}, which shift the whole path.`);
  }
  if (finite(dv.liveAdj10) && Math.abs(dv.liveAdj10) >= 0.1) parts.push(`${dv.liveAdj10 >= 0 ? '' : 'minus '}${pts(dv.liveAdj10)} from live adjustments for rates and events.`);
  const hp = input.history?.price;
  const why = [];
  const lift = d?.features?.filter(f => f.contribution > 0).sort((a, b) => b.contribution - a.contribution)[0];
  const sink = d?.features?.filter(f => f.contribution < 0).sort((a, b) => a.contribution - b.contribution)[0];
  const lead = top ? lift : sink;
  if (hp && finite(hp.belowPeak) && hp.belowPeak >= 15 && top) why.push(`Real prices in ${input.originYear} were ${f1(hp.belowPeak)}% below their ${hp.peakYear} peak. In the training data, markets coming off falls like this have tended to recover over the following decade, and both views lean on that pattern${lead ? `: the model's largest single lift is ${FEATURE_WORDS[lead.name] ?? lead.name} (${pts(lead.contribution)})` : ''}.`);
  else if (lead) why.push(`The model's largest single ${top ? 'lift' : 'drag'} is ${FEATURE_WORDS[lead.name] ?? lead.name} (${lead.contribution >= 0 ? '+' : '−'}${pts(lead.contribution)}).`);
  why.push('The model reads price momentum, valuations against incomes and rents, interest rates, credit, unemployment, wages, growth and population. It has no inputs for new housing supply, for demand from buyers abroad, or for policy measures such as stamp duties and purchase restrictions, so it cannot see market-specific reasons why this outlook might prove too high or too low.');
  return { id: 'outlier', title: `Why ${n.possessive} outlook stands out`, paragraphs, parts, after: why };
}

// events: active events for this country (stored rows); library: event_library rows of the run;
// live: liveStatus(). Returns a note for events that meet their rule but are not applied.
export function liveGapNote(input, events, library, live) {
  if (!live || live.applied || !events?.length) return null;
  const rows = [];
  for (const e of events) {
    if (!eventWouldShift(e, library)) continue;
    let ev = {};
    try { ev = JSON.parse(e.evidence || '{}'); } catch { /* keep empty */ }
    const l3 = library.find(r => r.class === e.class && r.target === 'real_price' && r.horizon === 3);
    const effect = l3 ? 100 * (Math.exp(Number(l3.effect) / 100) - 1) : null;
    if (e.class === 'transaction_slump') {
      rows.push(`Registered sales${ev.region ? ` in ${ev.region}` : ''} over the three months to ${ev.months?.at(-1) ?? e.onset.slice(0, 7)} were ${f1(Math.abs(ev.yoyPct ?? e.intensity))}% ${(ev.yoyPct ?? e.intensity) < 0 ? 'below' : 'above'} a year earlier, which meets the site's sales-slump rule (a fall of 25% or more).${effect != null ? ` After past slumps, real prices ran ${f1(Math.abs(effect))}% ${effect < 0 ? 'below' : 'above'} what the model expected over three years (± ${f1(Number(l3.se))} points, ${l3.n_episodes} episodes).` : ''}`);
    } else {
      rows.push(`${e.class.replace(/_/g, ' ')} since ${e.onset} meets the live layer's rule for an adjustment${effect != null ? ` (typical effect ${signed(effect)} on real prices over three years, ${l3.n_episodes} episodes)` : ''}.`);
    }
  }
  if (!rows.length) return null;
  return {
    id: 'live-gap', title: 'Not yet in this projection',
    paragraphs: rows,
    after: [`That adjustment is not in the figures on this page. The live layer applies it, but it last ran on ${day(live.lastRunAt)}, against an earlier projection run, and has not run since the current run of ${day(live.runCreatedAt)}. Read the projection as excluding it.`],
  };
}

// A change-log line is written once, when an event is first seen, and never rewritten. When it
// said "no extra adjustment" but the event has since met its rule (an event_update line records
// that from now on), say so beside it so the log does not contradict the event tables.
export function logLineUpdate(line, events, library) {
  if (line?.kind !== 'event_start' || !/no extra adjustment/.test(line.message ?? '')) return null;
  const now = (events ?? []).find(e => e.country === line.country && line.message.toLowerCase().includes(String(e.class).replace(/^transaction_/, 'sales ').replace(/_/g, ' ')) && eventWouldShift(e, library));
  return now ? 'Later runs found it meets the rule for an adjustment (not applied to the current projections; see the country page).' : null;
}
