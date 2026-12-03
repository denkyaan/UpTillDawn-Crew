// Alternate test entrypoint: service-bound requests see the same compiled
// static assets and native authentication backend, without public routing.
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
export default {
 fetch(request,env,ctx){
  const u=new URL(request.url)
  if(u.origin!==MAIN_ORIGIN||env.SUPABASE_URL!==MAIN_QA_DATABASE||env.MAIN_AUTH_RUNTIME||env.MAIN_AUTH||
   env.UPT_MIGRATION_NATIVE_AUTH_ENABLED!=='true'||env.UPT_MIGRATION_RUNTIME_TARGET!=='main-standalone'||
   env.UPT_MIGRATION_ALLOW_WRITES!=='false'||env.UPT_MIGRATION_SCANNING_ENABLED!=='false'||
   env.UPT_MIGRATION_OAUTH_ENABLED!=='false'||env.UPT_MIGRATION_EMAIL_CALLBACK_READY!=='false')
   return new Response(null,{status:403})
  if(u.pathname.startsWith('/api/'))return app.fetch(request,env,ctx)
  if(request.method!=='GET'||!env.ASSETS)return new Response(null,{status:404})
  return env.ASSETS.fetch(request)
 }
}
