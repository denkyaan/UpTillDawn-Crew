export type GodHistoryCommit={sha:string;html_url:string;commit:{message:string;author:{date:string}}}
export type GodHistoryPull={number:number;html_url:string;title:string;head:{sha:string;ref:string}}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const sha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{40}$/i.test(value)

export function readGodStudioHistory(input:unknown):{commits:GodHistoryCommit[];pulls:GodHistoryPull[]}|null{
 if(!record(input)||!Array.isArray(input.commits)||!Array.isArray(input.pulls))return null
 const commits=new Set<string>(),pulls=new Set<number>()
 for(const item of input.commits){
  if(!record(item)||!sha(item.sha)||commits.has(item.sha)||typeof item.html_url!=='string'||
   !record(item.commit)||typeof item.commit.message!=='string'||!record(item.commit.author)||
   typeof item.commit.author.date!=='string'||!Number.isFinite(Date.parse(item.commit.author.date)))return null
  commits.add(item.sha)
 }
 for(const item of input.pulls){
  if(!record(item)||typeof item.number!=='number'||!Number.isSafeInteger(item.number)||item.number<1||
   pulls.has(item.number)||typeof item.html_url!=='string'||typeof item.title!=='string'||
   !record(item.head)||!sha(item.head.sha)||typeof item.head.ref!=='string')return null
  pulls.add(item.number)
 }
 return {commits:input.commits as GodHistoryCommit[],pulls:input.pulls as GodHistoryPull[]}
}
