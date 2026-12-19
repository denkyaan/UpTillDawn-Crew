// These are fixed app routes, not caller-provided redirect URLs.
export const counterpartyWorkspaceField='admin_counterparty_workspace'
export const companionCounterpartyPath='/admin/management/counterparties'
export const officeCounterpartyPath='/portals/administration/counterparties'

export function counterpartyWorkspacePath(adminTool:boolean){
 return adminTool?companionCounterpartyPath:officeCounterpartyPath
}
export function wantsAdminCounterparties(form:FormData){
 return form.get(counterpartyWorkspaceField)==='admin'
}

export const counterpartySaveModeField='counterparty_save_mode'
export function wantsInlineCounterpartySave(form:FormData){
 return form.get(counterpartySaveModeField)==='inline'
}
