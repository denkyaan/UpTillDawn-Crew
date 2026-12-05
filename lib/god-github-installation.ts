import {godBoundedJson, godGitHubRequest, GodGitHubError} from './god-github-read.ts'

/** Server-only provider for a repository-scoped GitHub App installation.
 * Call only after the existing signed Maker and God Mode authorization.
 * App private key and returned installation access token must never be serialized. */
const owner='denkyaan'
const repo='UpTillDawn-Crew'
const repositoryId=1380916685
const requestedPermissions={contents:'read',pull_requests:'read',actions:'read'} as const
const allowedPermissions={...requestedPermissions,metadata:'read'} as const
const facility='https://api.github.com'
type Config={appId:string;installationId:string;privateKey:string}
type InstallationToken={value:string;expires:number}
const utf8=new TextEncoder()
const b64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')
const encoded=(value:unknown)=>b64url(utf8.encode(JSON.stringify(value)))
const wholeId=(value:string)=>/^\d{1,20}$/.test(value)&&value!=='0'
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

export class ManagedGodGitHubError extends Error{
 constructor(message='De beheerde GitHub-koppeling is tijdelijk niet beschikbaar.'){
  super(message);this.name='ManagedGodGitHubError'
 }
}

export function managedGodGitHubConfig(env:Record<string,string|undefined>):Config|null{
 const appId=env.MAKER_GITHUB_APP_ID?.trim()??''
 const installationId=env.MAKER_GITHUB_INSTALLATION_ID?.trim()??''
 const privateKey=env.MAKER_GITHUB_PRIVATE_KEY?.trim()??''
 if(!appId&&!installationId&&!privateKey)return null
 if(!wholeId(appId)||!wholeId(installationId)||privateKey.length>12_000||
    !/^-----BEGIN PRIVATE KEY-----\s+[A-Za-z0-9+/=\s]+-----END PRIVATE KEY-----$/.test(privateKey)){
  throw new ManagedGodGitHubError('De beheerde GitHub-koppeling is onvolledig ingesteld.')
 }
 return {appId,installationId,privateKey}
}

/** An explicit runtime instance per deployment, not per login or browser tab.
 * Coalesces concurrent renewal. Configuration never falls back to another environment. */
export function managedGodGitHubInstallation(config:Config,fetcher:typeof fetch=fetch,clock=Date.now){
 let current:InstallationToken|undefined
 let renewal:Promise<InstallationToken>|undefined
 let signingKey:Promise<CryptoKey>|undefined
 const signer=()=>{
  if(!signingKey){
   const b64=config.privateKey.replace(/^-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----$/g,'').replace(/\s/g,'')
   const der=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
   signingKey=crypto.subtle.importKey('pkcs8',der,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign'])
  }
  return signingKey
 }
 async function mint():Promise<InstallationToken>{
  try{
   const issued=Math.floor(clock()/1000)
   const payload=encoded({alg:'RS256',typ:'JWT'})+'.'+encoded({iat:issued-60,exp:issued+480,iss:config.appId})
   const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',await signer(),utf8.encode(payload))
   const assertion=payload+'.'+b64url(new Uint8Array(sig))
   const res=await godGitHubRequest('maker-app:'+config.appId+':'+config.installationId,()=>fetcher(facility+'/app/installations/'+config.installationId+'/access_tokens',{
    method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10_000),
    headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
     Authorization:'Bearer '+assertion,'Content-Type':'application/json','User-Agent':'UpTillDawn-GodMode'},
    body:JSON.stringify({repository_ids:[repositoryId],permissions:requestedPermissions}),
   }))
   const value:unknown=await godBoundedJson(res,128_000)
   if(!object(value)||typeof value.token!=='string'||value.token.length<20||value.token.length>500||
      typeof value.expires_at!=='string'||!object(value.permissions)||
      !Object.entries(requestedPermissions).every(([key,expected])=>
       value.permissions && object(value.permissions) && value.permissions[key]===expected)||
      !Object.entries(value.permissions).every(([key,actual])=>
       Object.hasOwn(allowedPermissions,key) && Reflect.get(allowedPermissions,key)===actual)||
      !Array.isArray(value.repositories)||value.repositories.length!==1||
      value.repositories[0]?.id!==repositoryId||value.repositories[0]?.full_name?.toLowerCase()!==(owner+'/'+repo).toLowerCase()){
    throw new ManagedGodGitHubError()
   }
   const expires=Date.parse(value.expires_at),now=clock()
   if(!Number.isFinite(expires)||expires<=now+120_000||expires>now+3_900_000)throw new ManagedGodGitHubError()
   return {value:value.token,expires}
  }catch(error){
   if(error instanceof GodGitHubError&&error.rateLimited)throw error
   throw new ManagedGodGitHubError()
  }
 }
 return async ()=>{
  if(current&&current.expires>clock()+120_000)return current.value
  if(!renewal)renewal=mint().then(result=>(current=result)).finally(()=>{renewal=undefined})
  return (await renewal).value
 }
}
