import {withRequestDeadline} from './request-deadline.ts'

export const ADMINISTRATION_PERSONNEL_PATH='/portals/administration/personnel'

export function isAdministrationPersonnelAction(origin:FormDataEntryValue|null):boolean{
 return origin==='administration'
}

export function personnelActionReturn(
 origin:FormDataEntryValue|null,feedback:'approved'|'roles_saved'|PersonnelApprovalIssue,user?:string
):string{
 const office=isAdministrationPersonnelAction(origin)
 const query=new URLSearchParams(office?{view:'approvals',feedback}:{feedback})
 if(user){
  query.set('user',user)
  if(feedback==='approved')query.set('focus','approval')
 }
 return (office?ADMINISTRATION_PERSONNEL_PATH:'/personnel')+'?'+query
}

// These existing SQL mutations return void. A missing error field is not a receipt.
export function confirmedPersonnelAccountWrite(reply:unknown):boolean{
 return reply!==null&&typeof reply==='object'&&'error' in reply&&reply.error===null
}

export function nextPendingPersonnelId(reply:unknown,current:string):string|undefined{
 if(!confirmedPersonnelAccountWrite(reply)||!reply||typeof reply!=='object'||!('data' in reply))return
 const rows=Array.isArray(reply.data)?reply.data:[reply.data]
 for(const row of rows){
  if(!row||typeof row!=='object'||!('id' in row)||typeof row.id!=='string')continue
  if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id)&&row.id.toLowerCase()!==current.toLowerCase())return row.id
 }
}

// A confirmed approval is independent of the optional next-person shortcut.
export async function nextPendingPersonnelWithinDeadline(
 read:(signal:AbortSignal)=>PromiseLike<unknown>,current:string,parent?:AbortSignal,
){
 try{return nextPendingPersonnelId(await withRequestDeadline(3000,read,parent),current)}
 catch{return undefined}
}

type PersonnelApprovalIssue='approval_unconfirmed'|'profile_gate_unconfirmed'

/** One shared deadline, one attempt per step, and no next write without a receipt. */
export async function confirmPersonnelApproval(
 approve:(signal:AbortSignal)=>PromiseLike<unknown>,
 requireProfile:(signal:AbortSignal)=>PromiseLike<unknown>,
 parent?:AbortSignal,
):Promise<PersonnelApprovalIssue|null>{
 let issue:PersonnelApprovalIssue='approval_unconfirmed'
 try{
  return await withRequestDeadline(8000,async signal=>{
   if(!confirmedPersonnelAccountWrite(await approve(signal)))return issue
   signal.throwIfAborted()
   issue='profile_gate_unconfirmed'
   return confirmedPersonnelAccountWrite(await requireProfile(signal))?null:issue
  },parent)
 }catch{return issue}
}

export const personnelApprovalRecoveryCopy={
 nl:{
  approval_unconfirmed:'De goedkeuring kon niet worden bevestigd. Controleer de huidige accountstatus voordat je opnieuw goedkeurt.',
  profile_gate_unconfirmed:'Het account is goedgekeurd, maar de verplichte profielstap kon niet worden bevestigd. Keur het account niet opnieuw goed.',
 },
 en:{
  approval_unconfirmed:'Approval could not be confirmed. Check the current account status before approving again.',
  profile_gate_unconfirmed:'The account was approved, but the required profile step could not be confirmed. Do not approve the account again.',
 },
 fr:{
  approval_unconfirmed:'L’approbation n’a pas pu être confirmée. Vérifiez le statut actuel du compte avant de l’approuver à nouveau.',
  profile_gate_unconfirmed:'Le compte a été approuvé, mais l’étape obligatoire de profil n’a pas pu être confirmée. N’approuvez pas le compte à nouveau.',
 },
 de:{
  approval_unconfirmed:'Die Genehmigung konnte nicht bestätigt werden. Prüfe den aktuellen Kontostatus, bevor du das Konto erneut genehmigst.',
  profile_gate_unconfirmed:'Das Konto wurde genehmigt, aber der erforderliche Profilschritt konnte nicht bestätigt werden. Genehmige das Konto nicht erneut.',
 },
} as const
