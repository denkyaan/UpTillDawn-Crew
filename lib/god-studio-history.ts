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

/** GitHub's provider response is not the presentation DTO. Retain only the
 * fields the review screen needs and distinguish malformed history from []. */
export function readGodProviderHistory(
 commits:unknown,pulls:unknown,repository:string,
):{commits:GodHistoryCommit[];pulls:GodHistoryPull[]}|null{
 if(!Array.isArray(commits)||commits.length>30||!Array.isArray(pulls)||pulls.length>100)return null
 const repo=repository.toLowerCase(),prefix='https://github.com/'+repo
 const relevant:unknown[]=[]
 for(const item of pulls){
  if(!record(item)||!record(item.head)||typeof item.head.ref!=='string')return null
  if(!item.head.ref.startsWith('god-mode/'))continue
  // GitHub shows a null repository when a fork was deleted.
  if(item.head.repo===null)continue
  if(!record(item.head.repo)||typeof item.head.repo.full_name!=='string')return null
  if(item.head.repo.full_name.toLowerCase()!==repo)continue
  relevant.push(item)
 }
 const history=readGodStudioHistory({commits,pulls:relevant})
 if(!history)return null
 if(history.commits.some(item=>item.html_url.toLowerCase()!==prefix+'/commit/'+item.sha.toLowerCase())||
    history.pulls.some(item=>item.html_url.toLowerCase()!==prefix+'/pull/'+item.number))return null
 return {
  commits:history.commits.map(({sha,html_url,commit})=>({sha,html_url,commit:{message:commit.message,author:{date:commit.author.date}}})),
  pulls:history.pulls.map(({number,html_url,title,head})=>({number,html_url,title,head:{sha:head.sha,ref:head.ref}})),
 }
}
