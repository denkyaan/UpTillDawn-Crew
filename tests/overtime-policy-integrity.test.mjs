import test from 'node:test'
import assert from 'node:assert/strict'
import {overtimePolicyIsValid,netWorkMinutes,dailyOvertimeMinutes,weeklyOvertimeMinutes,overtimePeriodSummary,payrollOvertimeIsEnabled} from '../lib/overtime-policy.ts'
const policy={excludeBreaks:true,dailyThresholdMinutes:480,weeklyThresholdMinutes:2400,combinationRule:'greater-of-daily-or-weekly',payrollAuthoritative:true,policyVersion:'v1',effectiveFrom:'2026-01-01'}
test('overtime policy rejects invalid thresholds and combination rules',()=>{
 for(const patch of [{dailyThresholdMinutes:-1},{weeklyThresholdMinutes:Infinity},{dailyThresholdMinutes:480.5},{combinationRule:'unknown'},{payPeriod:'unknown'},{excludeBreaks:'yes'}]){
  const invalid={...policy,...patch}
  assert.equal(overtimePolicyIsValid(invalid),false)
  assert.equal(payrollOvertimeIsEnabled(invalid),false)
  assert.throws(()=>overtimePeriodSummary({dailyNetMinutes:[480],weeklyNetMinutes:480},invalid),/Invalid overtime policy/)
 }
})
test('work and overtime durations must be nonnegative integer minutes',()=>{
 for(const summary of [{workedMinutes:-1,breakMinutes:0},{workedMinutes:100,breakMinutes:101},{workedMinutes:100.5,breakMinutes:0},{workedMinutes:100,breakMinutes:NaN}])assert.throws(()=>netWorkMinutes(summary,policy),/Invalid work period summary/)
 assert.throws(()=>weeklyOvertimeMinutes(-1,policy),/Invalid weekly work minutes/)
 assert.throws(()=>overtimePeriodSummary({dailyNetMinutes:[100,NaN],weeklyNetMinutes:100},policy),/Invalid overtime period summary/)
})
test('valid overtime summary preserves daily and weekly calculations',()=>{
 assert.equal(netWorkMinutes({workedMinutes:600,breakMinutes:60},policy),540)
 assert.equal(dailyOvertimeMinutes({workedMinutes:600,breakMinutes:60},policy),60)
 assert.equal(weeklyOvertimeMinutes(2500,policy),100)
 const result=overtimePeriodSummary({dailyNetMinutes:[540,480,480,480,480],weeklyNetMinutes:2460},policy)
 assert.deepEqual([result.dailyOvertimeMinutes,result.weeklyOvertimeMinutes,result.payableOvertimeMinutes],[60,60,60])
 assert.equal(payrollOvertimeIsEnabled(policy),true)
})

test('all overtime combination policies keep daily and weekly evidence while paying only the configured rule',()=>{
 const summary={dailyNetMinutes:[600,480,480,480,480],weeklyNetMinutes:2520}
 const selected={...policy,weeklyThresholdMinutes:2460}
 for(const [combinationRule,payable] of [
  ['daily-only',120],['weekly-only',60],['additive',180],['greater-of-daily-or-weekly',120],[undefined,120],
 ]){
  assert.deepEqual(overtimePeriodSummary(summary,{...selected,combinationRule}),{
   dailyOvertimeMinutes:120,weeklyOvertimeMinutes:60,payableOvertimeMinutes:payable,
   payrollAuthoritative:true,policyVersion:'v1',
  })
 }
})

test('an absent threshold disables only that calculation, and break inclusion follows the approved policy',()=>{
 const inputs={workedMinutes:600,breakMinutes:60}
 assert.equal(netWorkMinutes(inputs,{...policy,excludeBreaks:false}),600)
 assert.equal(dailyOvertimeMinutes(inputs,{...policy,excludeBreaks:false}),120)
 assert.equal(dailyOvertimeMinutes(inputs,{...policy,dailyThresholdMinutes:null}),0)
 assert.equal(weeklyOvertimeMinutes(2600,{...policy,weeklyThresholdMinutes:null}),0)
 const weeklyOnly={...policy,dailyThresholdMinutes:null,combinationRule:'weekly-only'}
 assert.equal(payrollOvertimeIsEnabled(weeklyOnly),true)
 assert.deepEqual(overtimePeriodSummary({dailyNetMinutes:[540],weeklyNetMinutes:2460},weeklyOnly),{
  dailyOvertimeMinutes:0,weeklyOvertimeMinutes:60,payableOvertimeMinutes:60,
  payrollAuthoritative:true,policyVersion:'v1',
 })
})

test('informational or unpublished overtime settings must not enable an authoritative payroll calculation',()=>{
 for(const patch of [
  {payrollAuthoritative:false},{policyVersion:'  '},{effectiveFrom:'  '},
  {dailyThresholdMinutes:null,weeklyThresholdMinutes:null},
 ]){
  assert.equal(payrollOvertimeIsEnabled({...policy,...patch}),false)
 }
 const audit=overtimePeriodSummary({dailyNetMinutes:[600],weeklyNetMinutes:600},{
  excludeBreaks:false,policyVersion:' ',dailyThresholdMinutes:480,
 })
 assert.equal(audit.payrollAuthoritative,false)
 assert.equal(audit.policyVersion,null)
 assert.equal(audit.payableOvertimeMinutes,120)
})
