import {createPrivateKey} from 'node:crypto'
import {godBoundedJson} from '../../lib/god-github-read.ts'
import {managedGodGitHubConfig,managedGodGitHubInstallation} from '../../lib/god-github-installation.ts'

const inputs=['MAIN_MAKER_GITHUB_APP_ID','MAIN_MAKER_GITHUB_INSTALLATION_ID','MAIN_MAKER_GITHUB_PRIVATE_KEY']
export const mainMakerGitHubInputs=Object.freeze(inputs)
const repository='https://api.github.com/repos/denkyaan/UpTillDawn-Crew'

const fail=(kind)=>{throw Error('MAIN_WRITABLE_PUBLISH_MAKER_GITHUB_CONFIG_'+kind)}
const pem=/(?:-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----)([\s\u200b-\u200d\ufeffA-Za-z0-9+/=]+)-----END \1-----/g
const stripCopySpaces=input=>input.replace(/[\s\u200b-\u200d\ufeff]/g,'')
const base64=/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

function decodeKey(input){
 if(input.length>18_000)fail('KEY_SIZE')
 const normalized=input.replace(/\\r\\n|\\n|\\r/g,'\n')
 let candidate=normalized
 if(!normalized.includes('-----BEGIN')){
  const compact=stripCopySpaces(normalized)
  if(compact.length>=256&&base64.test(compact)){
   const decoded=Buffer.from(compact,'base64')
   if(decoded.toString('utf8').trimStart().startsWith('-----BEGIN'))candidate=decoded.toString('utf8')
   else{
    for(const type of ['pkcs8','pkcs1']){
     try{return createPrivateKey({key:decoded,format:'der',type})}catch{}
    }
    fail('KEY_INVALID')
   }
  }else fail('KEY_NOT_PEM')
 }
 const matches=[...candidate.matchAll(pem)]
 if(matches.length!==1)fail('KEY_INCOMPLETE')
 const [whole,format,body]=matches[0]
 if(candidate.indexOf('-----BEGIN')!==candidate.indexOf(whole)||candidate.indexOf('-----BEGIN',candidate.indexOf(whole)+whole.length)!==-1)fail('KEY_INCOMPLETE')
 const compact=stripCopySpaces(body)
 if(!base64.test(compact))fail('KEY_INVALID')
 try{return createPrivateKey({key:Buffer.from(compact,'base64'),format:'der',type:format==='RSA PRIVATE KEY'?'pkcs1':'pkcs8'})}
 catch{fail('KEY_INVALID')}
}

/** Bind only explicit Main inputs and log only a fixed diagnostic label on
 * invalid input. No bytes, fingerprint, length or parser error are reported. */
export function mainMakerGitHubRelease(env){
 const [appId,installationId,privateKey]=inputs.map(name=>env[name]?.trim()||'')
 if(!appId&&!installationId&&!privateKey)return null
 if(!appId||!installationId||!privateKey)fail('INCOMPLETE')
 if(!/^[1-9]\d{0,19}$/.test(appId)||!/^[1-9]\d{0,19}$/.test(installationId))fail('IDENTIFIER')
 const key=decodeKey(privateKey)
 if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048)fail('KEY_TYPE')
 try{
  return managedGodGitHubConfig({
   MAKER_GITHUB_APP_ID:appId,MAKER_GITHUB_INSTALLATION_ID:installationId,
   MAKER_GITHUB_PRIVATE_KEY:String(key.export({type:'pkcs8',format:'pem'})),
  })
 }catch{fail('KEY_INVALID')}
}

/** Check the staged credentials against the exact repository before upload.
 * Only reads repository metadata; never send a key to another origin. */
export async function verifyMainMakerGitHubRead(config,expectedSha,fetcher=fetch){
 try{
  const credential=await managedGodGitHubInstallation(config,fetcher)()
  const response=await fetcher(repository+'/git/ref/heads/main',{
   redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json',
    'X-GitHub-Api-Version':'2022-11-28','User-Agent':'UpTillDawn-Main-Deploy',Authorization:'Bearer '+credential},
  })
  if(!response.ok)throw Error()
  const data=await godBoundedJson(response,64_000)
  if(data?.ref!=='refs/heads/main'||data?.object?.sha!==expectedSha)throw Error()
 }catch{throw Error('MAIN_WRITABLE_PUBLISH_MAKER_GITHUB_READ')}
}
