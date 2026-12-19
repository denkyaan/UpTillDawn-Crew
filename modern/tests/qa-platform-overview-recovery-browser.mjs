// Reuse the platform's localized Admin/Administration routes with blocked reads.
process.env.UPT_PLATFORM_OVERVIEW_READ_ONLY='1'
await import('./qa-platform-assets-pagination-browser.mjs')
