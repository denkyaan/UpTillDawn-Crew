import {withRequestDeadline} from './request-deadline.ts'

export const automationReadUnavailable='De automatiseringsinstellingen zijn tijdelijk niet controleerbaar.'
export const automationSaveUnconfirmed='Wijziging niet bevestigd. Controleer eerst de actuele status.'

type AutomationRequest<T> = PromiseLike<T> & {
 retry?:(enabled:boolean)=>AutomationRequest<T>
 abortSignal?:(signal:AbortSignal)=>PromiseLike<T>
}

// Never repeat a save: the transaction and its audit entry may have committed.
export async function godAutomationRequest<T>(load:()=>AutomationRequest<T>,parent:AbortSignal):Promise<T|null>{
 try{
  return await withRequestDeadline(4500,signal=>{
   const query=load(),once=query.retry?.(false)??query
   return once.abortSignal?.(signal)??once
  },parent)
 }catch{return null}
}

type Channel='in_app'|'push'|'email'
type AutomationSettings={
 delay_minutes:number
 reminder_minutes:number|null
 escalation_minutes:number|null
 cooldown_minutes:number
 max_retries:number
 channels:Channel[]
}
type AutomationUpdate=Partial<AutomationSettings>&{automation_key:string;enabled:boolean}
const timings=['delay_minutes','reminder_minutes','escalation_minutes','cooldown_minutes','max_retries'] as const
const validKey=(key:unknown):key is string=>typeof key==='string'&&/^[a-z0-9_-]{1,120}$/.test(key)
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const validChannels=(value:unknown,minimum:number):value is Channel[]=>Array.isArray(value)&&value.length>=minimum&&value.length<=3&&
 value.every(item=>item==='in_app'||item==='push'||item==='email')
function validTiming(key:typeof timings[number],value:unknown):boolean{
 const optional=key==='reminder_minutes'||key==='escalation_minutes'
 if(value===null)return optional
 return typeof value==='number'&&Number.isInteger(value)&&value>=(optional?1:0)&&value<=(key==='max_retries'?20:43_200)
}
export function parseGodAutomationRuleUpdate(value:unknown):AutomationUpdate|null{
 if(!record(value)||typeof value.automation_key!=='string'||typeof value.enabled!=='boolean')return null
 const key=value.automation_key.trim()
 if(!validKey(key)||Object.keys(value).some(k=>k!=='automation_key'&&k!=='enabled'&&k!=='channels'&&!timings.some(t=>t===k)))return null
 if(timings.some(k=>k in value&&!validTiming(k,value[k]))||('channels' in value&&!validChannels(value.channels,1)))return null
 return {...value,automation_key:key,enabled:value.enabled}
}

export const godAutomationRuleFields='automation_key,enabled,delay_minutes,reminder_minutes,escalation_minutes,cooldown_minutes,max_retries,channels'

export function godAutomationRuleArgs(update:AutomationUpdate,value:unknown){
 if(!record(value)||value.automation_key!==update.automation_key||timings.some(k=>!validTiming(k,value[k]))||!validChannels(value.channels,0))return null
 const saved=value as AutomationSettings
 return {
  p_key:update.automation_key,p_enabled:update.enabled,
  p_delay_minutes:update.delay_minutes??saved.delay_minutes,
  p_reminder_minutes:update.reminder_minutes===undefined?saved.reminder_minutes:update.reminder_minutes,
  p_escalation_minutes:update.escalation_minutes===undefined?saved.escalation_minutes:update.escalation_minutes,
  p_cooldown_minutes:update.cooldown_minutes??saved.cooldown_minutes,
  p_max_retries:update.max_retries??saved.max_retries,
  p_channels:update.channels??(saved.channels.length?saved.channels:['in_app']),
 }
}

export function observedGodAutomationSave(args:NonNullable<ReturnType<typeof godAutomationRuleArgs>>,row:unknown){
 if(!record(row)||row.automation_key!==args.p_key||row.enabled!==args.p_enabled||!validChannels(row.channels,1))return false
 if(timings.some(key=>row[key]!==args[`p_${key}`]))return false
 // The audited SQL writer normalizes the channel set, including order.
 const channels=[...new Set(args.p_channels)].sort()
 return channels.length===row.channels.length&&[...row.channels].sort().every((channel,index)=>channel===channels[index])
}
