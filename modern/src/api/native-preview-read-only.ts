import {MAIN_ORIGIN,runtimeForRequest,type RuntimeEnvironment} from './runtime-scope.ts'

export const INACTIVE_PREVIEW_FLAG='UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY'
export type InactivePreviewEnvironment=RuntimeEnvironment&{
 UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY?:string
 UPT_MIGRATION_ALLOW_WRITES?:string
 UPT_MIGRATION_OAUTH_ENABLED?:string
 UPT_MIGRATION_SCANNING_ENABLED?:string
 UPT_MIGRATION_EMAIL_CALLBACK_READY?:string
}

// The default application is not the preview. An explicit preview profile
// can reach only these two exact server reads after the existing runtime
// scope check. Do not rely on the e-mail callback-origin flag to stop
// registration, recovery or GET provider callbacks.
export function inactivePreviewDenial(request:Request,env:InactivePreviewEnvironment):Response|null{
 if(env.UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY===undefined)return null
 const scope=runtimeForRequest(request.url,env)
 const path=new URL(request.url).pathname
 if(env.UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY==='true'&&
    env.UPT_MIGRATION_RUNTIME_TARGET==='main-standalone'&&scope?.standalone===true&&scope.requestOrigin===MAIN_ORIGIN&&
    env.UPT_MIGRATION_ALLOW_WRITES==='false'&&env.UPT_MIGRATION_OAUTH_ENABLED==='false'&&
    env.UPT_MIGRATION_SCANNING_ENABLED==='false'&&env.UPT_MIGRATION_EMAIL_CALLBACK_READY==='false'&&
    request.method==='GET'&&(path==='/api/v1/health'||path==='/api/v1/session'))return null
 return Response.json({error:'inactive_main_preview_read_only'},{status:403,headers:{'Cache-Control':'private, no-store'}})
}
