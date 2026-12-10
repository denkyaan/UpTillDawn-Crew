import {godBoundedJson} from '../../lib/god-github-read.ts'
import {managedGodGitHubConfig,managedGodGitHubInstallation} from '../../lib/god-github-installation.ts'

const inputs=['MAIN_MAKER_GITHUB_APP_ID','MAIN_MAKER_GITHUB_INSTALLATION_ID','MAIN_MAKER_GITHUB_PRIVATE_KEY']
export const mainMakerGitHubInputs=Object.freeze(inputs)
const repository='https://api.github.com/repos/denkyaan/UpTillDawn-Crew'

/** Deliberately only three explicitly Main-scoped inputs. Metadata is never
 * allowed to masquerade as an inherited, partially configured installation. */
export function mainMakerGitHubRelease(env){
 const [appId,installationId,privateKey]=inputs.map(name=>env[name]?.trim()||'')
 if(!appId&&!installationId&&!privateKey)return null
 try{
  return managedGodGitHubConfig({
   MAKER_GITHUB_APP_ID:appId,MAKER_GITHUB_INSTALLATION_ID:installationId,MAKER_GITHUB_PRIVATE_KEY:privateKey,
  })
 }catch{throw Error('MAIN_WRITABLE_PUBLISH_MAKER_GITHUB_CONFIG')}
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
