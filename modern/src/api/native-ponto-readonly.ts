// Native Worker reuse of the original read-only provider contract.
// All calls are bounded, GET-only except the credential token probe.
import {pontoApiOrigin as host,requestPontoJson as request} from "../../../lib/administration/ponto-transport.ts"
import {normalizePontoTransactions,type PontoImportPage} from "../../../lib/administration/ponto-import.ts"

function basicAuthentication(id:string,secret:string){
 const bytes=new TextEncoder().encode(id+":"+secret)
 let value=""
 for(const byte of bytes)value+=String.fromCharCode(byte)
 return btoa(value)
}

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export async function pontoAccessToken(config:Record<string,string|undefined>,signal?:AbortSignal):Promise<string>{
 const id=config.PONTO_CLIENT_ID,secret=config.PONTO_CLIENT_SECRET
 if(!id||!secret||id.length>256||secret.length>1024)throw Error("ponto_not_configured")
 const url=new URL("/oauth2/token",host)
 const token=await request(url,{
  method:"POST",
  headers:{"Authorization":"Basic "+basicAuthentication(id,secret),
   "Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},
  body:"grant_type=client_credentials"
 },8192,signal)
 if(!token||typeof token!=="object"||Array.isArray(token)||!("access_token" in token)||
    typeof token.access_token!=="string"||token.access_token.length<11||token.access_token.length>4096||
    /[\u0000-\u0020\u007f]/.test(token.access_token)||!("scope" in token)||
    typeof token.scope!=="string"||!token.scope.split(" ").includes("ai"))throw Error("ponto_unauthorized")
 return token.access_token
}
async function readApi(path:string,token:string,limit:number,signal?:AbortSignal){
 return request(new URL(path,host),{
  method:"GET",headers:{"Authorization":"Bearer "+token,"Accept":"application/json"}
 },limit,signal)
}
/** IDs only, no IBAN, balance, customer name, or bank account metadata. */
export async function pontoAuthorizedAccounts(token:string,signal?:AbortSignal):Promise<string[]>{
 const body=await readApi("/accounts?page%5Blimit%5D=100",token,131072,signal)
 if(!body||typeof body!=="object"||Array.isArray(body)||!("data" in body)||!Array.isArray(body.data)||body.data.length>100)
  throw Error("ponto_invalid_accounts")
 const accounts:string[]=[]
 for(const raw of body.data){
  if(!raw||typeof raw!=="object"||raw.type!=="account"||typeof raw.id!=="string"||!uuid.test(raw.id)||accounts.includes(raw.id))
   throw Error("ponto_invalid_accounts")
  accounts.push(raw.id)
 }
 return accounts
}
/** One bounded provider page of BOOKED movements. Cursor supplied only as an
 * opaque validated UUID, never as an arbitrary provider URL. No sync job starts.
 */
export async function pontoBookedPage(token:string,accountId:string,after:string|null,signal?:AbortSignal):Promise<PontoImportPage>{
 if(!uuid.test(accountId)||(after!==null&&!uuid.test(after)))throw Error("ponto_invalid_request")
 const path="/accounts/"+accountId+"/transactions?page%5Blimit%5D=100"+
  (after?"&page%5Bafter%5D="+after:"")
 const data=await readApi(path,token,524288,signal)
 return normalizePontoTransactions(data,accountId,after)
}
