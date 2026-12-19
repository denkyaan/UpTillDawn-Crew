import "server-only"
import {getManagedIntegrationConfig,saveIntegrationCredentials} from "./integration-store"
import {refreshUserOAuthToken,oauthStoredConfiguration,type UserOAuthProvider} from "./provider-user-oauth"
import type {createClient} from "@/lib/supabase/crew-server"
type Db=Awaited<ReturnType<typeof createClient>>

/** Browser never receives any token. Refresh on demand using UpTillDawn's OAuth app. */
export async function authorizedProviderOAuthConfig(db:Db,provider:UserOAuthProvider){
 const stored=await getManagedIntegrationConfig(db,provider)
 if(!stored)return null
 const prefix=provider==="sumup"?"SUMUP":"BILLIT"
 const access=stored[prefix+"_OAUTH_ACCESS_TOKEN"],refresh=stored[prefix+"_OAUTH_REFRESH_TOKEN"]
 const expiry=Number(stored[prefix+"_OAUTH_EXPIRES_AT"])
 if(!access||!refresh)return null // Legacy manual configuration is not OAuth.
 if(!Number.isSafeInteger(expiry))throw Error("oauth_config_unavailable")
 // Allow a 2-minute safety buffer. Invalid/revoked grants must be reauthorized.
 if(expiry>Date.now()/1000+120)return stored
 // Use the previously granted environment before sending a refresh request.
 // A deployment-default change cannot move an existing grant to another endpoint.
 const approvedEnvironment=stored.BILLIT_OAUTH_ENV
 if(provider==="peppol"&&approvedEnvironment!=="sandbox"&&approvedEnvironment!=="production")
  throw Error("oauth_environment_changed")
 const oauthEnv=provider==="peppol"?{...process.env,UPT_BILLIT_OAUTH_ENV:approvedEnvironment}:process.env
 const rotated=await refreshUserOAuthToken(provider,refresh,oauthEnv)
 if(!rotated)throw Error("oauth_reauthorization_required")
 const next=oauthStoredConfiguration(provider,rotated,oauthEnv)
 await saveIntegrationCredentials(db,provider,next)
 return next
}
