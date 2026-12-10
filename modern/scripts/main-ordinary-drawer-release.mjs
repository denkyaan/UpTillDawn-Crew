import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

export function mainDrawerReleaseRequested(env){
 const value=env.MAIN_ORDINARY_DRAWER_CLOSEOUT
 if(value===undefined||value===''||value==='0')return false
 if(value==='1')return true
 throw Error('MAIN_WRITABLE_RELEASE_DRAWER_FLAG')
}

export async function assertMainDrawerSchema(profile,fetcher=fetch){
 const enabled=profile.config.vars.UPT_MAIN_ORDINARY_DRAWER_CLOSEOUT
 if((enabled!=='false'&&enabled!=='true')||
    profile.buildEnv.VITE_ORDINARY_DRAWER_CLOSEOUT!==(enabled==='true'?'1':'0'))throw Error('MAIN_WRITABLE_RELEASE_DRAWER_PROFILE')
 if(enabled==='false')return
 const {name,vars}=profile.config
 if(name!=='uptilldawn-main'||vars.SUPABASE_URL!==MAIN_QA_DATABASE||
    typeof vars.SUPABASE_ANON_KEY!=='string'||!vars.SUPABASE_ANON_KEY.startsWith('sb_publishable_'))
  throw Error('MAIN_WRITABLE_RELEASE_DRAWER_SCOPE')
 try{
  const result=await fetcher(MAIN_QA_DATABASE+'/rest/v1/rpc/upt_ordinary_drawer_closeout_ready',{
   method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{apikey:vars.SUPABASE_ANON_KEY,Accept:'application/json'},
  })
  if(result.ok&&(await result.json())===true)return
 }catch{}
 throw Error('MAIN_WRITABLE_RELEASE_DRAWER_SCHEMA')
}
