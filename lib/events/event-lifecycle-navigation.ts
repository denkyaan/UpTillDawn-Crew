import type {EventStep} from './event-lifecycle-checklist'
import {eventCommandDestination,eventCommandPath,type EventCommandWorkspace} from './event-command-navigation.ts'

type Destination=Parameters<typeof eventCommandDestination>[1]
const stepDestination:Partial<Record<EventStep,Destination>>={
 basics:'events',workplaces:'workplaces',leads:'workplaces',shifts:'workplaces',
 briefingPrepared:'briefings',guestlist:'guestlist',openingLists:'briefings',closingLists:'briefings',
 timesheets:'timesheets',incidentHandover:'incidents',counts:'inventory',
}
const contractSteps:readonly EventStep[]=['artistShortlist','artistAvailability','artistOffer','artistContract']

export function eventLifecycleDestination(workspace:EventCommandWorkspace,step:EventStep,eventId:string){
 if(step==='defaultTiles')return eventCommandDestination(workspace,'sales')+'?tab=register&scope=template'
 if(step==='catalogueStock')return eventCommandDestination(workspace,'sales',eventId)+'&tab=register'
 if(contractSteps.includes(step)){
  if(workspace==='crew')return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)?eventCommandPath(workspace,eventId.toLowerCase())+'?artists=list':null
  return '/portals/administration/modules/contracts?event='+encodeURIComponent(eventId)
 }
 const destination=stepDestination[step]
 return destination?eventCommandDestination(workspace,destination,eventId):null
}
