import type {EventStep} from './event-lifecycle-checklist'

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
 return path+(eventId?'?event='+encodeURIComponent(eventId):'')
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

const stepDestination:Partial<Record<EventStep,Destination>>={
 basics:'events',workplaces:'workplaces',leads:'workplaces',shifts:'workplaces',
 briefingPrepared:'briefings',guestlist:'guestlist',openingLists:'briefings',closingLists:'briefings',
 timesheets:'timesheets',incidentHandover:'incidents',counts:'inventory',
}
const contractSteps:readonly EventStep[]=['artistShortlist','artistAvailability','artistOffer','artistContract']

export function eventLifecycleDestination(workspace:EventCommandWorkspace,step:EventStep,eventId:string){
 if(step==='defaultTiles')return paths.administration.sales+'?tab=register&scope=template'
 if(step==='catalogueStock')return eventCommandDestination('administration','sales',eventId)+'&tab=register'
 if(contractSteps.includes(step))return '/portals/administration/modules/contracts?event='+encodeURIComponent(eventId)
 const destination=stepDestination[step]
 return destination?eventCommandDestination(workspace,destination,eventId):null
}

/** One fixed in-portal destination, never a caller-provided URL. */
export function platformEventTemplateDestination(origin:FormDataEntryValue|null){
 return origin==='administration'?paths.administration.events+'?view=management':paths.crew.events
}
