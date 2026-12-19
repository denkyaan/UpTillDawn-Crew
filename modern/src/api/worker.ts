import {GOD_SESSION_UNAVAILABLE,SIGNED_ACCESS_UNAVAILABLE} from '../../../lib/god-session-check.ts'
import {withRequestDeadline} from '../../../lib/request-deadline.ts'
import {readStrictJson} from '../../../lib/strict-json-body.ts'
import type {ManagedGodGitHubBindings} from '../../../lib/god-managed-github-read.ts'
import {briefingAccessUnavailable,readBriefingAccess} from '../../../lib/briefing-session.ts'
import {Hono} from "hono"
import {originalApiAllowed} from "./main-source.ts"
import {sourceReadSession,attachSourceCookies,pushConfigResponse} from "./native-main-reads.ts"
import {administrationCsvResponse,type AdminExportDb} from "./native-administration-exports.ts"
import {administrationReportResponse,type AdminReportKind} from "./native-administration-reports.ts"
import {createClient} from "@supabase/supabase-js"
import {isActive,parseIdentity} from "../shared/identity.ts"
import {sanitizedMakerRoute,sanitizedMakerName,sanitizedMakerSeverity} from "./god-redaction.ts"
import {
 isOAuthProvider,oauthReady,oauthOrigin,oauthCallback,
 authorizationUrl,startOAuthState,verifyOAuthState,clearOAuthCookie,
 sealOAuthToken,exchangeOAuthCode,tokenConfiguration,type OAuthBindings
} from "./provider-oauth.ts"
import {scannerReady,scannerOrigin,validScanRequest,scanWeeztix,type ScannerBindings,type RpcDb} from "./weeztix-scan.ts"
import {nativeMainAuthResponse,type MainAuthBindings} from "./main-auth.ts"
import {resolveMainGeoapifyKey} from "./native-main-private-config.ts"
import {MAIN_ORIGIN,runtimeForRequest} from "./runtime-scope.ts"
import {makerReadResponse,userErrorReportReadResponse,type GodReadPath,type ReadDb} from "./native-maker-reads.ts"
import {nativeAdminActionAllowed,nativeAdminActionResponse,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {nativeWaveTwoAllowed,nativeWaveTwoActionResponse} from "./native-platform-actions.ts"
import {nativeWaveThreeAllowed,nativeWaveThreeActionResponse} from "./native-event-shift-actions.ts"
import {nativeInventoryActionAllowed,nativeInventoryActionResponse} from "./native-inventory-checklist-actions.ts"
import {nativeRosterActionAllowed,nativeRosterActionResponse} from "./native-roster-handover-actions.ts"
import {nativeCatalogActionAllowed,nativeCatalogActionResponse} from "./native-catalog-event-actions.ts"
import {megaPeopleAllowed,megaPeopleResponse} from "./native-mega-people-actions.ts"
import {megaOperationsAllowed,megaOperationsResponse} from "./native-mega-operations-actions.ts"
import {megaCrewEventAllowed,megaCrewEventResponse} from "./native-mega-crew-event-actions.ts"
import {megaMakerAllowed,megaMakerResponse,godLogoutId,originalGodLogout} from "./native-mega-maker-actions.ts"
import {nativeWaveNineAllowed,nativeWaveNineResponse} from "./native-wave-nine-safe-actions.ts"
import {finalCrewActionAllowed,finalCrewActionResponse} from "./native-final-crew-actions.ts"
import {finalOperationsActionAllowed,finalOperationsActionResponse} from "./native-final-operations-actions.ts"
import {finalAdminDetailsAllowed,finalAdminDetailsResponse} from "./native-final-admin-details.ts"
import {finalFinanceActionAllowed,finalFinanceResponse} from "./native-final-finance-actions.ts"
import {finalAgreementsAllowed,finalAgreementsResponse} from "./native-final-agreements-actions.ts"
import {nativeBankStatementRegister,nativeProviderSettlementRegister} from "./native-bank-settlement-registers.ts"
import {nativeBankStatementImport,nativeBankStatementReview,nativeProviderSettlementApprove} from "./native-bank-settlement-writes.ts"
import {nativeAdministrationPermission,nativeFinancialAttachment,nativePeppolPreparation} from "./native-admin-document-routes.ts"
import {nativeBookingNotesGet,nativeBookingNotesPost} from "./native-booking-notes.ts"
import {nativePushSubscription,nativeTranslateChat,type NativeTranslationAI} from "./native-push-translation.ts"
import {nativeProviderMappingCreate,nativeProviderMappingUpdate,nativeProviderTransactionsImport} from "./native-provider-mutations.ts"
import {nativeInvoiceLinesImport,nativeTicketSalesImport} from "./native-final-imports.ts"
import {nativeBookingNotesProposal,nativeAdministrationAssistant,nativeOperationalAdminAssistant} from "./native-final-ai-assistants.ts"
import {nativeArtistContractArchive,nativeArtistContractPrint} from "./native-artist-agreements.ts"
import {nativeUserErrorReportPost} from "./native-error-ingest.ts"
import {nativeBriefingMediaExtract} from "./native-briefing-media.ts"
import {nativeOriginalBriefingAnalyze} from "./native-original-briefing-analysis.ts"
import {nativeOriginalAdministrationOcr} from "./native-original-administration-ocr.ts"
import {nativeOriginalViewData} from "./native-original-view-data.ts"
import {nativeMainOcrDiagnostic} from "./native-original-ocr-diagnostic.ts"
import {nativeGodPreviewRolePost,nativeGodRulesPost} from "./native-maker-writes.ts"
import {isGodLogSnapshot} from "../../../lib/god-log-snapshot.ts"
import {makerObservabilityResponse} from "./native-maker-observability.ts"
import {nativeMakerStudioReadResponse} from "./native-maker-studio-reads.ts"
import {nativeIntegrationsSummary} from "./native-integration-read.ts"
import {nativeMakerSourcePost} from "./native-maker-source-post.ts"
import {nativeMakerSqlPost} from "./native-maker-sql-post.ts"
import {nativeMakerAiProposal} from "./native-maker-ai-proposals.ts"
import {nativeMakerTextExecution} from "./native-maker-text-execution.ts"
import {nativeWeeztixSourceScan} from "./native-weeztix-original-scan.ts"
import {nativeMakerBusinessResponse} from "./native-maker-business-writes.ts"
import {nativeIntegrationMutation} from "./native-integration-mutations.ts"
import {nativePontoGet,nativePontoPost} from "./native-ponto-integration.ts"
import {nativeProviderConnectionCheck} from "./native-provider-connection.ts"
import {nativeFinanceExportResponse} from "./native-finance-export.ts"
import {nativeGuestlistImport,type GuestlistAI} from "./native-original-guestlist.ts"
import {nativeSalesXlsx,nativeWorkSessionsXlsx} from "./native-original-xlsx-exports.ts"
import {nativeOriginalProviderOAuth,nativeOriginalWeeztixOAuth} from "./native-original-provider-oauth.ts"
import {nativePortalSwitchResponse,portalSwitchUnavailable,nativeFacebookEventResponse,nativeGeoapifyAutocompleteResponse} from "./native-standalone-routes.ts"

import {nativeStaffRegister,type NativeStaffRegisterEnvironment} from "./native-staff-register.ts"
import {inactivePreviewDenial,type InactivePreviewEnvironment} from "./native-preview-read-only.ts"

type Bindings={SUPABASE_URL:string;SUPABASE_ANON_KEY:string;UPT_WEEZTIX_OAUTH_ORIGIN?:string;CONTRACT_ISSUER_EMAIL?:string;CLOUDFLARE_OBSERVABILITY_CONFIG?:string;AI?:NativeTranslationAI;UPT_MIGRATION_ALLOW_WRITES?:string;GEOAPIFY_API_KEY?:string;DOCUMENSO_API_KEY?:string;DOCUMENSO_BASE_URL?:string;CLOUDMERSIVE_OCR_API_KEY?:string;UPT_ENABLE_EXTERNAL_BRIEFING_AI?:string;OPENAI_API_KEY?:string;ASSETS?:{fetch:(request:Request)=>Promise<Response>}}&NativeStaffRegisterEnvironment&ManagedGodGitHubBindings&OAuthBindings&ScannerBindings&Omit<MainAuthBindings,"MAIN_AUTH">&Pick<InactivePreviewEnvironment,"UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY">
const app=new Hono<{Bindings:Bindings}>()

// If a future rename accidentally binds the former Main service to THIS
// candidate, terminate the first forwarded hop. Never recurse into the same
// Worker until Cloudflare Free CPU/memory limits are exhausted.
app.use("*",async(c,next)=>{
 if(c.req.header("x-uptilldawn-main-bridge")==="original-read-v1")
  return c.json({error:"main_backend_recursion_blocked"},508)
 // Any explicitly configured profile must match its exact host and DB.
 // No request or binding may promote a QA runtime into Production.
 if(c.env?.UPT_MIGRATION_RUNTIME_TARGET!==undefined&&
   (!runtimeForRequest(c.req.url,c.env)||!c.env.SUPABASE_ANON_KEY?.startsWith("sb_publishable_")))
  return c.json({error:"runtime_scope_denied"},503,{"Cache-Control":"private, no-store"})
 const blocked=c.env?inactivePreviewDenial(c.req.raw,c.env):null
 if(blocked)return blocked
 await next()
})

// Static navigation and images bypass this Worker entirely. Only /api/*
// invokes Hono, with no Next runtime, SSR, or privileged application secrets.
app.use("/api/*",async(c,next)=>{
 await next()
 c.header("Cache-Control","private, no-store")
 c.header("X-Content-Type-Options","nosniff")
 c.header("Referrer-Policy","no-referrer")
 c.header("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'")
})

app.get("/api/v1/health",c=>{
 c.header("X-UpTillDawn-Backend-Protocol","native-http-v1")
 if(c.env.UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY==="true")c.header("X-UpTillDawn-Preview-Policy","native-read-only-v1")
 // Public deployment readiness only. Do not invoke authentication, private
 // configuration, Supabase or mail to discover the visible Worker version.
 if(c.env.UPT_MIGRATION_NATIVE_AUTH_ENABLED==="true")
  c.header("X-UpTillDawn-Auth-Protocol","native-direct-v1")
 else if(c.env.MAIN_AUTH_RUNTIME)
  c.header('X-UpTillDawn-Auth-Protocol','main-auth-native-v1')
 return c.json({ok:true,service:"uptilldawn-local-first-api"})
})

/** Source-identical read routes. Preserve real Supabase SSR cookies and
 * original user-scoped RPC access; do not invoke the legacy Next Worker. */
app.get("/api/push/config",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:actor.status===401?"Aanmelden vereist.":SIGNED_ACCESS_UNAVAILABLE},actor.status,{"Cache-Control":"no-store"})
 return attachSourceCookies(await pushConfigResponse(actor.db,c.req.raw.signal),actor)
})

// The original source serializers, RLS and permission RPCs are reused.
// No Next/SSR or original Main Worker binding for these six read-only
// administrative requests. Each GET authenticates its own signed session.
for(const [path,kind] of [
 ["/api/administration/finance/summary/export","finance"],
 ["/api/administration/ticketing/event-summary","tickets"],
 ["/api/administration/ticketing/export","ticket-sales"],
 ["/api/administration/payroll/export","payroll"]
] as const){
 app.get(path,async c=>{
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return c.json({error:kind==="payroll"?"access_denied":"forbidden"},actor.status)
  return attachSourceCookies(await administrationCsvResponse(
   actor.db as unknown as AdminExportDb,kind,
   new URL(c.req.url).searchParams.get("event"),c.req.raw.signal),actor)
 })
}
for(const [path,kind] of [
 ["/api/administration/provider-mappings","provider-mappings"],
 ["/api/administration/provider-transactions","provider-transactions"]
] as const){
 app.get(path,async c=>{
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return c.json({error:"access_denied"},actor.status)
  return attachSourceCookies(await administrationReportResponse(
   actor.db as unknown as import("@supabase/supabase-js").SupabaseClient,
   kind as AdminReportKind,c.req.url,c.req.raw.signal),actor)
 })
}

// A failed session lookup is retryable; only confirmed denial asks for sign-in.
function godSourceSessionError(status:401|503){
 return Response.json({error:status===401?"Meld opnieuw aan bij God Mode.":GOD_SESSION_UNAVAILABLE},
  {status,headers:{"Cache-Control":"no-store"}})
}

// Owner-only God Mode reads and user error-report status no longer invoke
// the expensive Next/SSR Worker. Writes and cross-environment operations
// remain on the original authenticated service.
for(const path of [
 "/api/god/automation-rules","/api/god/preview-role","/api/god/rules",
 "/api/god/data","/api/god/error-reports"
] as const){
 app.get(path,async c=>{
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await makerReadResponse(
   actor.db as unknown as ReadDb,c.req.raw,actor.cookieHeader,path as GodReadPath),actor)
 })
}
// Three signed, read-only original Maker observability routes. Never forward
// the QA or production JWT to a different Supabase project; management secrets
// stay private and cross-environment reads remain manually authorized.
for(const path of ["/api/god/logs","/api/god/platform-logs","/api/god/cloudflare-logs"] as const){
 app.get(path,async c=>{
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await makerObservabilityResponse(
   actor.db,c.req.raw,actor.cookieHeader,c.env,path
  ),actor)
 })
}
// Two original Maker Studio read endpoints now run natively without Next.
// The original GitHub source editor writes, SQL execution and production
// switching remain on their separately secured, explicitly gated paths.
for(const path of ["/api/god/source","/api/god/sql","/api/god/overview"] as const){
 app.get(path,async c=>{
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await nativeMakerStudioReadResponse(
   actor.db,c.req.raw,actor.cookieHeader,c.env,path
  ),actor)
 })
}

// Original Maker mutations: signed Supabase actor + expiring private God
// session + the source SQL permission/RLS gates. Public QA writes are stopped
// before cookie validation, GitHub calls or database mutations.
for(const [path,kind] of [
 ["/api/god/automation-rules","automation"],
 ["/api/god/data","data"],
 ["/api/god/error-reports","report"],
 ["/api/god/connection","connect"]
] as const){
 app.post(path,async c=>{
  if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
   return c.json({error:"migration_writes_disabled"},503)
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await nativeMakerBusinessResponse(
   actor.db,c.req.raw,actor.cookieHeader,c.env,kind
  ),actor)
 })
}
app.delete("/api/god/connection",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return godSourceSessionError(actor.status)
 return attachSourceCookies(await nativeMakerBusinessResponse(
  actor.db,c.req.raw,actor.cookieHeader,c.env,"disconnect"
 ),actor)
})

// Native God Mode studio: original source proposals and SQL queries remain
// separately Maker-authenticated and are stopped BEFORE any I/O on QA.
// Code and UI editor AI only return reviewable proposals and cannot commit.
for(const [path,kind] of [
 ["/api/god/source","source"],
 ["/api/god/sql","sql"]
] as const){
 app.post(path,async c=>{
  if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
   return c.json({error:"migration_writes_disabled"},503)
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await (kind==="source"
   ?nativeMakerSourcePost(actor.db,c.req.raw,actor.cookieHeader,c.env)
   :nativeMakerSqlPost(actor.db,c.req.raw,actor.cookieHeader,c.env)),actor)
 })
}
for(const [path,kind] of [
 ["/api/god/code-assistant","code"],
 ["/api/edit-assistant","edit"]
] as const){
 app.post(path,async c=>{
  // Both operations produce uncommitted proposals, never mutate data.
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return c.json({error:"God Mode sessie vereist."},actor.status)
  return attachSourceCookies(await nativeMakerAiProposal(
   actor.db,c.req.raw,actor.cookieHeader,c.env,kind,c.env.AI
  ),actor)
 })
}

// Complete original natural-language two-stage Maker proposal. It can mark
// reports as working, so it is gated on isolated QA until reviewed acceptance.
app.post("/api/god/text-execution",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return godSourceSessionError(actor.status)
 return attachSourceCookies(await nativeMakerTextExecution(
  actor.db,c.req.raw,actor.cookieHeader,c.env,c.env.AI
 ),actor)
})

// Existing original browser-facing scan path. Never bypass the independent
// PWA scanner flag, signed user and scoped SQL event/workplace authorization.
app.post("/api/weeztix/scan",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 if(c.env.UPT_MIGRATION_SCANNING_ENABLED!=="true")
  return c.json({ok:false,code:"not_configured"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({ok:false,code:actor.status===401?"unauthorized":"forbidden"},actor.status)
 return attachSourceCookies(await nativeWeeztixSourceScan(
  actor.db,actor.identity,c.req.raw,c.env
 ),actor)
})

app.get("/api/error-reports",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:actor.status===401?"Aanmelden vereist.":SIGNED_ACCESS_UNAVAILABLE},actor.status,{"Cache-Control":"no-store"})
 return attachSourceCookies(await userErrorReportReadResponse(
  actor.db as unknown as ReadDb,c.req.raw),actor)
})

// Exact read-only original endpoints now execute without the legacy Worker.
// Customer-configurable connection metadata and recent audit, no credentials.
// Native GET only. Provider credential writes/OAuth are disabled on Main QA.
app.get("/api/administration/integrations",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"forbidden"},actor.status)
 return attachSourceCookies(await nativeIntegrationsSummary(
  actor.db,c.req.raw,c.env
 ),actor)
})

// Customer-managed provider configuration: original encrypted SQL vault,
// role verification and mandatory same-origin check. No public QA mutations.
for(const method of ["POST","DELETE"] as const){
 const handler=async (request:Request,env:Bindings)=>{
  if(env.UPT_MIGRATION_ALLOW_WRITES!=="true")
   return Response.json({error:"migration_writes_disabled"},{status:503})
  const actor=await sourceReadSession(request,env)
  if(!actor.ok)return Response.json({error:"forbidden"},{status:actor.status})
  return attachSourceCookies(await nativeIntegrationMutation(
   actor.db,request,env,method
  ),actor)
 }
 if(method==="POST")app.post("/api/administration/integrations",c=>handler(c.req.raw,c.env))
 else app.delete("/api/administration/integrations",c=>handler(c.req.raw,c.env))
}

// Ponto AIS and four-provider connection validation are run in the isolated
// Worker, never by a privileged Next service hop. Financial POSTs always
// require the explicit migration QA write gate before database/provider I/O.
app.get("/api/administration/integrations/ponto",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"access_denied"},actor.status)
 return attachSourceCookies(await nativePontoGet(actor.db,c.env,c.req.raw.signal),actor)
})
app.post("/api/administration/integrations/ponto",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"access_denied"},actor.status)
 return attachSourceCookies(await nativePontoPost(actor.db,c.req.raw,c.env),actor)
})
app.post("/api/admin/provider-connection-check",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({status:"unavailable",error:"unauthorized"},actor.status)
 return attachSourceCookies(await nativeProviderConnectionCheck(actor.db,c.req.raw,c.env),actor)
})

// Original customer-facing GET OAuth consent and callback URLs. Both start
// and callback mutate browser/vault state; never treat GET as a safe QA read.
// No legacy Worker, provider request or SQL writes while QA gates are off.
for(const [path,phase] of [
 ["/api/administration/integrations/oauth/:provider/start","start"],
 ["/api/administration/integrations/oauth/:provider/callback","callback"]
] as const){
 app.get(path,async c=>{
  if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"||
     c.env.UPT_MIGRATION_OAUTH_ENABLED!=="true")
   return c.json({error:"migration_writes_disabled"},503)
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return c.json({error:"forbidden"},actor.status)
  return attachSourceCookies(await nativeOriginalProviderOAuth(
   actor.db,actor.identity.id,c.req.raw,c.env,c.req.param("provider"),phase
  ),actor)
 })
}
for(const [path,phase] of [
 ["/api/administration/integrations/weeztix/start","start"],
 ["/api/administration/integrations/weeztix/callback","callback"]
] as const){
 app.get(path,async c=>{
  if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"||
     c.env.UPT_MIGRATION_OAUTH_ENABLED!=="true")
   return c.json({error:"migration_writes_disabled"},503)
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return c.json({error:"forbidden"},actor.status)
  return attachSourceCookies(await nativeOriginalWeeztixOAuth(
   actor.db,actor.identity.id,c.req.raw,c.env,phase
  ),actor)
 })
}

// All original guestlist input types: CSV/TXT/XLSX are Worker-local;
// rich documents use the existing optional Cloudflare AI (no new paid API).
// Original admin-only SQL privilege and input limits are repeated natively.
app.post("/api/guestlist/import",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 return attachSourceCookies(await nativeGuestlistImport(
  actor.db,actor.identity.id,c.req.raw,c.env.AI as GuestlistAI|undefined
 ),actor)
})

// Original Excel exports now run on the signed, RLS-scoped Hono Worker.
app.get("/api/uptilldawn/export",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return new Response("Aanmelden vereist.",{status:actor.status})
 return attachSourceCookies(await nativeWorkSessionsXlsx(actor.db,actor.identity.id,c.req.raw.signal),actor)
})
app.get("/api/uptilldawn/sales-export",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return new Response("Aanmelden vereist.",{status:actor.status})
 return attachSourceCookies(await nativeSalesXlsx(actor.db,c.req.raw,actor.identity.id),actor)
})
app.get("/api/administration/finance/export",async c=>{
 const request=c.req.raw
 const headers={"Cache-Control":"private, no-store"}
 try{return await withRequestDeadline(27_000,async signal=>{
  const actor=await sourceReadSession(request,c.env)
  signal.throwIfAborted()
  if(!actor.ok)return c.json({error:actor.status===401?"Unauthorized":"Service unavailable"},actor.status,headers)
  return attachSourceCookies(await nativeFinanceExportResponse(actor.db,actor.identity,signal),actor)
 },request.signal)}catch{return c.json({error:"Service unavailable"},503,headers)}
})
app.get("/api/facebook-event",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 return attachSourceCookies(await nativeFacebookEventResponse(actor.db,actor.identity,c.req.raw),actor)
})
app.get("/api/geocode/autocomplete",async c=>{
 // Execute the native signed route; only private scoped configuration
 // may be requested after approval, rate and input guards.
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 const scope=runtimeForRequest(c.req.raw.url,c.env)
 return attachSourceCookies(await nativeGeoapifyAutocompleteResponse(
  actor.db,c.req.raw,()=>resolveMainGeoapifyKey(c.env),scope?.standalone===true&&scope.requestOrigin===MAIN_ORIGIN
 ),actor)
})
app.get("/portals/switch/:portal",async c=>{
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return actor.status===503
  ?portalSwitchUnavailable(c.req.raw,c.req.param("portal"))
  :new Response(null,{status:307,headers:{Location:"/login","Cache-Control":"private, no-store"}})
 return attachSourceCookies(await nativePortalSwitchResponse(
  actor.db,actor.identity,c.req.raw,c.req.param("portal")
 ),actor)
})

// Native backend wave: original URLs and DTOs, no Next/legacy calls.
// Every admin operation verifies a fresh signed SSR session and database
// permission. Disabled QA writes are rejected BEFORE signing or SQL.
const adminRoute=async(
 request:Request,env:Bindings,
 execute:(db:import("@supabase/supabase-js").SupabaseClient,actorId:string)=>Promise<Response>,
 mutation=false
):Promise<Response>=>{
 if(mutation&&env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return Response.json({error:"migration_writes_disabled"},{status:503})
 const actor=await sourceReadSession(request,env)
 if(!actor.ok)return Response.json({error:"access_denied"},{status:actor.status})
 // Bound authorization before dispatch so a late grant can never start the action.
 const permitted=await withRequestDeadline(5_000,signal=>
  nativeAdministrationPermission(actor.db,signal),request.signal).catch(()=>503)
 if(permitted!==200||request.signal.aborted)return attachSourceCookies(
  Response.json({error:"access_denied"},{status:request.signal.aborted?503:permitted}),actor)
 return attachSourceCookies(await execute(actor.db,actor.identity.id),actor)
}
// Source-preserved imports and three bounded AI assistants. All POSTs
// remain blocked on public Main-QA until transaction and per-role acceptance.
// Original artist agreements are private NON-SPA routes. A browser that
// is not logged in is redirected to the same original login UI, not served
// a blank static shell. Every file is authorized with signed SQL & Storage RLS.
const artistContractUnavailable=(error="contract_read_unavailable")=>Response.json({error},{status:503,headers:{"Cache-Control":"private, no-store"}})
const artistAgreementRoute=async(
 req:Request,env:Bindings,
 handler:(db:import("@supabase/supabase-js").SupabaseClient,signal:AbortSignal)=>Promise<Response>
):Promise<Response>=>{
 try{return await withRequestDeadline(7000,async signal=>{
  const actor=await sourceReadSession(req,env)
  if(signal.aborted)return artistContractUnavailable()
  if(!actor.ok){
   if(actor.status===503)return artistContractUnavailable("access_unavailable")
   return new Response(null,{status:307,headers:{
    Location:"/login","Cache-Control":"private, no-store"
   }})
  }
  const permission=await nativeAdministrationPermission(actor.db,signal)
  if(signal.aborted)return artistContractUnavailable()
  if(permission===503)return artistContractUnavailable("access_unavailable")
  if(permission!==200)return new Response(null,{status:307,headers:{
   Location:"/portals","Cache-Control":"private, no-store"
  }})
  return attachSourceCookies(await handler(actor.db,signal),actor)
 },req.signal)}catch{return artistContractUnavailable()}
}
app.get("/portals/administration/modules/artists/:id/agreement/archive/:versionId",c=>
 artistAgreementRoute(c.req.raw,c.env,(db,signal)=>nativeArtistContractArchive(
  db,c.req.raw,c.req.param("id"),c.req.param("versionId"),signal
  )))
app.get("/portals/administration/modules/artists/:id/agreement/print/:versionId",c=>
 artistAgreementRoute(c.req.raw,c.env,(db,signal)=>nativeArtistContractPrint(
  db,c.req.param("id"),c.req.param("versionId"),c.env.CONTRACT_ISSUER_EMAIL,signal
  )))
app.post("/api/error-reports",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:actor.status===401?"Aanmelden vereist.":SIGNED_ACCESS_UNAVAILABLE},actor.status,{"Cache-Control":"no-store"})
 let schedule:((job:Promise<unknown>)=>void)|undefined
 try{const runtime=c.executionCtx;schedule=job=>runtime.waitUntil(job)}catch{}
 return attachSourceCookies(await nativeUserErrorReportPost(
  actor.db,c.req.raw,c.env.AI,schedule
 ),actor)
})
// No cloud document conversion, no OpenAI/Cloudmersive dependency: Office
// images remain parsed locally with bounded ZIP inflate and signed role checks.
// Maker edits can never be unlocked by selecting a preview role.
// The second original God session token is revalidated with the owner RPC
// for every POST, besides the ordinary signed SSR identity.
for(const [path,handler] of [
 ["/api/god/preview-role",nativeGodPreviewRolePost],
 ["/api/god/rules",nativeGodRulesPost]
] as const){
 app.post(path,async c=>{
  if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
   return c.json({error:"migration_writes_disabled"},503)
  const actor=await sourceReadSession(c.req.raw,c.env)
  if(!actor.ok)return godSourceSessionError(actor.status)
  return attachSourceCookies(await handler(
   actor.db,c.req.raw,actor.cookieHeader
  ),actor)
 })
}
// Original three document-analysis endpoints. Neither the original local
// briefing UI nor the existing Main Worker is modified. All user uploads are
// denied in public QA before signed-auth, Supabase or provider calls.
app.post("/api/briefing-analyze",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:actor.status===401?"Niet ingelogd.":briefingAccessUnavailable},actor.status,{"Cache-Control":"no-store"})
 return attachSourceCookies(await nativeOriginalBriefingAnalyze(
  c.req.raw,actor.db,actor.identity.id,c.env
 ),actor)
})
app.post("/api/administration/ocr",c=>
 adminRoute(c.req.raw,c.env,(_db,actorId)=>
  nativeOriginalAdministrationOcr(c.req.raw,actorId,c.env.CLOUDMERSIVE_OCR_API_KEY),true))
// Deployment identity, not a browser session; this does NOT work from
// Main-QA, which is a different hostname from the original Main Worker.
app.post("/api/diagnostics/cloudmersive-ocr",c=>
 nativeMainOcrDiagnostic(c.req.raw,c.env.CLOUDMERSIVE_OCR_API_KEY))
app.post("/api/briefing-extract-media",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:actor.status===401?"Niet ingelogd.":briefingAccessUnavailable},actor.status,{"Cache-Control":"no-store"})
 const access=await readBriefingAccess(actor.identity.id,()=>actor.db.rpc("upt_current_session_context"),c.req.raw.signal)
 if(access==="unavailable")return c.json({error:briefingAccessUnavailable},503)
 if(access!=="allowed")return c.json({error:"Geen toegang."},403)
 return attachSourceCookies(await nativeBriefingMediaExtract(c.req.raw),actor)
})
app.post("/api/administration/finance/invoice-lines/import",c=>
 adminRoute(c.req.raw,c.env,db=>nativeInvoiceLinesImport(db,c.req.raw),true))
app.post("/api/administration/ticketing/import",c=>
 adminRoute(c.req.raw,c.env,db=>nativeTicketSalesImport(db,c.req.raw),true))
app.post("/api/administration/assistant/booking-notes/propose",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBookingNotesProposal(db,c.req.raw,c.env.AI),true))
app.post("/api/administration/assistant",c=>
 adminRoute(c.req.raw,c.env,db=>nativeAdministrationAssistant(db,c.req.raw,c.env.AI),true))
app.post("/api/admin-assistant",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 const access=await withRequestDeadline(5000,signal=>actor.db
  .rpc("upt_is_admin",{uid:actor.identity.id}).retry(false).abortSignal(signal),c.req.raw.signal).catch(()=>null)
 if(!access||access.error)return c.json({error:"Toegangscontrole tijdelijk niet beschikbaar."},503)
 if(access.data!==true)return c.json({error:"Geen toegang."},403)
 return attachSourceCookies(await nativeOperationalAdminAssistant(
  actor.db,c.req.raw,c.env.AI
 ),actor)
})
app.post("/api/administration/provider-mappings",c=>
 adminRoute(c.req.raw,c.env,(db,actorId)=>nativeProviderMappingCreate(db,actorId,c.req.raw),true))
app.patch("/api/administration/provider-mappings/:id",c=>
 adminRoute(c.req.raw,c.env,db=>nativeProviderMappingUpdate(db,c.req.param("id"),c.req.raw),true))
app.post("/api/administration/provider-transactions",c=>
 adminRoute(c.req.raw,c.env,db=>nativeProviderTransactionsImport(db,c.req.raw),true))
app.get("/api/administration/bank-statements",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBankStatementRegister(db,c.req.raw.signal)))
app.post("/api/administration/bank-statements",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBankStatementImport(db,c.req.raw),true))
app.patch("/api/administration/bank-statements",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBankStatementReview(db,c.req.raw),true))
app.get("/api/administration/provider-settlements",c=>
 adminRoute(c.req.raw,c.env,db=>nativeProviderSettlementRegister(db,c.req.raw.signal)))
app.post("/api/administration/provider-settlements",c=>
 adminRoute(c.req.raw,c.env,db=>nativeProviderSettlementApprove(db,c.req.raw),true))
app.get("/api/administration/finance/attachments/:id",c=>
 adminRoute(c.req.raw,c.env,db=>nativeFinancialAttachment(db,c.req.param("id"),c.env.SUPABASE_URL,c.req.query("download")==="prepare",c.req.raw.signal)))
app.get("/api/administration/peppol/prepare",c=>
 adminRoute(c.req.raw,c.env,db=>nativePeppolPreparation(db,c.req.raw,false)))
// Read-only XML generation by POST; signed + CSRF checked, no database writes.
app.post("/api/administration/peppol/prepare",c=>
 adminRoute(c.req.raw,c.env,db=>nativePeppolPreparation(db,c.req.raw,true)))
app.get("/api/administration/assistant/booking-notes",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBookingNotesGet(db,c.req.raw)))
app.post("/api/administration/assistant/booking-notes",c=>
 adminRoute(c.req.raw,c.env,db=>nativeBookingNotesPost(db,c.req.raw),true))
app.post("/api/push/subscription",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 return attachSourceCookies(await nativePushSubscription(actor.db,c.req.raw,"POST"),actor)
})
app.delete("/api/push/subscription",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 return attachSourceCookies(await nativePushSubscription(actor.db,c.req.raw,"DELETE"),actor)
})
app.post("/api/translate-chat",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok)return c.json({error:"Aanmelden vereist."},actor.status)
 return attachSourceCookies(await nativeTranslateChat(c.req.raw,c.env.AI),actor)
})

// All six original signed view-data DTO IDs run directly in the QA Worker.
// No default legacy proxy for this endpoint, including malformed/unknown IDs.
app.post("/api/migration/view-data",async c=>{
 const request=c.req.raw,url=new URL(c.req.url)
 const site=request.headers.get("sec-fetch-site")
 if(request.headers.get("origin")!==url.origin||(site&&site!=="same-origin"))
  return c.json({error:"view_data_unavailable"},403)
 const actor=await sourceReadSession(request,c.env)
 if(!actor.ok)return c.json({error:"view_data_unavailable"},actor.status)
 return attachSourceCookies(await nativeOriginalViewData(
  actor.db,actor.identity,request,actor.cookieHeader,
  c.env as unknown as Readonly<Record<string,string|undefined>>
 ),actor)
})

// Compiled original Admin direct login route preserves its native 303,
// signed role/owner gates and Supabase chunked cookies without Next.
app.post("/api/auth/admin-login",c=>nativeMainAuthResponse(c.req.raw,c.env))
app.post("/api/auth/portal-login",c=>nativeMainAuthResponse(c.req.raw,c.env))
app.post("/api/auth/account-action",c=>nativeMainAuthResponse(c.req.raw,c.env))
app.get("/auth/callback",c=>nativeMainAuthResponse(c.req.raw,c.env))

app.get("/api/v1/session",async c=>{
 c.header("Cache-Control","private, no-store")
 const header=c.req.header("Authorization")||""
 const match=/^Bearer ([A-Za-z0-9._~+\/-]{30,8192})$/.exec(header)
 if(!match)return c.json({error:"authentication_required"},401)
 const url=c.env.SUPABASE_URL,key=c.env.SUPABASE_ANON_KEY
 if(!url||!key)return c.json({error:"service_unconfigured"},503)
 // PostgREST verifies this exact bearer and evaluates auth.uid() before
 // returning the SECURITY INVOKER result. Anon has no EXECUTE privilege and
 // the RPC takes no user argument. Do not separately call Auth/getClaims:
 // on a cold isolate that can double outbound work for every concurrent user.
 // No identity, token or response is shared across requests.
 const db=createClient(url,key,{global:{headers:{Authorization:"Bearer "+match[1]}},
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
 const receipt=await withRequestDeadline(3500,signal=>db.rpc("upt_current_session_context")
  .retry(false).abortSignal(signal),c.req.raw.signal).catch(()=>null)
 if(!receipt)return c.json({error:"identity_unavailable"},503)
 const {data:rows,error,status}=receipt
 if(status===401)return c.json({error:"authentication_required"},401)
 if(error!==null)return c.json({error:"identity_unavailable"},503)
 const identity=parseIdentity(Array.isArray(rows)&&rows.length===1?rows[0]:null)
 if(!identity||!isActive(identity))return c.json({error:"access_denied"},403)
 return c.json({id:identity.id,role:identity.role,effectiveRole:identity.effective_role,owner:identity.is_owner})
})

// Verified per-request identity: never trust browser-supplied roles. The
// publishable Supabase key is used with the current signed user's JWT only.
async function scopedActor(c:{req:{header:(key:string)=>string|undefined};env:Bindings},signal?:AbortSignal){
 const auth=c.req.header("Authorization")||""
 const match=/^Bearer ([A-Za-z0-9._~+-]{30,8192})$/.exec(auth)
 if(!match)return {error:"authentication_required" as const,status:401 as const}
 if(!c.env.SUPABASE_URL||!c.env.SUPABASE_ANON_KEY)
  return {error:"service_unconfigured" as const,status:503 as const}
 const db=createClient(c.env.SUPABASE_URL,c.env.SUPABASE_ANON_KEY,{
  global:{headers:{Authorization:"Bearer "+match[1]}},
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
 })
 const {data:claims,error:claimsError}=await db.auth.getClaims(match[1])
 signal?.throwIfAborted()
 if(claimsError||!claims?.claims?.sub)return {error:"authentication_required" as const,status:401 as const}
 const contextQuery=db.rpc("upt_current_session_context")
 const {data:context,error}=await (signal?contextQuery.retry(false).abortSignal(signal):contextQuery)
 if(error!==null||!Array.isArray(context)||context.length>1)
  return {error:"identity_unavailable" as const,status:503 as const}
 if(context.length===0)return {error:"access_denied" as const,status:403 as const}
 const identity=parseIdentity(context[0])
 if(!identity||identity.id!==claims.claims.sub)
  return {error:"identity_unavailable" as const,status:503 as const}
 if(!isActive(identity))return {error:"access_denied" as const,status:403 as const}
 return {db,identity}
}
const safeText=(value:unknown,max=180)=>typeof value==="string"?value.slice(0,max):null
const integrationProviders=new Set(["weeztix","sumup","peppol","banking","documenso"])
function exactIntegrationMetadata(value:unknown){
 if(!Array.isArray(value)||value.length>integrationProviders.size)return null
 const seen=new Set<string>()
 const configured:{provider:string;updatedAt:string}[]=[]
 for(const row of value){
  if(!row||typeof row!=="object"||Array.isArray(row))return null
  const {provider,updated_at:updatedAt}=row
  if(typeof provider!=="string"||!integrationProviders.has(provider)||seen.has(provider)||
   typeof updatedAt!=="string"||updatedAt.length>60||!/^\d{4}-\d{2}-\d{2}T/.test(updatedAt)||
   !Number.isFinite(Date.parse(updatedAt)))return null
  seen.add(provider)
  // Explicit allowlist: never send credential fields or account identifiers.
  configured.push({provider,updatedAt})
 }
 return configured
}

app.get("/api/v1/integrations/status",async c=>{
 c.header("Cache-Control","private, no-store")
 const signal=c.req.raw.signal
 const actor=await withRequestDeadline(6000,readSignal=>scopedActor(c,readSignal),signal).catch(()=>null)
 if(!actor)return c.json({error:"identity_unavailable"},503)
 if("error" in actor)return c.json({error:actor.error},actor.status)
 const access=await withRequestDeadline(5000,readSignal=>actor.db
  .rpc("upt_can_manage_integrations").retry(false).abortSignal(readSignal),signal).catch(()=>null)
 if(!access||access.error)return c.json({error:"permission_check_unavailable"},503)
 if(access.data!==true)return c.json({error:"access_denied"},403)
 const result=await withRequestDeadline(5000,readSignal=>actor.db
  .rpc("upt_integration_credentials",{p_action:"list"}).retry(false).abortSignal(readSignal),signal).catch(()=>null)
 const configured=result&&!result.error?exactIntegrationMetadata(result.data):null
 if(!configured)return c.json({error:"integration_status_unavailable"},503)
 return c.json({configured,connectionFlow:"requires_configured_provider_oauth",
  oauthReady:{
   sumup:c.env.UPT_MIGRATION_ALLOW_WRITES==="true"&&oauthReady(c.env,"sumup",c.req.url),
   peppol:c.env.UPT_MIGRATION_ALLOW_WRITES==="true"&&oauthReady(c.env,"peppol",c.req.url)
  }
 })
})


// A closed camera or connection form must release its unfinished upload.
async function boundedJson(request:Request,limit=4096):Promise<Record<string,unknown>|null>{
 const length=request.headers.get("content-length")
 if(length&&(!/^\d+$/.test(length)||Number(length)>limit))return null
 const result=await readStrictJson(request,limit,{signal:request.signal,timeoutMs:3500}).catch(()=>null)
 return result&&typeof result==="object"&&!Array.isArray(result)?result as Record<string,unknown>:null
}
async function managedOauthActor(c:Parameters<typeof scopedActor>[0],signal:AbortSignal){
 const actor=await withRequestDeadline(3500,readSignal=>scopedActor(c,readSignal),signal).catch(()=>null)
 if(!actor)return {error:"identity_unavailable" as const,status:503 as const}
 if("error" in actor)return actor
 const permission=await withRequestDeadline(2500,readSignal=>actor.db.rpc("upt_can_manage_integrations")
  .retry(false).abortSignal(readSignal),signal).catch(()=>null)
 if(!permission||permission.error)return {error:"integration_permission_unavailable" as const,status:503 as const}
 if(permission.data!==true)return {error:"access_denied" as const,status:403 as const}
 return actor
}
// POST only: Authorization bearer + Origin must match the operator-configured
// HTTPS origin. OAuth client secrets and encryption keys never leave Worker.
app.post("/api/v1/integrations/oauth/start",async c=>{
 if(!/^Bearer [A-Za-z0-9._~+-]{30,8192}$/.test(c.req.header("Authorization")||""))
  return c.json({error:"authentication_required"},401)
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"||c.env.UPT_MIGRATION_OAUTH_ENABLED!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await managedOauthActor(c,c.req.raw.signal)
 if("error" in actor)return c.json({error:actor.error},actor.status)
 const body=await boundedJson(c.req.raw)
 if(!body||!isOAuthProvider(body.provider))return c.json({error:"invalid_provider"},422)
 const provider=body.provider
 if(!oauthReady(c.env,provider,c.req.url))return c.json({error:"oauth_not_configured"},503)
 const origin=oauthOrigin(c.env,c.req.url)
 if(!origin||c.req.header("Origin")!==origin)return c.json({error:"origin_denied"},403)
 const master=c.env.UPT_INTEGRATION_ENCRYPTION_KEY!
 const {state,cookie}=await startOAuthState(provider,actor.identity.id,master)
 const url=authorizationUrl(c.env,provider,origin,state)
 c.header("Set-Cookie",cookie)
 return c.json({authorizeUrl:url})
})

app.post("/api/v1/integrations/oauth/complete",async c=>{
 if(!/^Bearer [A-Za-z0-9._~+-]{30,8192}$/.test(c.req.header("Authorization")||""))
  return c.json({error:"authentication_required"},401)
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"||c.env.UPT_MIGRATION_OAUTH_ENABLED!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const actor=await managedOauthActor(c,c.req.raw.signal)
 if("error" in actor)return c.json({error:actor.error},actor.status)
 const body=await boundedJson(c.req.raw)
 if(!body||!isOAuthProvider(body.provider))return c.json({error:"invalid_provider"},422)
 const provider=body.provider
 if(!oauthReady(c.env,provider,c.req.url))return c.json({error:"oauth_not_configured"},503)
 const origin=oauthOrigin(c.env,c.req.url)
 if(!origin||c.req.header("Origin")!==origin)return c.json({error:"origin_denied"},403)
 // Invalidate the browser's OAuth state regardless of any downstream failure.
 c.header("Set-Cookie",clearOAuthCookie(provider))
 if(typeof body.state!=="string"||typeof body.code!=="string"||
  !(await verifyOAuthState(provider,actor.identity.id,c.env.UPT_INTEGRATION_ENCRYPTION_KEY!,
   c.req.header("Cookie")||"",body.state)))
  return c.json({error:"oauth_state_denied"},403)
 const signal=c.req.raw.signal
 if(signal.aborted)return c.json({error:"provider_token_unavailable"},502)
 const token=await exchangeOAuthCode(c.env,provider,body.code,origin)
 if(!token||signal.aborted)return c.json({error:"provider_token_unavailable"},502)
 const ciphertext=await sealOAuthToken(provider,tokenConfiguration(provider,token,c.env),
  c.env.UPT_INTEGRATION_ENCRYPTION_KEY!)
 // The scoped RPC remains the only writer. A missing receipt is not a
 // failure confirmation, and must never cause a second save attempt.
 const receipt=await withRequestDeadline(5_000,writeSignal=>actor.db.rpc("upt_integration_credentials",{
  p_action:"save",p_provider:provider,p_ciphertext:ciphertext
 }).retry(false).abortSignal(writeSignal),signal).catch(()=>null)
 const data=receipt?.data
 if(!receipt||receipt.error||!data||typeof data!=="object"||Array.isArray(data)||(data as Record<string,unknown>).configured!==true)
  return c.json({error:"integration_save_unconfirmed"},503)
 return c.json({connected:true})
})

app.get("/api/v1/god/diagnostics",async c=>{
 c.header("Cache-Control","private, no-store")
 const signal=c.req.raw.signal
 const actor=await withRequestDeadline(3500,readSignal=>scopedActor(c,readSignal),signal).catch(()=>null)
 if(!actor)return c.json({error:"identity_unavailable"},503)
 if("error" in actor)return c.json({error:actor.error},actor.status)
 // Technical Maker does not receive business/financial integration authority.
 if(!actor.identity.is_owner)return c.json({error:"access_denied"},403)
 const ownership=await withRequestDeadline(2500,readSignal=>actor.db.rpc("upt_current_is_owner")
  .retry(false).abortSignal(readSignal),signal).catch(()=>null)
 if(!ownership||ownership.error)return c.json({error:"maker_check_unavailable"},503)
 if(ownership.data!==true)return c.json({error:"access_denied"},403)
 // Ephemeral God token exists on the Worker stack ONLY for this one request.
 // Never serialize it to JSON, use browser storage or place it in a cookie.
 const session=await withRequestDeadline(2500,readSignal=>actor.db.rpc("upt_god_login_owner")
  .retry(false).abortSignal(readSignal),signal).catch(()=>null)
 const token=session?.data
 if(!session||session.error||typeof token!=="string"||!token)return c.json({error:"maker_session_unavailable"},503)
 try{
  const result=await withRequestDeadline(3000,readSignal=>actor.db
   .rpc("upt_god_maker_log_snapshot",{p_token:token,p_limit:20}).retry(false).abortSignal(readSignal),signal).catch(()=>null)
  const snapshot=result?.data
  if(!result||result.error||!isGodLogSnapshot(snapshot,20))
   return c.json({error:"diagnostics_unavailable"},503)
  // No raw stack traces, metadata, client context, secrets or personal IDs.
  return c.json({
   audit:snapshot.audit.map(x=>({
    action:safeText(x.action,80),entityType:safeText(x.entity_type,80),
    at:safeText(x.created_at,60)
   })),
   recovery:snapshot.recovery.map(x=>({
    type:safeText(x.check_type,80),status:safeText(x.status,45),
    at:safeText(x.checked_at,60)
   })),
   errors:snapshot.errors.map(x=>({
    name:sanitizedMakerName(x.error_name),route:sanitizedMakerRoute(x.route),
    status:safeText(x.status,45),severity:sanitizedMakerSeverity(x.ai_severity),
    needsMaker:x.maker_action_required===true,
    count:typeof x.reported_count==="number"?x.reported_count:null,
    at:safeText(x.created_at,60)
   }))
  })
 }finally{
  // Invalidate issued sessions even when the caller has disconnected.
  await withRequestDeadline(750,cleanupSignal=>actor.db.rpc("upt_god_logout",{p_token:token})
   .retry(false).abortSignal(cleanupSignal)).catch(()=>null)
 }
})


// Ticket admission is a mutating provider operation, never an offline QR
// acceptance. The operator must explicitly enable both scanner endpoints and
// the exact Main HTTPS origin; the user must be authenticated and assigned to
// an entrance workplace, independently verified by Postgres.
app.post("/api/v1/tickets/weeztix/scan",async c=>{
 c.header("Cache-Control","private, no-store")
 const header=c.req.header("Authorization")||""
 if(!/^Bearer [A-Za-z0-9._~+-]{30,8192}$/.test(header))
  return c.json({ok:false,code:"unauthorized"},401)
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"||!scannerReady(c.env,c.req.url))
  return c.json({ok:false,code:"scanner_disabled"},503)
 const origin=scannerOrigin(c.env,c.req.url)
 if(!origin||c.req.header("Origin")!==origin)
  return c.json({ok:false,code:"forbidden"},403)
 if(!c.req.header("Content-Type")?.toLowerCase().startsWith("application/json"))
  return c.json({ok:false,code:"invalid_request"},415)
 const body=await boundedJson(c.req.raw,1024)
 if(!validScanRequest(body))return c.json({ok:false,code:"invalid_request"},422)
 const actor=await withRequestDeadline(3500,signal=>scopedActor(c,signal),c.req.raw.signal).catch(()=>null)
 if(!actor||c.req.raw.signal.aborted)return c.json({ok:false,code:"authorization_unavailable"},503)
 if("error" in actor)return c.json({ok:false,code:actor.status===503?"authorization_unavailable":
  actor.status===401?"unauthorized":"forbidden"},actor.status)
 const out=await scanWeeztix(actor.db as unknown as RpcDb,c.env,body,c.req.raw.signal)
 return c.json(out.body,out.status as 200|403|404|409|422|503)
})

// First source-identical admin action wave. The browser hint is only a
// streaming-safe selector: the signed action _id, authenticated session,
// original admin/approved RPCs and original SQL RLS are checked separately.
// No POST is available on deployed Main-QA (write flag is always false).
app.post("/api/migration/actions",async c=>{
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true")
  return c.json({error:"migration_writes_disabled"},503)
 const hint=c.req.header("x-uptilldawn-action-hint")||null
 const waveOne=nativeAdminActionAllowed(hint)
 const waveTwo=nativeWaveTwoAllowed(hint)
 const waveThree=nativeWaveThreeAllowed(hint)
 const waveFour=nativeInventoryActionAllowed(hint)
 const waveFive=nativeRosterActionAllowed(hint)
 const waveSix=nativeCatalogActionAllowed(hint)
 const waveSevenPeople=megaPeopleAllowed(hint)
 const waveSevenOperations=megaOperationsAllowed(hint)
 const waveEightCrew=megaCrewEventAllowed(hint)
 const waveEightMaker=megaMakerAllowed(hint)
 const waveNine=nativeWaveNineAllowed(hint)
 const finalCrew=finalCrewActionAllowed(hint)
 const finalOperations=finalOperationsActionAllowed(hint)
 const finalDetails=finalAdminDetailsAllowed(hint)
 const finalFinance=finalFinanceActionAllowed(hint)
 const finalAgreements=finalAgreementsAllowed(hint)
 if(!waveOne&&!waveTwo&&!waveThree&&!waveFour&&!waveFive&&!waveSix&&!waveSevenPeople&&!waveSevenOperations&&!waveEightCrew&&!waveEightMaker&&!waveNine&&!finalCrew&&!finalOperations&&!finalDetails&&!finalFinance&&!finalAgreements)
  // Every original action has a native handler. A miss is unknown or
  // forged: do NOT dispatch it to a privileged Next backend even in QA.
  return c.json({error:"unknown_action"},404)
 const actor=await sourceReadSession(c.req.raw,c.env)
 if(!actor.ok){
  // Original God Mode logout clears privileged cookies even after the
  // ordinary auth session expires. Keep the existing same-origin + _id checks.
  if(hint===godLogoutId&&actor.status===401)
   return originalGodLogout(c.req.raw,null)
  return Response.json({
   error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",
   code:actor.status===401?"authentication_required":"action_unavailable"
  },{status:actor.status,headers:{"Cache-Control":"private, no-store"}})
 }
 const db=actor.db as unknown as NativeAdminActionDb
 if(finalCrew)return attachSourceCookies(await finalCrewActionResponse(c.req.raw,db,hint as Parameters<typeof finalCrewActionResponse>[2],()=>resolveMainGeoapifyKey(c.env)),actor)
 if(finalOperations)return attachSourceCookies(await finalOperationsActionResponse(c.req.raw,db,hint as Parameters<typeof finalOperationsActionResponse>[2]),actor)
 if(finalDetails)return attachSourceCookies(await finalAdminDetailsResponse(c.req.raw,db,hint as Parameters<typeof finalAdminDetailsResponse>[2]),actor)
 if(finalFinance)return attachSourceCookies(await finalFinanceResponse(c.req.raw,db,hint as Parameters<typeof finalFinanceResponse>[2]),actor)
 if(finalAgreements)return attachSourceCookies(await finalAgreementsResponse(c.req.raw,db,hint as Parameters<typeof finalAgreementsResponse>[2],{
  DOCUMENSO_API_KEY:c.env.DOCUMENSO_API_KEY,DOCUMENSO_BASE_URL:c.env.DOCUMENSO_BASE_URL
 }),actor)
 if(waveNine)return attachSourceCookies(await nativeWaveNineResponse(c.req.raw,db,hint as Parameters<typeof nativeWaveNineResponse>[2]),actor)
 const result=waveOne
  ?await nativeAdminActionResponse(c.req.raw,db,hint)
  :waveTwo
   ?await nativeWaveTwoActionResponse(c.req.raw,db,hint as Parameters<typeof nativeWaveTwoActionResponse>[2])
   :waveThree
    ?await nativeWaveThreeActionResponse(c.req.raw,db,hint as Parameters<typeof nativeWaveThreeActionResponse>[2])
    :waveFour
     ?await nativeInventoryActionResponse(c.req.raw,db,hint as Parameters<typeof nativeInventoryActionResponse>[2])
     :waveFive
      ?await nativeRosterActionResponse(c.req.raw,db,hint as Parameters<typeof nativeRosterActionResponse>[2])
      :waveSix
       ?await nativeCatalogActionResponse(c.req.raw,db,hint as Parameters<typeof nativeCatalogActionResponse>[2])
       :waveSevenPeople
        ?await megaPeopleResponse(c.req.raw,db,hint as Parameters<typeof megaPeopleResponse>[2])
        :waveSevenOperations
         ?await megaOperationsResponse(c.req.raw,db,hint as Parameters<typeof megaOperationsResponse>[2])
         :waveEightCrew
          ?await megaCrewEventResponse(c.req.raw,db,hint as Parameters<typeof megaCrewEventResponse>[2])
          :await megaMakerResponse(c.req.raw,db,hint as Parameters<typeof megaMakerResponse>[2])
 return attachSourceCookies(result,actor)
})

// A separate operational surface. Defaults to closed independently of the
// existing bundle gates and calls no demo, legacy service or payment provider.
app.get("/api/crew/register/:command",c=>nativeStaffRegister(c.req.raw,c.env))
app.post("/api/crew/register/:command",c=>nativeStaffRegister(c.req.raw,c.env))

// Candidate is intentionally read-only. Vite flags alone are not security
// controls. Enforce the migration gate at the Worker boundary. Never proxy
// an unregistered method to the old HTTP application.
// /api/migration/view-data uses POST for a scoped READ and is the sole
// exception. Login/account actions above retain their own original-auth
// security contract; provider OAuth and ticket admission remain separately OFF.
app.all("/api/*",c=>{
 const path=c.req.path,method=c.req.method
 if(path==="/api/test-auth-session"||!originalApiAllowed(path,method))return c.json({error:"not_found"},404)
 const readMethod=method==="GET"||method==="HEAD"
 const safeReadPost=path==="/api/migration/view-data"&&method==="POST"
 // OAuth authorization/callback GETs can initiate account linkage and
 // set state cookies. Peppol XML readiness GET is a pure original Main read
 // and stays available, preserving its existing behavior.
 const businessGet=method==="GET"&&
  /^\/api\/administration\/integrations\/(?:oauth\/[^/]+|weeztix)\/(?:start|callback)$/.test(path)
 if(c.env.UPT_MIGRATION_ALLOW_WRITES!=="true"&&(!readMethod&&!safeReadPost||businessGet))
  return c.json({error:"migration_writes_disabled"},503)
 return c.json({error:"native_route_unavailable"},503)
})
// Original portal switching and private contract downloads are server routes,
// not SPA pages. Other artist URLs serve the static index through ASSETS.
app.all("/portals/*",c=>{
 const path=new URL(c.req.url).pathname
 if(originalApiAllowed(path,c.req.method))return c.json({error:"native_route_unavailable"},503)
 if(c.req.method==="GET"&&path.startsWith("/portals/administration/modules/artists/")&&c.env.ASSETS)return c.env.ASSETS.fetch(new Request(new URL("/index.html",c.req.url),{headers:{Accept:"text/html"}}))
 return c.json({error:"not_found"},404)
})

// Deny unknown API routes rather than returning the SPA shell with 200 OK.
app.notFound(c=>c.json({error:"not_found"},404))
app.onError((_error,c)=>c.json({error:"internal_error"},500))
export default app
