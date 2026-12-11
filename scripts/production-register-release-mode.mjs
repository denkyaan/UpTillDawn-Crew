import {readFileSync} from 'node:fs'

const variant="SELECT 'administration_register_catalog_is_signed_and_dormant', true,"
const dormantCondition=`position('own_register_checkout_not_available' IN pg_get_functiondef(
       to_regprocedure('public.upt_own_register_configure(uuid,uuid,text,text,boolean)'))) > 0`
const gate=new URL('./production-ordinary-register-gate.sql',import.meta.url)

/** In ordinary mode the same catalogue ACL check needs strictly stronger
 * evidence instead of the dormant-only sentinel. Default calls are byte-for-
 * byte unchanged, and an unknown or ambiguous mode fails before connecting. */
export function productionRegisterPreflightSql(source,mode='dormant'){
 if(mode==='dormant')return source
 if(mode!=='ordinary')throw Error('Unrecognized Production register release mode')
 const start=source.indexOf(variant)
 const end=source.indexOf('UNION ALL',start+variant.length)
 if(start<0||end<=start||source.split(variant).length!==2||source.split(dormantCondition).length!==2)
  throw Error('Unrecognized Production register catalogue contract')
 const branch=source.slice(start,end)
 if(!branch.includes(dormantCondition))throw Error('Mismatched Production register catalogue contract')
 const ordinary=readFileSync(gate,'utf8').trim().replace(/;$/,'')
 const strict=`(SELECT count(*)=17 AND count(DISTINCT name)=17 AND bool_and(passed IS TRUE)
      FROM (${ordinary}) ordinary_register_release_checks)`
 return source.slice(0,start)+branch.replace(dormantCondition,strict)+source.slice(end)
}
