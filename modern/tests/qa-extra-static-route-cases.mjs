// Additional isolated browser routes, not part of the 44-case live load.
// Each entry selects a fixture role and a single reviewed redirect, if any.
// Dynamic and public/approval URLs use different fixtures and are not counted.
export const extraStaticByRole={
 head_admin:[
  '/', '/admin/management/event-tasks','/admin/management/leadership',
  '/admin/management/promotion-discipline','/admin/management/promotion-tasks',
  '/admin/management/rosters','/admin/management/timesheets','/admin/management/payroll','/admin/management/automations','/admin/management/marketing','/admin/management/reports',
  '/admin/management/logistics','/admin/management/permits','/admin/management/inventory',
  '/admin/management/ticketing','/admin/management/documents',
  '/admin/management/counterparties','/admin/management/sponsors',
  '/admin/management/artists','/admin/management/artists/new','/admin/management/contracts',
  '/admin/management/finance','/admin/management/finance/billing','/admin/management/invoices','/admin/management/banking',
  '/admin/release','/audit','/exports','/guestlist','/operations','/personnel',
  '/portals','/portals/roles','/sales','/portals/administration/promotion-discipline',
  '/portals/administration/modules/briefings','/portals/administration/modules/guestlist',
  '/portals/administration/modules/incidents','/portals/administration/modules/workplaces','/portals/administration/modules/operations',
 ],
 administration:[
  '/portals/administration','/portals/administration/chat','/portals/administration/contacts',
  '/portals/administration/counterparties','/portals/administration/modules/ai',
  '/portals/administration/modules/artists/new','/portals/administration/modules/contacts',
  '/portals/administration/modules/logistics','/portals/administration/modules/marketing',
  '/portals/administration/modules/notifications','/portals/administration/modules/permits',
  '/portals/administration/modules/sponsors','/portals/administration/profile',
  '/portals/administration/promotion-tasks','/portals/administration/sales','/portals/administration/sync',
 ],
 staff:['/chat','/onboarding'],
 promotion:['/portals/promotion','/portals/promotion/help','/portals/promotion/profile','/portals/promotion/sync']
}
export const extraStaticAliases={
 '/admin/management/leadership':'/personnel',
 '/admin/release':'/admin',
 '/portals/administration/contacts':'/portals/administration/counterparties',
 '/portals/administration/modules/contacts':'/portals/administration/counterparties',
 '/portals/roles':'/personnel'
}
export const uncoveredDynamicProtectedRoutes=[
 '/events/:id/command','/portals/administration/modules/events/:id/command','/portals/:portal','/portals/administration/modules/:slug',
 '/portals/administration/modules/artists/:id','/portals/administration/modules/artists/:id/agreement',
 '/portals/administration/modules/artists/:id/agreement/signing-check/:versionId',
 '/portals/administration/modules/invoices/:id','/portals/administration/modules/invoices/:id/peppol',
 '/admin/management/invoices/:id','/admin/management/invoices/:id/peppol'
]

export function expectedExtraStaticAlias(role,kind,path){
 if(kind!=='deep')return undefined
 // Root preserves the signed fixture's workspace. The Head's fresh paired
 // context starts with its Admin login preference, not the Administration
 // workspace selected by an earlier scenario. Staff roots are not this case.
 if(role==='head_admin'&&path==='/')return '/admin'
 return Object.hasOwn(extraStaticAliases,path)?extraStaticAliases[path]:undefined
}
