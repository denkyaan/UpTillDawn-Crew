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
