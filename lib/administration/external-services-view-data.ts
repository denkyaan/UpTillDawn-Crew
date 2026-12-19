import 'server-only'
import {withRequestDeadline} from '../request-deadline'
import {readCompleteRowPages} from '../complete-row-pages'
import {integrationManagementAccess} from './integration-management-access'
import {listIntegrationSummaries} from './integration-store'
import {userOAuthReady} from './provider-user-oauth'
import {validIntegrationMasterKey} from './integration-crypto'
import type {IntegrationReadiness} from './external-services-readiness'

/** Public view data only. No DB clients, keys, tokens or ciphertext. */
export async function loadExternalServicesView(services:readonly IntegrationReadiness[],parent?:AbortSignal){
 const access=await withRequestDeadline(4500,()=>integrationManagementAccess(),parent)
  .catch(()=>({ok:false as const,status:503 as const}))
 if(!access.ok&&access.status===503)throw Error('integration_access_unavailable')
 const lookupRead=access.ok
  ?withRequestDeadline(4500,signal=>listIntegrationSummaries(access.db,signal),parent).then(rows=>({available:true as const,rows:rows.map(row=>({provider:row.provider}))})).catch(()=>({available:false as const,rows:[]}))
  :{available:false as const,rows:[]}
 const eventsRead=access.ok&&services.some(service=>service.id==='weeztix')
  ?withRequestDeadline(4500,signal=>readCompleteRowPages((from,to)=>{
   signal.throwIfAborted()
   return access.db.from('events').select('id,name',{count:'exact'})
    .order('start_at',{ascending:false,nullsFirst:false}).order('id').range(from,to).retry(false).abortSignal(signal)
  },row=>row?.id),parent)
   .then(data=>({data,error:null})).catch(()=>({data:null,error:true}))
  :null
 const [lookup,events]=await Promise.all([lookupRead,eventsRead])
 if(parent?.aborted)throw Error('integration_access_unavailable')
 return {
  access:{ok:access.ok},lookup,
  events,
  oauthStorageReady:access.ok&&validIntegrationMasterKey(process.env.UPT_INTEGRATION_ENCRYPTION_KEY),
  weeztixReady:access.ok&&Boolean(process.env.UPT_WEEZTIX_OAUTH_CLIENT_ID&&process.env.UPT_WEEZTIX_OAUTH_CLIENT_SECRET),
  oauthReady:{sumup:access.ok&&userOAuthReady('sumup'),peppol:access.ok&&userOAuthReady('peppol')},
 }
}
