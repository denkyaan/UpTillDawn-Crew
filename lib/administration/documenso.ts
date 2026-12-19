/**
 * Server-only Documenso connection. No API token is ever sent to a browser.
 * Sending envelopes remains disabled until a signing instance is configured.
 */
import "server-only"
import {inspectDocumensoStatus,notConfiguredSigningConnection,type SigningConnectionStatus} from "./documenso-probe-status.ts"

export type {SigningConnectionStatus} from "./documenso-probe-status.ts"

export function getDocumensoConfig(){
 const raw=process.env.DOCUMENSO_BASE_URL
 const token=process.env.DOCUMENSO_API_KEY
 if(!raw||!token)return null
 let url:URL
 try{url=new URL(raw)}catch{return null}
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash)return null
 if(!url.hostname||url.hostname==="localhost"||url.hostname.endsWith(".local"))return null
 return {baseUrl:url.origin,apiKey:token}
}

export async function checkSigningConnection(signal?:AbortSignal):Promise<SigningConnectionStatus>{
 const config=getDocumensoConfig()
 return config?inspectDocumensoStatus(config.baseUrl,signal):notConfiguredSigningConnection
}

/** Explicitly disabled until a validated document-upload and signing flow exists. */
export function signingDispatchEnabled():false{
 return false
}
