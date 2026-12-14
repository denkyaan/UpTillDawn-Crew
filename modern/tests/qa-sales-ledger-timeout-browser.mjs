// Reuse the signed-shaped, synthetic sales fixture for ledger outages.
process.env.UPT_SALES_LEDGER_READS_ONLY='1'
process.env.UPT_SALES_SCOPE_BROWSER_PORT='55333'
await import('./qa-sales-filter-retry-browser.mjs')
