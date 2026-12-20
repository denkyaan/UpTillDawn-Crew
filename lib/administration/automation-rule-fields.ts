import {PlatformOperationFailure} from './platform-operation-receipts.ts'

const ruleKey=/^[a-z0-9_-]{1,120}$/
const allowedChannels=new Set(['in_app','push','email'])
const invalid=()=>new PlatformOperationFailure('rejected',true)

function field(form:FormData,name:string):string|undefined{
 const values=form.getAll(name)
 if(values.length===0)return undefined
 const first=values[0]
 if(values.length!==1||typeof first!=='string')throw invalid()
 return first.trim()
}

function minutes(form:FormData,name:string,min:number,max:number):number|null{
 const raw=field(form,name)
 if(!raw)return null
 const value=Number(raw)
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<min||value>max)throw invalid()
 return value
}

/** Blank optional timings become SQL NULL, not a rejected zero-minute rule. */
export function automationRuleFields(form:FormData){
 const key=field(form,'automation_key')
 const enabled=field(form,'enabled')
 if(!key||!ruleKey.test(key)||(enabled!==undefined&&enabled!=='on'))throw invalid()
 const channels=new Set<string>()
 for(const channel of form.getAll('channel')){
  if(typeof channel!=='string'||!allowedChannels.has(channel))throw invalid()
  channels.add(channel)
 }
 return {
  p_key:key,p_enabled:enabled==='on',
  p_delay_minutes:minutes(form,'delay_minutes',0,43200)??0,
  p_reminder_minutes:minutes(form,'reminder_minutes',1,43200),
  p_escalation_minutes:minutes(form,'escalation_minutes',1,43200),
  p_cooldown_minutes:minutes(form,'cooldown_minutes',0,43200)??0,
  p_max_retries:minutes(form,'max_retries',0,20)??0,
  p_channels:channels.size?[...channels]:['in_app'],
 }
}
