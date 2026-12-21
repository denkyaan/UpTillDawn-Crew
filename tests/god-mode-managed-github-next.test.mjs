import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {resolve} from 'node:path'
import {build} from 'esbuild'

test('Next Maker source and SQL metadata use local read-only access without extending writes',async()=>{
 const {outputFiles}=await build({
  stdin:{contents:"export {GET,POST} from './app/api/god/source/route';export {GET as SQL,POST as SQLPOST} from './app/api/god/sql/route';export {GET as ERRORGET,POST as ERRORPOST} from './app/api/god/error-reports/route';export {POST as TEXT} from './app/api/god/text-execution/route';export {GET as OVERVIEW} from './app/api/god/overview/route';export {GET as RULES,POST as SAVERULES} from './app/api/god/rules/route';export {POST as CONNECT,DELETE as DISCONNECT} from './app/api/god/connection/route'",sourcefile:'maker-next-test.ts',resolveDir:process.cwd()},
  bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'mock-signed-edges',setup(builder){
   const mocks=new Map([
    ['next/headers','export const cookies=async()=>({get:()=>globalThis.__makerCookie ? {value:globalThis.__makerCookie} : undefined})'],
    ['@/lib/supabase/crew-server','export const createClient=async()=>({rpc:(name,body)=>{if(globalThis.__makerQuery){const query=globalThis.__makerQuery(name,body);if(query)return query}const result=globalThis.__makerRpc(name,body);return Object.assign(result,{retry:()=>result,abortSignal:()=>result})}})'],
    ['@opennextjs/cloudflare','export const getCloudflareContext=()=>({env:globalThis.__makerBindings})'],
   ])
   builder.onResolve({filter:/^(next\/headers|@\/lib\/supabase\/crew-server|@opennextjs\/cloudflare)$/},args=>({path:args.path,namespace:'maker-test-runtime'}))
   builder.onLoad({filter:/.*/,namespace:'maker-test-runtime'},args=>({contents:mocks.get(args.path)}))
   builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
  }}],
 })
 const {GET,POST,SQL,SQLPOST,ERRORGET,ERRORPOST,TEXT,OVERVIEW,RULES,SAVERULES,CONNECT,DISCONNECT}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
 const original=globalThis.fetch
 const previousUrl=process.env.NEXT_PUBLIC_SUPABASE_URL
 const sha='a'.repeat(40)
 const request=(suffix='',options)=>new Request('https://crew.uptilldawn.workers.dev/api/god/source'+suffix,options)
 const names=[]
 let requests=[],workflowRows=[]
 globalThis.__makerBindings={MAKER_GITHUB_ENVIRONMENT:'production',MAKER_GITHUB_APP_ID:'12',MAKER_GITHUB_INSTALLATION_ID:'982',
  MAKER_GITHUB_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'})}
 globalThis.__makerRpc=async(name,body)=>{
  names.push(name)
  assert.equal(body.p_token,'good-cookie')
  if(name==='upt_god_sql_diagnostics'){
   assert.equal(body.p_check,'connection')
   return {data:{ok:true,mode:'managed-diagnostics',readOnly:true,neverReturn:'secret'},error:null}
  }
  return {data:name==='upt_god_session_valid'?true:null,error:null}
 }
 globalThis.fetch=async (url,options)=>{
  requests.push([url,options.method])
  if(url.endsWith('/982/access_tokens'))return Response.json({
   token:'synthetic-managed-next-token',expires_at:new Date(Date.now()+3600000).toISOString(),
   permissions:{contents:'read',pull_requests:'read',actions:'read'},repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'}]
  })
  assert.equal(options.headers.Authorization,'Bearer synthetic-managed-next-token')
  assert.equal(options.method,'GET')
  if(url.includes('/actions/runs?'))return Response.json({total_count:workflowRows.length,workflow_runs:workflowRows})
  if(url.includes('/git/ref/'))return Response.json({object:{sha}})
  return Response.json({tree:[]})
 }
 try{
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://eakoavcieossazqzplke.supabase.co'
  assert.equal((await GET(request())).status,401)
  globalThis.__makerCookie='good-cookie'
  assert.equal((await GET(request('',{headers:{Origin:'https://outside.invalid'}}))).status,403)
  assert.equal((await GET(request('?action=file&path=bad&ref=bad'))).status,400)

  // Closing this view must stop the optional DB request as well as the UI.
  const optionalView=new AbortController()
  let optionalCalls=0,optionalSignal,retry, started
  const optionalStarted=new Promise(resolve=>{started=resolve})
  globalThis.__makerQuery=(name)=>{
   if(name!=='upt_god_repository_secret')return
   optionalCalls++
   const query={
    retry(value){retry=value;return query},
    abortSignal(signal){optionalSignal=signal;started();return new Promise(()=>{})},
    then(){started()},
   }
   return query
  }
  try{
   const providerStart=requests.length
   const pending=GET(request('?action=connection-status',{signal:optionalView.signal}))
   await optionalStarted
   optionalView.abort()
   assert.equal(retry,false)
   assert.equal(optionalSignal?.aborted,true)
   const result=await pending
   assert.equal(result.status,200)
   assert.equal(result.headers.get('cache-control'),'no-store')
   assert.deepEqual(await result.json(),{credentialStored:null,managedReadStatus:'configured'})
   assert.equal(optionalCalls,1)
   assert.equal(requests.length,providerStart)
  }finally{delete globalThis.__makerQuery}

  const originalRoleRpc=globalThis.__makerRpc
  const roleRow={role:'admin',feature_key:'chat',label:'Fixture chat',group_key:'work',visible:true,enabled:true,condition_key:'always',sort_order:10,settings:{}}
  try{
   for(const [data,error,expected] of [
    [[roleRow],null,200],[[],null,200],[null,null,503],[[{...roleRow,role:'staff'}],null,503],[null,{code:'timeout'},503]
   ]){
    globalThis.__makerRpc=async(name,args)=>{
     if(name!=='upt_god_role_rules')return originalRoleRpc(name,args)
     assert.deepEqual(args,{p_token:'good-cookie',p_role:'admin'})
     return {data,error}
    }
    const response=await RULES(new Request('https://fixture.test/api/god/rules?role=admin'))
    assert.equal(response.status,expected)
    assert.deepEqual(await response.json(),expected===200?{rules:data}:{error:'Rolregels konden niet worden geladen.'})
   }
   let saves=0
   for(const status of [200,503]){
    globalThis.__makerRpc=async(name,args)=>{
     if(name==='upt_god_save_role_rules'){
      saves++
      assert.deepEqual(args,{p_token:'good-cookie',p_role:'admin',p_rules:[roleRow]})
      return {data:null,error:null}
     }
     if(name==='upt_god_role_rules')return {data:status===200?[roleRow]:[],error:null}
     return originalRoleRpc(name,args)
    }
    const result=await SAVERULES(new Request('https://fixture.test/api/god/rules',{
     method:'POST',body:JSON.stringify({role:'admin',rules:[roleRow]})
    }))
    assert.equal(result.status,status)
    if(status===200)assert.deepEqual(await result.json(),{ok:true,rules:[roleRow]})
    else assert.equal(Object.hasOwn(await result.json(),'ok'),false)
   }
   assert.equal(saves,2)
  }finally{globalThis.__makerRpc=originalRoleRpc}
  const baseRpc=globalThis.__makerRpc, baseFetch=globalThis.fetch
  const credential='fixture-only-github-key-not-real'
  try{
   globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/denkyaan/UpTillDawn-Crew')
    assert.equal(options.method,'GET')
    assert.equal(options.headers.Authorization,'Bearer '+credential)
    return Response.json({full_name:'denkyaan/UpTillDawn-Crew',permissions:{push:true}})
   }
   for(const [handler,method,mutation] of [[CONNECT,'POST','connect'],[DISCONNECT,'DELETE','disconnect']]){
    for(const [receipt,expected] of [[{data:null,error:null},200],[{},503],[{error:null},503],
     [{data:false,error:null},503],[{data:null,error:{message:credential}},503],[new Error(credential),503]]){
     let writes=0
     globalThis.__makerRpc=async(name,args)=>{
      if(name!=='upt_god_repository_'+mutation)return baseRpc(name,args)
      writes++
      assert.deepEqual(args,method==='POST'?{p_token:'good-cookie',p_secret:credential}:{p_token:'good-cookie'})
      if(receipt instanceof Error)throw receipt
      return receipt
     }
     const response=await handler(new Request('https://fixture.test/api/god/connection',{
      method,...(method==='POST'?{body:JSON.stringify({credential})}:{}),
     }))
     assert.equal(writes,1)
     assert.equal(response.status,expected)
     const payload=await response.json()
     if(expected===200)assert.deepEqual(payload,{ok:true})
     else{
      assert.equal(payload.ok,undefined)
      assert.equal(payload.code,'github_connection_unconfirmed')
      assert.ok(!JSON.stringify(payload).includes(credential))
     }
    }
   }
  }finally{globalThis.__makerRpc=baseRpc;globalThis.fetch=baseFetch}
  const sqlRpc=globalThis.__makerRpc, sqlFetch=globalThis.fetch
  const sqlToken='fixture-sql-token-not-real'
  const manage=body=>SQLPOST(new Request('https://fixture.test/api/god/sql',{
   method:'POST',body:JSON.stringify(body),
  }))
  let probe=[{database:'fixture_db'}],probeStatus=201
  try{
   globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query')
    assert.equal(options.headers.Authorization,'Bearer '+sqlToken)
    assert.deepEqual(JSON.parse(options.body),{query:'select current_database() as database',read_only:true})
    return Response.json(probe,{status:probeStatus})
   }
   const stored=globalThis.__makerRpc
   let writes=0,receipt={data:null,error:null}
   globalThis.__makerRpc=async(name,args)=>{
    if(!['upt_god_database_connect','upt_god_database_disconnect'].includes(name))return stored(name,args)
    writes++
    assert.deepEqual(args,name.endsWith('_disconnect')?{p_token:'good-cookie'}:{p_token:'good-cookie',p_secret:sqlToken})
    if(receipt instanceof Error)throw receipt
    return receipt
   }
   const credentials={action:'connect',credential:sqlToken}
   probe={error:sqlToken};probeStatus=500
   const rejected=await manage(credentials)
   assert.equal(rejected.status,503)
   assert.ok(!(await rejected.text()).includes(sqlToken))
   probeStatus=201
   for(const invalid of [{},null,[],[{database:[]}]]){
    probe=invalid
    assert.equal((await manage(credentials)).status,503)
   }
   assert.equal(writes,0)
   probe=[{database:'fixture_db'}]
   for(const payload of [credentials,{action:'disconnect'}]){
    let localWrites=writes
    for(const result of [{data:null,error:null},{},{error:null},{data:1,error:null},new Error(sqlToken)]){
     receipt=result
     const response=await manage(payload)
     const body=await response.json()
     assert.equal(writes,++localWrites)
     if(result.data===null){
      assert.equal(response.status,200)
      assert.deepEqual(body,{ok:true,environment:'production'})
     }else{
      assert.equal(response.status,503)
      assert.equal(body.code,'sql_credential_unconfirmed')
      assert.ok(!JSON.stringify(body).includes(sqlToken))
     }
    }
   }
  }finally{globalThis.__makerRpc=sqlRpc;globalThis.fetch=sqlFetch}
  const status=await GET(request('?action=connection-status'))
  assert.deepEqual(await status.json(),{credentialStored:false,managedReadStatus:'configured'})
  const lookup=globalThis.__makerRpc
  try{
   globalThis.__makerRpc=async (name,args)=>name==='upt_god_repository_secret'?
    {data:null,error:{message:'private db detail'}}:lookup(name,args)
   const personalOutage=await GET(request('?action=connection-status'))
   assert.equal(personalOutage.status,200)
   assert.deepEqual(await personalOutage.json(),{credentialStored:null,managedReadStatus:'configured'})
  }finally{globalThis.__makerRpc=lookup}

  const bindings=globalThis.__makerBindings
  globalThis.__makerBindings={MAKER_GITHUB_APP_ID:'12',MAKER_GITHUB_ENVIRONMENT:'production'}
  assert.deepEqual(await (await GET(request('?action=connection-status'))).json(),{credentialStored:false,managedReadStatus:'invalid'})
  globalThis.__makerBindings={}
  assert.deepEqual(await (await GET(request('?action=connection-status'))).json(),{credentialStored:false,managedReadStatus:'not-configured'})
  globalThis.__makerBindings=bindings

  assert.equal(requests.length,0)
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://npbjrtiolqperdgljnhi.supabase.co'
  assert.equal((await GET(request())).status,503)
  assert.deepEqual(await (await GET(request('?action=connection-status'))).json(),{credentialStored:false,managedReadStatus:'invalid'})

  assert.equal(requests.length,0)
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://eakoavcieossazqzplke.supabase.co'
  const response=await GET(request())
  assert.equal(response.status,200)
  const read=await response.json()
  assert.equal(read.managedReadConnected,true)
  assert.equal(read.connected,false)
  assert.ok(!JSON.stringify(read).includes('synthetic-managed-next-token'))
  assert.deepEqual(requests.map(x=>x[1]),['POST','GET','GET'])
  requests=[]
  const workflow={id:73,name:'CI main',path:'.github/workflows/fast-change-validation.yml',head_sha:sha,
   status:'completed',conclusion:'success',html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/73',run_attempt:1}
  workflowRows=[workflow]
  const goodRun=await GET(request('?action=checks&sha='+sha))
  assert.equal(goodRun.status,200)
  assert.deepEqual(await goodRun.json(),{runs:[workflow]})
  workflowRows=[{...workflow,name:null}]
  const malformed=await GET(request('?action=checks&sha='+sha))
  assert.equal(malformed.status,503)
  workflowRows=[]
  requests=[]

  const previousRead=globalThis.__makerRpc,previousFetch=globalThis.fetch
  let personalMode='expired'
  globalThis.__makerRpc=async (name,args)=>{
   if(name!=='upt_god_repository_secret')return previousRead(name,args)
   if(personalMode==='unavailable')return {data:null,error:{code:'timeout'}}
   if(personalMode==='absent')return {data:null,error:null}
   if(personalMode==='malformed')return {data:{stored:true},error:null}
   if(personalMode==='blank')return {data:'   ',error:null}
   return {data:'personal-'+personalMode+'-fixture-key',error:null}
  }
  globalThis.fetch=async (url,options)=>{
   if(url==='https://api.github.com/repos/denkyaan/UpTillDawn-Crew'){
    assert.equal(options.method,'GET')
    if(personalMode==='expired')return Response.json({message:'Bad credentials'},{status:401})
    assert.equal(options.headers.Authorization,'Bearer personal-verified-fixture-key')
    return Response.json({full_name:'denkyaan/UpTillDawn-Crew',permissions:{push:true}})
   }
   return previousFetch(url,options)
  }
  for(const [mode,write] of [['expired','denied'],['verified','verified'],['unavailable','unavailable'],['absent','none'],['malformed','unavailable'],['blank','unavailable']]){
   personalMode=mode
   const response=await GET(request())
   assert.equal(response.status,200)
   const tree=await response.json()
   assert.equal(tree.head,sha)
   assert.equal(tree.managedReadConnected,true)
   assert.equal(tree.personalWriteStatus,write)
   assert.equal(tree.connected,write==='verified')
   assert.equal(tree.credentialStored,write==='unavailable'?null:write!=='none')
   if(['absent','malformed','blank'].includes(mode)){
    const status=await (await GET(request('?action=connection-status'))).json()
    assert.equal(status.credentialStored,mode==='absent'?false:null)
   }
   assert.doesNotMatch(JSON.stringify(tree),/personal-.*-fixture-key|synthetic-managed-next-token/)
  }
  assert.equal(requests.length,12)
  requests=[]
  globalThis.__makerRpc=previousRead
  globalThis.fetch=previousFetch
  const overviewRpc=globalThis.__makerRpc
  let personalRead=0
  globalThis.__makerRpc=async (name,args)=>{
   if(name==='upt_god_repository_secret'){personalRead++;return {data:'expired-personal-overview-key',error:null}}
   if(name==='upt_god_error_reports')return {data:[],error:null}
   return overviewRpc(name,args)
  }
  const overview=()=>OVERVIEW(new Request('https://crew.uptilldawn.workers.dev/api/god/overview?environment=main'))
  const state=await (await overview()).json()
  assert.equal(state.managedReadConnected,true)
  assert.equal(state.githubConnected,false)
  assert.equal(state.mainHead,sha)
  assert.equal(personalRead,0,'overview never reads a personal key when the installation is configured')
  assert.deepEqual(requests.map(x=>x[1]),['GET','GET','GET'])
  const verifiedOverviewRpc=globalThis.__makerRpc,verifiedOverviewFetch=globalThis.fetch
  globalThis.__makerRpc=(name,args)=>['upt_god_database_secret','upt_god_error_reports'].includes(name)
   ?new Promise(()=>{}):verifiedOverviewRpc(name,args)
  globalThis.fetch=async (url,options)=>{
   if(String(url).includes('/actions/workflows/')){
    assert.equal(options.method,'GET')
    assert.equal(options.headers.Authorization,'Bearer synthetic-managed-next-token')
    return Response.json({total_count:0,workflow_runs:[]})
   }
   return verifiedOverviewFetch(url,options)
  }
  let deadline
  try{
   const partial=await Promise.race([overview().then(response=>response.json()),
    new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('optional reads blocked the Maker overview')),7000)})])
   assert.equal(partial.mainHead,sha)
   assert.equal(partial.managedReadConnected,true)
   assert.equal(partial.checks.ci,true)
   assert.equal(partial.databaseConnected,false)
   assert.equal(partial.checks.reports,false)
   assert.equal(partial.reports,null)
  }finally{clearTimeout(deadline);globalThis.__makerRpc=verifiedOverviewRpc;globalThis.fetch=verifiedOverviewFetch}
  requests=[]
  const overviewFetch=globalThis.fetch
  globalThis.fetch=async (url,options)=>{
   assert.equal(options.headers.Authorization,'Bearer synthetic-managed-next-token')
   assert.equal(options.method,'GET')
   requests.push([url,options.method])
   if(url.includes('/contents/'))return Response.json({content:Buffer.from('confirmed file').toString('base64'),encoding:'base64',path:'app/layout.tsx',sha,size:14})
   if(url.includes('/actions/runs?'))return Response.json({total_count:0,workflow_runs:[]})
   if(url.includes('/commits?')||url.includes('/pulls?'))return Response.json([])
   throw Error('unexpected provider read')
  }
  for(const [suffix,expected] of [
   ['?action=file&path=app/layout.tsx&ref='+sha,{path:'app/layout.tsx',sha,content:'confirmed file'}],
   ['?action=history',{commits:[],pulls:[]}],
   ['?action=checks&sha='+sha,{runs:[]}],
  ]){
   const result=await GET(request(suffix))
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),expected)
  }
  assert.equal(personalRead,0)
  assert.equal(requests.length,4)
  const repoUrl='https://github.com/denkyaan/UpTillDawn-Crew'
  const date='2026-12-13T16:00:00Z'
  const commit={sha,html_url:repoUrl+'/commit/'+sha,commit:{message:'Fixture',author:{date}}}
  const pull={number:2,html_url:repoUrl+'/pull/2',title:'Review',head:{sha,ref:'god-mode/review'}}
  for(const malformed of [false,true]){
   globalThis.fetch=async (url,options)=>{
    assert.equal(options.method,'GET')
    return Response.json(url.includes('/commits?')
     ?[commit]
     :malformed?{message:'unavailable'}:[{...pull,head:{...pull.head,repo:{full_name:'denkyaan/UpTillDawn-Crew'}}}])
   }
   const history=await GET(request('?action=history'))
   assert.equal(history.status,malformed?503:200)
   if(malformed)assert.equal(Object.hasOwn(await history.json(),'pulls'),false)
   else assert.deepEqual(await history.json(),{commits:[commit],pulls:[pull]})
  }
  globalThis.fetch=overviewFetch
  requests=[]
  globalThis.__makerBindings={...bindings,MAKER_GITHUB_ENVIRONMENT:'main'}
  const unavailable=await (await overview()).json()
  assert.equal(unavailable.managedReadConnected,false)
  assert.equal(unavailable.githubConnected,false)
  assert.equal(unavailable.checks.code,false)
  assert.equal(unavailable.checks.reports,true)
  assert.equal(personalRead,0)
  assert.deepEqual(requests,[])
  globalThis.__makerBindings=bindings
  globalThis.__makerRpc=overviewRpc
  const write=await POST(request('',{method:'POST',body:'{"action":"save"}'}))
  assert.equal(write.status,428)
  assert.deepEqual(requests,[])
  const draftFile='app/layout.tsx',baseSource='export const title = "Fixture"'
  const modelReads=[],sourceReads=[]
  const draftPrior=globalThis.__makerRpc
  globalThis.__makerRpc=async(name,args)=>{
   if(name==='upt_god_repository_secret')assert.fail('an installed read-only App must not fetch the stale personal key for a draft')
   return draftPrior(name,args)
  }
  globalThis.__makerBindings={...bindings,AI:{async run(_model,input){
   modelReads.push(input)
   return modelReads.length===1?{response:{answer:'Fictieve bron gekozen',paths:[draftFile]}}:
    {response:{title:'Fictief concept',answer:'Niet gepubliceerd',changes:[{path:draftFile,content:'export const title = "New"'}]}}
  }}}
  globalThis.fetch=async (url,options)=>{
   assert.equal(options.method,'GET','source proposal must not write to GitHub')
   assert.equal(options.headers.Authorization,'Bearer synthetic-managed-next-token')
   sourceReads.push(url)
   if(url.includes('/git/ref/'))return Response.json({object:{sha}})
   if(url.includes('/git/trees/'))return Response.json({tree:[{type:'blob',path:draftFile}]})
   return Response.json({content:Buffer.from(baseSource).toString('base64'),encoding:'base64',path:draftFile,size:Buffer.byteLength(baseSource),sha})
  }
  const draft=await TEXT(new Request('https://crew.uptilldawn.workers.dev/api/god/text-execution',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Pas de titel in layout aan.'})
  }))
  assert.equal(draft.status,200)
  const proposed=await draft.json()
  assert.equal(proposed.base,sha)
  assert.deepEqual(proposed.selectedFiles,[draftFile])
  assert.equal(modelReads.length,2)
  assert.equal((await (await GET(request('?action=file&purpose=proposal&path=app/layout.tsx&ref='+sha))).json()).content,baseSource)
  assert.equal((await (await GET(request('?purpose=proposal&ref='+sha))).json()).head,sha)
  assert.equal(sourceReads.length,5)
  assert.equal(sourceReads.filter(url=>url.includes('/git/ref/')).length,1,'review does not overwrite the draft base with a fresh Main head')
  assert.equal((await GET(request('?purpose=proposal&ref=invalid'))).status,400)
  assert.equal(sourceReads.length,5)
  const validFetch=globalThis.fetch
  let fileResponse
  globalThis.fetch=async (url,options)=>{
   if(!url.includes('/contents/'))return validFetch(url,options)
   assert.equal(options.method,'GET')
   return Response.json(fileResponse)
  }
  const validFile={content:'YWJj',encoding:'base64',path:draftFile,size:3,sha}
  for(const [payload,status] of [[{...validFile,content:''},503],[{...validFile,path:'lib/other.ts'},503],
   [{...validFile,size:500001},413],[{...validFile,size:0,content:''},200]]){
   fileResponse=payload
   const response=await GET(request('?action=file&purpose=proposal&path='+draftFile+'&ref='+sha))
   assert.equal(response.status,status)
   assert.equal(response.headers.get('cache-control'),'no-store')
   const output=await response.json()
   if(status===200)assert.deepEqual(output,{path:draftFile,sha,content:''})
   else assert.equal(Object.hasOwn(output,'content'),false)
  }
  globalThis.fetch=validFetch
  const controller=new AbortController()
  let cancelledCalls=0
  globalThis.__makerBindings={...bindings,AI:{async run(){
   cancelledCalls++
   controller.abort()
   return {response:{answer:'Late response',paths:[draftFile]}}
  }}}
  const beforeSource=sourceReads.length
  const stopped=await TEXT(new Request('https://crew.uptilldawn.workers.dev/api/god/text-execution',{
   method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
   body:JSON.stringify({message:'Pas de titel in layout aan.'})
  }))
  assert.equal(stopped.status,408)
  assert.equal(cancelledCalls,1)
  assert.equal(sourceReads.length-beforeSource,2,'a late answer must not start any source content reads')
  globalThis.__makerBindings=bindings
  globalThis.__makerRpc=draftPrior
  assert.ok(names.includes('upt_god_session_valid'))
  assert.ok(names.includes('upt_god_repository_secret'))
  const sql=suffix=>new Request('https://crew.uptilldawn.workers.dev/api/god/sql'+suffix)
  names.length=0
  assert.equal((await SQL(sql('?diagnostic=connection&environment=main'))).status,403)
  assert.equal((await SQL(sql('?diagnostic=malformed&environment=production'))).status,400)
  assert.deepEqual(names,['upt_god_session_valid','upt_god_session_valid'])
  const diagnostics=await SQL(sql('?diagnostic=connection&environment=production'))
  assert.equal(diagnostics.status,200)
  assert.deepEqual(await diagnostics.json(),{environment:'production',diagnostic:{ok:true,mode:'managed-diagnostics',readOnly:true}})
  assert.equal(names.at(-1),'upt_god_sql_diagnostics')
  assert.ok(!names.includes('upt_god_database_secret'))
  assert.deepEqual(requests,[])
  const priorRpc=globalThis.__makerRpc
  for(const [response,status,connection] of [
   [()=>({data:null,error:null}),200,false],
   [()=>({data:'test-fixture-management-token',error:null}),200,true],
   [()=>({data:{configured:true},error:null}),503,undefined],
   [()=>({data:null,error:{message:'private fixture detail'}}),503,undefined],
   [()=>{throw Error('interrupted')},503,undefined],
  ]){
   globalThis.__makerRpc=async(name,body)=>name==='upt_god_database_secret'?response():priorRpc(name,body)
   const result=await SQL(sql(''))
   assert.equal(result.status,status)
   const payload=await result.json()
   assert.equal(payload.connected,connection)
   assert.ok(!JSON.stringify(payload).includes('test-fixture-management-token'))
   assert.ok(!JSON.stringify(payload).includes('private fixture detail'))
  }
  globalThis.__makerRpc=async(name,body)=>name==='upt_god_database_secret'
   ?{data:'test-fixture-management-token',error:null}:priorRpc(name,body)
  const query=()=>SQLPOST(new Request('https://crew.uptilldawn.workers.dev/api/god/sql',{
   method:'POST',body:JSON.stringify({action:'query',query:'select null',write:false,environment:'production'}),
  }))
  let valid=false
  globalThis.fetch=async(url,options)=>{
   assert.equal(url,'https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query')
   assert.equal(JSON.parse(options.body).read_only,true)
   return valid?Response.json(null):new Response('<html>gateway</html>',{status:200})
  }
  assert.equal((await query()).status,502)
  valid=true
  assert.deepEqual(await (await query()).json(),{environment:'production',data:null})
  // The actual signed Production incident endpoint must not write closure
  // even when an older release's tag and completed deployment are still valid.
  const reportId='00000000-0000-4000-8000-00000000e2e1'
  const close=()=>ERRORPOST(new Request('https://crew.uptilldawn.workers.dev/api/god/error-reports',{
   method:'POST',body:JSON.stringify({action:'resolve',reportId,sha,note:'Fictieve handmatige hercontrole op exact dit herstel.'}),
  }))
  const released={id:12345,head_sha:sha,head_branch:'main',event:'workflow_dispatch',
   status:'completed',conclusion:'success',run_attempt:2,created_at:'2026-11-12T10:20:00Z',updated_at:'2026-11-12T10:30:00Z'}
  const failed={...released,id:12346,head_sha:'b'.repeat(40),conclusion:'failure',
   created_at:'2026-11-12T10:32:00Z',updated_at:'2026-11-12T10:36:00Z'}
  let latestFailed=true, reportedAt='2026-11-12T10:26:00Z'
  let legacyStorageDown=false,denyManaged=false,legacyReads=0
  let recurrence=null,stillCurrent=true
  const proofReads=[],closures=[]
  globalThis.__makerRpc=async(name,body)=>{
   assert.equal(body.p_token,'good-cookie')
   if(name==='upt_god_repository_secret'){
    legacyReads++
    return legacyStorageDown?{data:null,error:{code:'timeout'}}:{data:'expired-personal-fixture-key',error:null}
   }
   if(name==='upt_god_open_error_report'){assert.equal(body.p_report,reportId);return {data:{id:reportId,status:'failed',route:'/fixture',error_message:'synthetic only',created_at:reportedAt,last_reported_at:recurrence??reportedAt,reported_count:recurrence?2:1},error:null}}
   if(name==='upt_god_error_report_resolve_verified'){closures.push(body);return {data:stillCurrent,error:null}}
   return priorRpc(name,body)
  }
  const readIncident=(query)=>ERRORGET(new Request('https://crew.uptilldawn.workers.dev/api/god/error-reports?'+query))
  const exact=await readIncident('id='+reportId)
  assert.equal(exact.status,200)
  assert.equal((await exact.json()).report.id,reportId)
  assert.equal((await readIncident('id='+reportId+'&id='+reportId)).status,400)
  const exactRpc=globalThis.__makerRpc
  globalThis.__makerRpc=async(name,args)=>name==='upt_god_open_error_report'||name==='upt_god_error_reports'?{data:null,error:null}:exactRpc(name,args)
  assert.deepEqual(await (await readIncident('id='+reportId)).json(),{report:null})
  assert.equal((await readIncident('limit=60')).status,503)
  globalThis.__makerRpc=exactRpc
  globalThis.fetch=async (url,options)=>{
   assert.equal(options.method,'GET')
   proofReads.push(url)
   assert.equal(options.headers.Authorization,'Bearer synthetic-managed-next-token')
   if(denyManaged)return Response.json({message:'private managed detail'},{status:401})
   if(url.includes('/workflows/deploy-cloudflare.yml/runs'))return Response.json({workflow_runs:latestFailed?[failed,released]:[released]})
   if(url.endsWith('/production-current'))return Response.json({object:{sha}})
   assert.ok(url.includes('/actions/runs/12345/attempts/2/jobs'))
   const step=(name,number,start,end)=>({name,number,status:'completed',conclusion:'success',
    started_at:'2026-11-12T10:'+start+':00Z',completed_at:'2026-11-12T10:'+end+':00Z'})
   return Response.json({total_count:1,jobs:[{name:'deploy',run_id:12345,run_attempt:2,status:'completed',conclusion:'success',steps:[
    step('Deploy production Worker',23,23,24),step('Deploy public Worker alias',24,24,25),
    step('Production public-surface smoke',26,27,28),step('Verify exact live Production marker',27,28,29),
    step('Retain verified Production rollout evidence',28,29,29),step('Record successfully verified production release '+sha,29,29,30),
   ]}]})
  }
  assert.equal((await close()).status,409)
  assert.equal(closures.length,0)
  assert.equal(proofReads.length,1)
  latestFailed=false
  assert.equal((await close()).status,409)
  assert.equal(closures.length,0,'post-publication error must remain open after later smoke and job completion')
  reportedAt='2026-11-12T10:22:00Z'
  recurrence='2026-11-12T10:25:00Z'
  assert.equal((await close()).status,409,'a post-publication recurrence keeps even a pre-publication report open')
  assert.equal(closures.length,0)
  recurrence=null
  stillCurrent=false
  assert.equal((await close()).status,409,'a newer occurrence at the atomic write is not a successful closure')
  assert.equal(closures.length,1)
  closures.length=0
  stillCurrent=true
  const verified=await close()
  assert.equal(verified.status,200)
  assert.deepEqual((await verified.json()).evidence,{environment:'production',runId:12345,sha,runAttempt:2})
  assert.equal(closures.length,1)
  assert.equal(closures[0].p_report,reportId)
  assert.equal(closures[0].p_expected_last_reported_at,reportedAt)
  assert.equal(closures[0].p_expected_reported_count,1)
  assert.match(closures[0].p_note,/production deployment verified:.*GitHub Actions #12345 \/ attempt 2/)
  // A failure in legacy personal-secret storage must not block a verified installation.
  legacyStorageDown=true
  proofReads.length=0
  closures.length=0
  const managedClosure=await close()
  assert.equal(managedClosure.status,200)
  assert.equal(closures.length,1)
  assert.equal(legacyReads,0,'proof must not read old personal secrets when a managed installation is configured')
  assert.ok(!JSON.stringify(closures[0]).includes('synthetic-managed-next-token'))
  assert.equal(proofReads.length,3)
  proofReads.length=0
  closures.length=0
  denyManaged=true
  assert.equal((await close()).status,503)
  assert.equal(proofReads.length,1,'failed installed credential must not retry anonymously')
  assert.equal(closures.length,0)
  proofReads.length=0
  globalThis.__makerBindings={...bindings,MAKER_GITHUB_ENVIRONMENT:'main'}
  assert.equal((await close()).status,503)
  assert.equal(proofReads.length,0,'wrong environment sends no provider request')
  assert.equal(legacyReads,0,'a broken or mismatched installation cannot start a personal fallback')
  assert.equal(closures.length,0)
 }finally{
  globalThis.fetch=original
  delete globalThis.__makerBindings
  delete globalThis.__makerRpc
  delete globalThis.__makerCookie
  if(previousUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL=previousUrl
 }
})
