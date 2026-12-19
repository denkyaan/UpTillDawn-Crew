import {withRequestDeadline} from "./request-deadline.ts"
/** Server-only optional credentials. Existing write gates never call this module. */
import {GOD_ENVIRONMENTS,type GodEnvironment} from './god-mode-environments.ts'
import {managedGodGitHubConfig,managedGodGitHubInstallation,ManagedGodGitHubError} from './god-github-installation.ts'
import {githubRetrySeconds,GodGitHubError} from './god-github-read.ts'

export type ManagedGodGitHubBindings=Partial<Record<
 'MAKER_GITHUB_APP_ID'|'MAKER_GITHUB_INSTALLATION_ID'|'MAKER_GITHUB_PRIVATE_KEY'|'MAKER_GITHUB_ENVIRONMENT',string
>>
type CacheEntry={config:NonNullable<ReturnType<typeof managedGodGitHubConfig>>;token:()=>Promise<string>}
const services=new Map<GodEnvironment,CacheEntry>()

export function managedGodGitHubSetup(env:ManagedGodGitHubBindings){
 return Boolean(env.MAKER_GITHUB_APP_ID||env.MAKER_GITHUB_INSTALLATION_ID||env.MAKER_GITHUB_PRIVATE_KEY||env.MAKER_GITHUB_ENVIRONMENT)
}

export function managedGodGitHubStatus(env:ManagedGodGitHubBindings,database:string|undefined){
 if(!managedGodGitHubSetup(env))return 'not-configured'
 const stage=env.MAKER_GITHUB_ENVIRONMENT
 if((stage!=='main'&&stage!=='production')||database!==GOD_ENVIRONMENTS[stage].supabaseUrl)return 'invalid'
 try{return managedGodGitHubConfig(env)?'configured':'invalid'}
 catch{return 'invalid'}
}

// Vault returns null when no credential exists. Anything else must be usable text
// before it can count as stored or be sent to a provider.
function storedPersonalCredential(data:unknown,error:unknown):boolean|null{
 if(error!==null)return null
 if(data===null)return false
 return typeof data==='string'&&data.length>0&&data===data.trim()&&!/[\s\p{Cc}]/u.test(data)?true:null
}

/** An optional personal-token lookup cannot hide server configuration.
 * Unknown is separate from absent and never exposes a token or DB error. */
export async function godGitHubConnectionStatus(
 readPersonal:()=>PromiseLike<{data:unknown;error:unknown}>,env:ManagedGodGitHubBindings,database:string|undefined,
){
 const managedReadStatus=managedGodGitHubStatus(env,database)
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  const credentialStored=await Promise.race([
   new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),4000)}),
   Promise.resolve().then(readPersonal).then(({data,error})=>
    storedPersonalCredential(data,error),()=>null),
  ])
  return {credentialStored,managedReadStatus}
 }finally{if(timer!==undefined)clearTimeout(timer)}
}

async function managedToken(env:ManagedGodGitHubBindings,database:string|undefined){
 if(!managedGodGitHubSetup(env))return undefined
 const stage=env.MAKER_GITHUB_ENVIRONMENT
 if((stage!=='main'&&stage!=='production')||database!==GOD_ENVIRONMENTS[stage].supabaseUrl)
  throw new ManagedGodGitHubError()
 const config=managedGodGitHubConfig(env)
 if(!config)throw new ManagedGodGitHubError()
 let service=services.get(stage)
 if(!service||service.config.appId!==config.appId||service.config.installationId!==config.installationId||
    service.config.privateKey!==config.privateKey){
  service={config,token:managedGodGitHubInstallation(config)}
  services.set(stage,service)
 }
 return service.token()
}

/** Release and dashboard evidence use the scoped installation first. When one is
 * configured, an old key or unavailable personal-secret store is irrelevant.
 * A failed installation must not downgrade to a personal or anonymous read. */
export async function godEvidenceReadCredential(
 readLegacy:()=>Promise<string|undefined>,env:ManagedGodGitHubBindings,database:string|undefined,
){
 if(managedGodGitHubSetup(env)){
  const credential=await managedToken(env,database)
  if(!credential)throw new ManagedGodGitHubError()
  return {credential,managed:true}
 }
 return {credential:await readLegacy(),managed:false}
}

export type GodPersonalWriteStatus='none'|'verified'|'denied'|'unavailable'

/** Independently verify the existing optional write key by a bounded read of
 * repository metadata. This is not authorization for a mutation. */
export async function godPersonalWriteStatus(
 read:()=>PromiseLike<{data:unknown;error:unknown}>,probe:(key:string,signal:AbortSignal)=>Promise<unknown>,
):Promise<GodPersonalWriteStatus>{
 const controller=new AbortController()
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  return await Promise.race([
   new Promise<GodPersonalWriteStatus>(resolve=>{timer=setTimeout(()=>{resolve('unavailable');controller.abort()},4000)}),
   (async():Promise<GodPersonalWriteStatus>=>{
    try{
     const {data,error}=await read()
     if(controller.signal.aborted)return 'unavailable'
     const stored=storedPersonalCredential(data,error)
     if(stored===false)return 'none'
     if(stored===null||typeof data!=='string')return 'unavailable'
     const value=await probe(data,controller.signal) as {full_name?:unknown;permissions?:{push?:unknown}}|null
     if(value?.full_name!=='denkyaan/UpTillDawn-Crew')return 'unavailable'
     return value.permissions?.push===true?'verified':value.permissions?.push===false?'denied':'unavailable'
    }catch(error){
     return error instanceof GodGitHubError&&!error.rateLimited&&[401,403,404].includes(error.providerStatus)?'denied':'unavailable'
    }
   })(),
  ])
 }finally{if(timer!==undefined)clearTimeout(timer)}
}

/** Draft proposals and their source context only read. Prefer the fixed
 * installation here even when a personal write credential is stored. */
export async function godProposalReadCredential(
 readPersonal:()=>Promise<string>,env:ManagedGodGitHubBindings,database:string|undefined,
){
 if(!managedGodGitHubSetup(env))return {credential:await readPersonal(),managed:false}
 const credential=await managedToken(env,database)
 if(!credential)throw new ManagedGodGitHubError()
 return {credential,managed:true}
}

/** A stuck optional GitHub lookup must not blank CI, database and Error AI widgets. */
type OverviewCredentialQuery=PromiseLike<{data:unknown;error:unknown}> & {
 retry?:(enabled:boolean)=>OverviewCredentialQuery
 abortSignal?:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>
}
export async function godOverviewSavedGitHubRead(query:()=>OverviewCredentialQuery,parent?:AbortSignal){
 try{
  const {data,error}=await withRequestDeadline(3800,signal=>{
   const request=query(),once=request.retry?.(false)??request
   return once.abortSignal?.(signal)??once
  },parent)
  if(error===null&&(data===null||data===''))return undefined
  if(typeof data==='string'&&storedPersonalCredential(data,error)===true)return data
 }catch{/* Leave the affected section unavailable rather than pretending the link was removed. */}
 throw new ManagedGodGitHubError()
}

/** Keep other Maker overview sections visible when the provider is unavailable.
 * A provisioned installation that fails cannot silently become anonymous. */
export async function godOverviewReadCredential(
 readLegacy:()=>Promise<string|undefined>,env:ManagedGodGitHubBindings,database:string|undefined,
){
 try{
  return {...await godEvidenceReadCredential(readLegacy,env,database),failure:null}
 }catch(error){
  if(error instanceof ManagedGodGitHubError||
   (error instanceof GodGitHubError&&githubRetrySeconds(error)!==null))
   return {credential:undefined,managed:false,failure:error}
  throw error
 }
}
