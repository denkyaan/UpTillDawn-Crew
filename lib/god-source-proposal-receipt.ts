import {editablePath,sourceChangeSchema,shaSchema} from "./god-studio.ts"
import {z} from "zod"

/** A successful HTTP status alone does not confirm the intended branch or PR. */
function record(value:unknown){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
}

export const godProposalUnconfirmed='GitHub heeft het voorstel niet bevestigd. Controleer de open pull requests voordat je opnieuw opslaat.'

export function confirmedGodProposalRef(value:unknown,branch:string,sha:string):boolean{
 const receipt=record(value)
 return receipt?.ref==='refs/heads/'+branch&&record(receipt.object)?.sha===sha
}

export function confirmedGodProposalPull(value:unknown,repository:string,branch:string,sha:string){
 const receipt=record(value)
 if(!receipt)return null
 const {number,html_url:url}=receipt
 if(typeof number!=='number'||!Number.isSafeInteger(number)||number<1||
  url!=='https://github.com/'+repository+'/pull/'+number||receipt.state!=='open')return null
 const head=record(receipt.head),base=record(receipt.base)
 if(head?.ref!==branch||head.sha!==sha||record(head.repo)?.full_name!==repository||
  base?.ref!=='main'||record(base.repo)?.full_name!==repository)return null
 return {number,url}
}

export function readGodProposalSaveReceipt(input:unknown,repository:string){
 const envelope=record(input)
 const proposal=record(envelope?.proposal)
 if(envelope?.ok!==true||!proposal)return null
 const {number,url,sha,branch}=proposal
 if(typeof number!=='number'||!Number.isSafeInteger(number)||number<1||
  url!=='https://github.com/'+repository+'/pull/'+number||
  typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha)||
  typeof branch!=='string'||!/^god-mode\/\d{13}-[a-f0-9]{8}$/.test(branch))return null
 return {number,url,sha,branch}
}


export const godPublicationUnconfirmed='GitHub heeft het samenvoegen niet bevestigd. Controleer de pull request voordat je opnieuw publiceert.'

export function godPublicationBranch(input:unknown,repository:string,number:number,sha:string){
 const pull=record(input)
 if(pull?.number!==number)return {status:'unavailable'} as const
 const head=record(pull.head),base=record(pull.base),branch=head?.ref
 if(pull.state!=='open'||head?.sha!==sha||typeof branch!=='string'||!branch.startsWith('god-mode/')||
  record(head.repo)?.full_name!==repository||base?.ref!=='main'||record(base.repo)?.full_name!==repository)
  return {status:'changed'} as const
 return {status:'confirmed',branch} as const
}

export function godPublicationMainDistance(input:unknown){
 const distance=record(input)?.behind_by
 return typeof distance==='number'&&Number.isSafeInteger(distance)&&distance>=0?distance:null
}

export function godPublicationReceipt(input:unknown){
 const receipt=record(input)
 if(receipt?.merged===false)return {status:'refused'} as const
 if(receipt?.merged!==true||typeof receipt.sha!=='string'||!/^[a-f0-9]{40}$/.test(receipt.sha))
  return {status:'unconfirmed'} as const
 return {status:'confirmed',sha:receipt.sha} as const
}

const textProposalReceipt=z.object({
 base:shaSchema,
 title:z.string().trim().min(3).max(120),
 answer:z.string().max(8000),
 changes:z.array(sourceChangeSchema).min(1).max(15),
 selectedFiles:z.array(z.string().refine(editablePath)).min(1).max(8),
 sourceSelection:z.string().max(3000),
})

/** A received text result is not a usable draft until its exact wire shape is confirmed. */
export function readGodTextProposal(input:unknown){
 const result=textProposalReceipt.safeParse(input)
 if(!result.success)return null
 const {changes,selectedFiles}=result.data
 if(new Set(changes.map(change=>change.path)).size!==changes.length||
    new Set(selectedFiles).size!==selectedFiles.length)return null
 return result.data
}
