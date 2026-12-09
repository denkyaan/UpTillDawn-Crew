// Closed route set for finance. A form marker chooses navigation only;
// each caller must separately enforce permanent and effective Admin access.
export const financeWorkspaceField="admin_finance_workspace"
export const adminFinancePath="/admin/management/finance"
export const adminInvoicePath="/admin/management/invoices"
export const adminBillingPath="/admin/management/finance/billing"
export const officeFinancePath="/portals/administration/finance"
export const officeInvoicePath="/portals/administration/modules/invoices"
export const officeBillingPath="/portals/administration/modules/settings"
export const wantsAdminFinance=(form:FormData)=>form.get(financeWorkspaceField)==="admin"
export const financeWorkspacePath=(adminTool:boolean)=>adminTool?adminFinancePath:officeFinancePath
export const invoiceWorkspacePath=(adminTool:boolean)=>adminTool?adminInvoicePath:officeInvoicePath
export const billingWorkspacePath=(adminTool:boolean)=>adminTool?adminBillingPath:officeBillingPath
export function canUseAdminFinance(user:{role:string;account_blocked?:boolean|null;isOwner?:boolean;realIsAdmin?:boolean;approved?:boolean}){
 return user.role==="admin"&&!user.account_blocked&&Boolean(user.isOwner||user.realIsAdmin&&user.approved)
}
