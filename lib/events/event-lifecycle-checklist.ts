export const phases=['create','commercial','artists','venue','technical','admission','crew','sales','opening','live','closing','settlement'] as const
export type EventPhase=typeof phases[number]

type StepConfig={phase:EventPhase;source:'automatic'|'manual';owner:'organizer'|'finance'|'operations'|'crew'|'cash';days:number|null;anchor:'start'|'end';optional?:true}
function step(phase:EventPhase,source:StepConfig['source'],owner:StepConfig['owner'],days:number|null,anchor:StepConfig['anchor']='start',optional?:true):StepConfig{
 return {phase,source,owner,days,anchor,...(optional?{optional}:{})}
}
/** Stable storage keys; changing labels/locales never invalidates confirmations. */
export const eventSteps={
 saved:step('create','automatic','organizer',-42),
 basics:step('create','manual','organizer',-42),
 concept:step('create','manual','organizer',-42),
 venueBooking:step('create','manual','organizer',-42),
 budget:step('commercial','manual','finance',-35),
 supplierQuotes:step('commercial','manual','finance',-35),
 bookings:step('commercial','manual','finance',-28),
 cashPlanning:step('commercial','manual','finance',-21),
 permitInsurance:step('commercial','manual','organizer',-21),
 artistShortlist:step('artists','manual','organizer',-42),
 artistAvailability:step('artists','manual','organizer',-35),
 artistOffer:step('artists','manual','organizer',-28),
 artistContract:step('artists','manual','finance',-21),
 artistRider:step('artists','manual','operations',-14),
 artistTransport:step('artists','manual','operations',-7),
 artistBackstage:step('artists','manual','operations',-2),
 artistRunningOrder:step('artists','manual','operations',-3),
 layout:step('venue','manual','operations',-14),
 safetyPlan:step('venue','manual','operations',-14),
 accessContacts:step('venue','manual','operations',-7),
 siteServices:step('venue','manual','operations',-7),
 crowdPlan:step('venue','manual','operations',-7),
 powerSoundLight:step('technical','manual','operations',-14),
 connectivity:step('technical','manual','operations',-3),
 soundcheck:step('technical','manual','operations',-1),
 rentalsLogistics:step('technical','manual','operations',-3),
 ticketsPromotion:step('admission','manual','organizer',-21),
 audienceComms:step('admission','manual','organizer',-3),
 entryTest:step('admission','manual','operations',-2),
 guestlist:step('admission','manual','organizer',-1,'start',true),
 workplaces:step('crew','automatic','crew',-21),
 leads:step('crew','automatic','crew',-14),
 shifts:step('crew','manual','crew',-7),
 briefingPrepared:step('crew','automatic','crew',-3),
 crewSegments:step('crew','manual','crew',-7),
 crewTransport:step('crew','manual','crew',-2,'start',true),
 registerMode:step('sales','manual','cash',-14),
 defaultTiles:step('sales','manual','cash',-14,'start',true),
 tenders:step('sales','manual','cash',-7),
 catalogueStock:step('sales','manual','cash',-2),
 menuAllergens:step('sales','manual','cash',-7),
 dryRun:step('sales','manual','cash',-1),
 setupHandover:step('opening','manual','operations',0),
 openingLists:step('opening','automatic','operations',0),
 teamReady:step('opening','manual','crew',0),
 doorsGo:step('opening','manual','operations',0),
 coverage:step('live','manual','crew',0),
 replenishment:step('live','manual','cash',0,'end',true),
 incidentHandover:step('live','manual','operations',0,'end'),
 artistShow:step('live','manual','operations',0,'end'),
 closingLists:step('closing','automatic','operations',0,'end'),
 sessionClosure:step('closing','automatic','crew',1,'end'),
 counts:step('closing','manual','cash',1,'end'),
 siteHandover:step('closing','manual','operations',1,'end'),
 timesheets:step('settlement','manual','finance',5,'end'),
 reconcile:step('settlement','manual','finance',14,'end'),
 artistSettlement:step('settlement','manual','finance',14,'end'),
 retro:step('settlement','manual','organizer',14,'end'),
 archive:step('settlement','automatic','organizer',null,'end'),
} as const
export type EventStep=keyof typeof eventSteps
export type ManualState='complete'|'blocked'|'not_applicable'
export type StepState='open'|ManualState
export type ManualConfirmation={state:ManualState;updatedAt?:string}
type Readiness={
 event:{status:string;startAt:string;endAt:string;ended:boolean}
 staffing:{workplaces:number;responsibles:number}
 briefing:{required:number}
 checklists:{openingTotal:number;openingCompleted:number;closingTotal:number;closingCompleted:number}
 operations:{activeSessions:number}
 readiness:{responsiblesReady:boolean;briefingReady:boolean;openingReady:boolean}
}
/** What data actually proves, not guesses about staffing per shift or physical/vendor readiness. */
export function automaticEventSteps(input:Readiness,details?:{missingOpeningChecklists:readonly unknown[]}):Partial<Record<EventStep,true>>{
 const start=Date.parse(input.event.startAt),end=Date.parse(input.event.endAt)
 const available:Partial<Record<EventStep,true>>={}
 if(Number.isFinite(start)&&Number.isFinite(end)&&start<end)available.saved=true
 const workplaces=input.staffing.workplaces
 if(workplaces>0)available.workplaces=true
 if(workplaces>0&&input.staffing.responsibles>=workplaces&&input.readiness.responsiblesReady===true)available.leads=true
 if(workplaces>0&&input.briefing.required>0&&input.readiness.briefingReady===true)available.briefingPrepared=true
 if(workplaces>0&&details?.missingOpeningChecklists.length===0&&input.checklists.openingTotal>=workplaces&&
    input.checklists.openingTotal===input.checklists.openingCompleted&&input.readiness.openingReady===true)available.openingLists=true
 if(input.event.ended===true&&input.checklists.closingTotal>0&&input.checklists.closingTotal===input.checklists.closingCompleted)available.closingLists=true
 if(input.event.ended===true&&input.operations.activeSessions===0)available.sessionClosure=true
 if(input.event.status==='archived')available.archive=true
 return available
}

export function lifecycleProgress(automatic:Partial<Record<EventStep,true>>,manual:Partial<Record<EventStep,ManualConfirmation>>){
 const entries=(Object.entries(eventSteps) as [EventStep,StepConfig][]).map(([id,config])=>{
  const stored=manual[id]?.state
  const state:StepState=config.source==='automatic'?(automatic[id]===true?'complete':'open'):
   stored==='complete'||stored==='blocked'||(stored==='not_applicable'&&config.optional)?stored:'open'
  return {id,...config,state,updatedAt:config.source==='manual'?manual[id]?.updatedAt:undefined}
 })
 const total=entries.filter(item=>item.state!=='not_applicable').length
 const done=entries.filter(item=>item.state==='complete').length
 const next=entries.find(item=>item.state==='blocked'||item.state==='open')?.id??null
 return {entries,total,done,next}
}

const brusselsDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'})

/** Brussels calendar days rather than 24h durations across a clock change. */
export function suggestedLocalDay(anchor:string,offset:number|null):string|null{
 if(offset===null||!Number.isSafeInteger(offset))return null
 const date=new Date(anchor)
 if(!Number.isFinite(date.getTime()))return null
 const fields=brusselsDate.formatToParts(date)
 const get=(name:string)=>Number(fields.find(part=>part.type===name)?.value)
 const result=new Date(Date.UTC(get('year'),get('month')-1,get('day')+offset))
 return result.toISOString().slice(0,10)
}
