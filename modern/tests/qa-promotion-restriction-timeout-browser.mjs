// Reuse the routed promotion fixture to isolate stalled read-only checks.
process.env.UPT_PROMOTION_RESTRICTION_READS_ONLY='1'
await import('./qa-promotion-assignment-scope-browser.mjs')
