// Preloaded by the disposable local Next server only. This observer never
// changes requests, returned responses, auth behaviour or retry policy.
const app = 'http://127.0.0.1:3000'
const database = 'http://127.0.0.1:54321'
const paths = new Map([
 ['/rest/v1/rpc/upt_current_is_owner','owner'],
 ['/rest/v1/rpc/upt_current_profile','profile'],
])
export function authRpcLabel(input) {
 try {
  const url = new URL(input instanceof Request ? input.url : input)
  return url.origin === database ? paths.get(url.pathname) : undefined
 } catch { return undefined }
}

const safeCodes = new Set([
 '08000','08003','08006','23503','25P02','28000','28P01','40001','40P01',
 '42501','42883','57014','53300','57P01','57P02','57P03',
 'ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT',
 'UND_ERR_HEADERS_TIMEOUT','UND_ERR_SOCKET',
])
export function authRpcErrorCode(raw) {
 return typeof raw === 'string' && (safeCodes.has(raw)||/^PGRST[0-9]{3}$/.test(raw))
  ? raw : 'unclassified'
}
function observe(label,status,code) {
 console.warn('LOCAL_AUTH_RPC_OBSERVED '+label+' '+status+' '+authRpcErrorCode(code))
}
async function classify(label,response) {
 let data
 try{data=await response.clone().json()}catch{}
 observe(label,response.status,data?.code)
}
if (process.env.BOT_SUPABASE_URL === database && process.env.NEXT_PUBLIC_SUPABASE_URL === database &&
    process.env.NEXT_PUBLIC_APP_URL === app && process.env.UPT_LOCAL_AUTH_RPC_OBSERVER === '1') {
 const request = globalThis.fetch
 globalThis.fetch = async function (input,init) {
  const label = authRpcLabel(input)
  if(!label)return request(input,init)
  try {
   const response = await request(input,init)
   if(!response.ok) void classify(label,response).catch(()=>{})
   return response
  } catch(error) {
   observe(label,0,error?.cause?.code)
   throw error
  }
 }
}
