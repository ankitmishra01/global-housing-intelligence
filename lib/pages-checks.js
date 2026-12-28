// Checks scripts/verify-pages.mjs runs on the built static site before it may be published.
// The validation report lists them from here, so the page and the verifier cannot disagree.
export const PAGES_CHECKS = [
  { id: 'routes', text: 'Every expected page was built: the overview, a page for every economy in the data, live, track record, validation report, about, data quality and methodology.' },
  { id: 'snapshot-label', text: 'Every page carries a "Snapshot of <date>" label with the date the data was read from the database, and no page carries a LIVE badge.' },
  { id: 'live-status', text: 'The live and overview pages state whether the live layer applies to the projection run on the site, and never say "applied to projections now" when it does not.' },
  { id: 'pipeline-quality', text: 'The data pipeline\'s own quality checks for the run on the site include no failure.' },
  { id: 'ledger-hash', text: 'Every frozen forecast file matches its recorded SHA-256, and no recorded hash has been changed or removed since the last commit.' },
  { id: 'ledger-vs-pages', text: 'Where a ledger was frozen from the run on the site, every country page shows the same 10-year real price median as the ledger.' },
  { id: 'outlier-notes', text: 'The pages for the highest and lowest 10-year outlooks carry the note that breaks the figure into its parts.' },
  { id: 'same-number', text: 'The 10-year skill figure on the validation report equals the one on the track record page, and the frozen-forecast count equals the ledger file.' },
  { id: 'wording', text: 'The validation report and about page claim no regulatory approval or independent review of the model, and no page names the builder\'s current employer.' },
];
