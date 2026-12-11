export type EventCommandWorkspace='crew'|'administration'

const paths={
 crew:{
  events:'/events',briefings:'/briefings',timesheets:'/timesheets',inventory:'/inventory',
  guestlist:'/guestlist',workplaces:'/workplaces',incidents:'/incidents',sales:'/sales',
 },
 administration:{
  events:'/portals/administration/modules/events',briefings:'/portals/administration/modules/briefings',
  timesheets:'/portals/administration/timesheets',inventory:'/portals/administration/modules/inventory',
  guestlist:'/portals/administration/modules/guestlist',workplaces:'/portals/administration/modules/workplaces',
  incidents:'/portals/administration/modules/incidents',sales:'/portals/administration/sales',
 },
} as const
type Destination=keyof typeof paths.crew

export function eventCommandDestination(workspace:EventCommandWorkspace,destination:Destination,eventId?:string){
 const path=paths[workspace][destination]
 return path+(eventId?'?event='+encodeURIComponent(eventId)+(destination==='incidents'?'&scope=dossier':''):'')
}

/** Preserve the active portal and focus the selected event in its shared editor. */
export function eventManagementPath(workspace:EventCommandWorkspace,eventId:string){
 const params=new URLSearchParams()
 if(workspace==='administration')params.set('view','management')
 params.set('event',eventId)
 return paths[workspace].events+'?'+params.toString()
}

export function eventCommandPath(workspace:EventCommandWorkspace,eventId:string){
 return paths[workspace].events+'/'+encodeURIComponent(eventId)+'/command'
}

/** One fixed in-portal destination, never a caller-provided URL. */
export function platformEventTemplateDestination(origin:FormDataEntryValue|null){
 return origin==='administration'?paths.administration.events+'?view=management':paths.crew.events
}

/** Focus the saved event, with a recovery notice only when its setup needs retry. */
export function eventWorkplaceRecoveryPath(origin:FormDataEntryValue|null,eventId:string,needsRetry:boolean){
 const workspace=origin==='administration'?'administration':'crew'
 return eventManagementPath(workspace,eventId)+(needsRetry?'&workplace_setup=retry':'')
}
