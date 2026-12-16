/** A recent subset, not a count of the entire incident history. */
export const GOD_OVERVIEW_REPORT_LIMIT=100
const closedStatuses=new Set(['resolved','auto_resolved','dismissed'])
const closedStatusSql=[...closedStatuses].map(status=>"'"+status+"'").join(',')
export const godOverviewProductionReportQuery="select count(*)::integer as checked,count(*) filter (where status not in ("+closedStatusSql+"))::integer as open,count(*) filter (where status not in ("+closedStatusSql+") and (status='needs_maker' or maker_action_required is true))::integer as needs_maker,count(*) filter (where status='failed')::integer as failed from (select status,maker_action_required from public.user_error_reports order by created_at desc limit "+GOD_OVERVIEW_REPORT_LIMIT+") recent"
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=GOD_OVERVIEW_REPORT_LIMIT
const statuses=new Set(['reported','processing','auto_resolved','needs_maker','maker_working','resolved','failed','dismissed'])
export function parseGodOverviewReportCounts(raw:unknown){
 if(!record(raw))return null
 const {checked,open,needsMaker,failed}=raw
 if(!count(checked)||!count(open)||!count(needsMaker)||!count(failed)||open>checked||needsMaker>open||failed>open)return null
 return {checked,open,needsMaker,failed}
}
export function parseGodOverviewProductionReportRows(raw:unknown){
 if(!Array.isArray(raw)||raw.length!==1||!record(raw[0]))return null
 const {checked,open,needs_maker,failed}=raw[0]
 return parseGodOverviewReportCounts({checked,open,needsMaker:needs_maker,failed})
}
export function summarizeGodOverviewReports(raw:unknown){
 if(!Array.isArray(raw)||raw.length>GOD_OVERVIEW_REPORT_LIMIT)return null
 const result={checked:raw.length,open:0,needsMaker:0,failed:0}
 for(const row of raw){
  if(!record(row)||typeof row.status!=='string'||!statuses.has(row.status)||typeof row.maker_action_required!=='boolean')return null
  if(closedStatuses.has(row.status))continue
  result.open++
  if(row.status==='needs_maker'||row.maker_action_required)result.needsMaker++
  if(row.status==='failed')result.failed++
 }
 return result
}
