type Reply={error?:unknown;data?:unknown}
const rejectedCodes=new Set(['P0001','22023','23502','23503','23505','23514','42501'])

export function artistAgreementWriteReceipt(
 reply:Reply|null, matches:(data:unknown)=>boolean, rejects?:(data:unknown)=>boolean,
):'confirmed'|'rejected'|'unconfirmed'{
 const error=reply?.error
 if(error===null){
  if(matches(reply?.data))return 'confirmed'
  if(rejects?.(reply?.data))return 'rejected'
 }
 if(error&&typeof error==='object'&&'code' in error&&
  typeof error.code==='string'&&rejectedCodes.has(error.code))return 'rejected'
 return 'unconfirmed'
}
