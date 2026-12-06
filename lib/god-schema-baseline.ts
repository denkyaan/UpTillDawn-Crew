/** A limited catalog probe, not the Production release preflight. */
export const GOD_SCHEMA_BASELINE=[
 "tasks:promotion_only","portal_role_assignments:approved",
 "admin_counterparties:id","admin_financial_documents:id",
 "admin_financial_lines:id","admin_payment_reminders:id",
 "admin_financial_payments:id","admin_operational_obligations:id",
 "admin_inventory_receipts:id","admin_ticket_sales:id",
 "admin_provider_event_mappings:id",
 "admin_provider_transactions:transaction_id",
 "admin_bank_statement_transactions:payment_reference",
 "admin_financial_line_imports:source_sha256",
 "admin_provider_bank_settlements:approved_by",
 "admin_provider_bank_settlement_items:provider_transaction_id",
 "upt_organization_leadership:managed_portal_grant",
 "upt_personnel_role_slots:role_two"
] as const

const values=GOD_SCHEMA_BASELINE.map(entry=>{
 const [table,column]=entry.split(':')
 return "('"+table+"','"+column+"')"
}).join(',')

export const godSchemaBaselineQuery="with req(tab,col) as (values "+values+
 ") select tab,col,exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=req.tab and c.column_name=req.col) as present from req order by tab"

export function parseGodSchemaBaseline(input:unknown) {
 if(!Array.isArray(input)||input.length!==GOD_SCHEMA_BASELINE.length)return null
 const expected=new Set<string>(GOD_SCHEMA_BASELINE)
 const missing:string[]=[]
 for(const row of input){
  if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.tab!=='string'||
   typeof row.col!=='string'||typeof row.present!=='boolean')return null
  const key=row.tab+':'+row.col
  if(!expected.delete(key))return null
  if(!row.present)missing.push(key)
 }
 if(expected.size)return null
 return {ready:missing.length===0,missing:missing.sort(),checked:GOD_SCHEMA_BASELINE.length}
}
