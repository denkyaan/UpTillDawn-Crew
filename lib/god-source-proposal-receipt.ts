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

/** The standalone Worker imports this module too. Keep receipt validation
 * dependency-free and let the editor supply its existing source-path policy. */
export function readGodTextProposal(input:unknown,editablePath:(path:string)=>boolean){
 const receipt=record(input)
 if(!receipt)return null
 const {base,title,answer,sourceSelection}=receipt
 if(typeof base!=="string"||!/^[a-f0-9]{40}$/.test(base)||
    typeof title!=="string"||title.trim().length<3||title.trim().length>120||
    typeof answer!=="string"||answer.length>8000||
    typeof sourceSelection!=="string"||sourceSelection.length>3000)return null
 const {changes,selectedFiles}=receipt
 if(!Array.isArray(changes)||changes.length<1||changes.length>15||
    !Array.isArray(selectedFiles)||selectedFiles.length<1||selectedFiles.length>8)return null
 const files=new Set<string>()
 for(const path of selectedFiles){
  if(typeof path!=="string"||!editablePath(path)||files.has(path))return null
  files.add(path)
 }
 const verified=readGodSourceChanges(changes,editablePath)
 if(!verified)return null
 return {base,title:title.trim(),answer,sourceSelection,changes:verified,selectedFiles:[...files]}
}

function readGodSourceChanges(changes:unknown[],editablePath:(path:string)=>boolean){
 const seen=new Set<string>()
 const verified:{path:string;content:string|null}[]=[]
 for(const value of changes){
  const change=record(value)
  if(!change||Object.keys(change).length!==2)return null
  const {path,content}=change
  if(typeof path!=="string"||!editablePath(path)||seen.has(path)||
     (content!==null&&(typeof content!=="string"||content.length>500_000)))return null
  seen.add(path)
  verified.push({path,content})
 }
 return verified
}

export function readGodCodeProposal(input:unknown,editablePath:(path:string)=>boolean){
 const receipt=record(input)
 if(!receipt||Object.keys(receipt).length!==2||typeof receipt.answer!=='string'||receipt.answer.length>8000||
   !Array.isArray(receipt.changes)||receipt.changes.length>15)return null
 const changes=readGodSourceChanges(receipt.changes,editablePath)
 return changes?{answer:receipt.answer,changes}:null
}
