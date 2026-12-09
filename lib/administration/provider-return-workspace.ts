type Provider = "weeztix"|"sumup"|"peppol"
export const providerWorkspaceParameter="workspace"
const office={weeztix:"/portals/administration/modules/ticketing",sumup:"/portals/administration/modules/banking",peppol:"/portals/administration/modules/invoices"}
const admin={weeztix:"/admin/management/ticketing",sumup:"/admin/management/banking",peppol:"/admin/management/invoices"}

export function providerReturnPath(provider:Provider,adminTool:boolean){
 return (adminTool?admin:office)[provider]
}
export function wantsAdminProviderWorkspace(query:URLSearchParams){
 const values=query.getAll(providerWorkspaceParameter)
 return values.length===1&&values[0]==="admin"
}
// The workspace is bound to the short-lived HttpOnly state cookie, not to
// callback input. Keep existing Office sessions (without suffix) compatible.
export function providerWorkspacePayload(parts:readonly string[],adminTool:boolean){
 return parts.join(":")+(adminTool?":admin":"")
}
export function readProviderWorkspacePayload(value:string,expected:number){
 const parts=value.split(":")
 if(parts.length===expected)return {parts,adminTool:false}
 if(parts.length===expected+1&&parts[expected]==="admin")return {parts:parts.slice(0,expected),adminTool:true}
 return {parts:[],adminTool:false}
}
