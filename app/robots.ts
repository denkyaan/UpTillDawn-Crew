import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/login', '/signup', '/forgot-password', '/verify-email'],
        disallow: [
          '/api/',
          '/admin',
          '/audit',
          '/auth/',
          '/briefings',
          '/chat',
          '/crew',
          '/events',
          '/exports',
          '/incidents',
          '/notifications',
          '/operations',
          '/personnel',
          '/settings',
          '/shifts',
          '/sync',
          '/tasks',
          '/workplaces',
          // These routes publish no indexable content. Authorization still
          // belongs to the application, not to crawler directives.
          '/portals',
          '/maker-mode',
          '/god-mode',
          '/q/',
          '/qr/',
        ],
      },
    ],
    sitemap: 'https://crew.uptilldawn.workers.dev/sitemap.xml',
    host: 'https://crew.uptilldawn.workers.dev',
  }
}
