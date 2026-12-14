// Run the same routed promotion fixture in the independent signing-stall mode.
process.env.UPT_PROMOTION_SIGNING_ONLY='1'
await import('./qa-promotion-review-pages-browser.mjs')
