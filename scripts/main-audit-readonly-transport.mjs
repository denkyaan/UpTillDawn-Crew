// Canonical Main browser QA never grants transport to writes or providers.
// These no-argument PostgreSQL functions are STABLE reads. Supabase-js uses
// POST for rpc() even when its database function cannot mutate state.
const main='https://uptilldawn-main.uptilldawn.workers.dev'
const database='https://npbjrtiolqperdgljnhi.supabase.co'
const appPosts=new Set(['/api/auth/portal-login','/api/auth/admin-login','/api/migration/view-data'])
const readonlyNoArgs=new Set([
 '/rest/v1/rpc/upt_current_session_context',
 '/rest/v1/rpc/upt_my_portal_assignments',
 '/rest/v1/rpc/upt_can_manage_administration',
 '/rest/v1/rpc/upt_chat_unread_total',
 '/rest/v1/rpc/upt_crew_directory',
 '/rest/v1/rpc/upt_private_chat_peers',
 '/rest/v1/rpc/upt_chat_channel_summaries',
 '/rest/v1/rpc/upt_promotion_directory',
 '/rest/v1/rpc/upt_administration_finance_summary',
])
export async function mainAuditRequestAllowed(request){
 const {origin,pathname,search}=new URL(request.url())
 const method=request.method()
 const read=method==='GET'||method==='HEAD'||method==='OPTIONS'
 if(origin===main)return read||method==='POST'&&appPosts.has(pathname)
 if(origin!==database)return false
 if(read)return true
 if(method!=='POST'||search||!readonlyNoArgs.has(pathname))return false
 if(!/^Bearer [A-Za-z0-9._~+\/-]{30,8192}$/.test((await request.headerValue('authorization'))??''))return false
 return (request.postData()??'').trim()==='{}'
}
