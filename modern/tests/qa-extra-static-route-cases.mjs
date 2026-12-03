// Additional isolated browser routes, not part of the 44-case live load.
// Each entry selects a fixture role and a single reviewed redirect, if any.
// Dynamic and public/approval URLs use different fixtures and are not counted.
export const extraStaticByRole={
 head_admin:[
  '/', '/admin/management/event-tasks','/admin/management/leadership',
  '/admin/management/promotion-discipline','/admin/management/promotion-tasks',
  '/admin/release','/audit','/exports','/guestlist','/operations','/personnel',
  '/portals','/portals/roles','/sales','/portals/administration/promotion-discipline',
 ],
 administration:[
  '/portals/administration','/portals/administration/chat','/portals/administration/contacts',
  '/portals/administration/counterparties','/portals/administration/modules/ai',
  '/portals/administration/modules/artists/new','/portals/administration/modules/contacts',
  '/portals/administration/modules/logistics','/portals/administration/modules/marketing',
  '/portals/administration/modules/notifications','/portals/administration/modules/permits',
  '/portals/administration/modules/sponsors','/portals/administration/profile',
  '/portals/administration/promotion-tasks','/portals/administration/sales',
 ],
 staff:['/chat','/onboarding'],
 promotion:['/portals/promotion']
}
export const extraStaticAliases={
 '/':'/admin',
 '/admin/management/leadership':'/personnel',
 '/admin/release':'/admin',
 '/portals/administration/contacts':'/portals/administration/counterparties',
 '/portals/roles':'/personnel'
}
export const uncoveredDynamicProtectedRoutes=[
 '/events/:id/command','/portals/:portal','/portals/administration/modules/:slug',
 '/portals/administration/modules/artists/:id','/portals/administration/modules/artists/:id/agreement',
 '/portals/administration/modules/artists/:id/agreement/signing-check/:versionId',
 '/portals/administration/modules/invoices/:id','/portals/administration/modules/invoices/:id/peppol'
]
