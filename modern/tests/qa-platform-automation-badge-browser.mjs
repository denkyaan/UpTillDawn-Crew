// Exercise the rendered Admin automation warning in all four locales.
process.env.UPT_PLATFORM_AUTOMATION_BADGE_ONLY='1'
await import('./qa-platform-assets-pagination-browser.mjs')
