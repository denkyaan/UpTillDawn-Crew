export type OperationsWorkspaceKind='crew'|'administration'

const paths={
 crew:{
  login:'/login',back:'/events',events:'/events',
  timeRecords:'/admin/time-records',export:'/exports',
  workplaces:'/workplaces',briefings:'/briefings',inventory:'/inventory',
 },
 administration:{
  login:'/login/administration',back:'/portals/administration/modules/logistics',events:'/portals/administration/modules/events',
  timeRecords:'/portals/administration/timesheets?mode=corrections',export:'/portals/administration/modules/staff',
  workplaces:'/portals/administration/modules/workplaces',briefings:'/portals/administration/modules/briefings',inventory:'/portals/administration/modules/inventory',
 },
} as const

export function operationsDestination(workspace:OperationsWorkspaceKind,destination:keyof typeof paths.crew){
 return paths[workspace][destination]
}

const alertDestinations={
 'responsible-missing':'workplaces',
 'briefing-unread':'briefings',
 'inventory-low':'inventory',
 'checklist-overdue':'briefings',
} as const

export function operationsAlertHref(workspace:OperationsWorkspaceKind,alert:{
 kind:string;event_id:string;workplace_id:string|null;user_id:string|null
}){
 if(!Object.hasOwn(alertDestinations,alert.kind))return null
 const path=operationsDestination(workspace,alertDestinations[alert.kind as keyof typeof alertDestinations])
 const query=new URLSearchParams({event:alert.event_id,focus:alert.kind})
 if(alert.workplace_id)query.set('workplace',alert.workplace_id)
 if(alert.user_id)query.set('user',alert.user_id)
 return path+'?'+query.toString()
}
