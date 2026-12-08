import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [admin,office,staff,event,foreign,eventBar,eventMerch,foreignBar,a,b,stock1,stock2,stockForeign,stockOther,shirt,shirtDup,standard,canonical]=Array.from({length:18},(_,i)=>uuid(i+1))
const jpeg='/9j/4AAA/9k='
const query=(text,params=[])=>db.query(text,params)
const role=async name=>{
 await db.exec('reset role');await query("select set_config('qa.uid',$1,false)",[name||''])
 await db.exec(name?'set role authenticated':'set role anon')
}
const read=async(sql,params)=>(await query(sql,params)).rows[0].data
const list=station=>read('select public.upt_register_layout_library_list($1) data',[station])
const load=id=>read('select public.upt_register_layout_library_load($1) data',[id])
const save=(station,id,name,revision,tiles)=>read('select public.upt_register_layout_library_save($1,$2,$3,$4,$5) data',[station,id,name,revision,JSON.stringify(tiles)])
const defaultTo=(station,id)=>query('select public.upt_register_layout_library_pick_default($1,$2)',[station,id])
const photos=(id,tiles)=>read('select public.upt_register_layout_library_photos($1,$2) data',[id,tiles])
const assign=(e,w,station,id)=>read('select public.upt_register_layout_event_assign($1,$2,$3,$4) data',[e,w,station,id])
const changePending=(e,w,station,generation,id)=>read('select public.upt_register_layout_event_change_pending($1,$2,$3,$4,$5) data',[e,w,station,generation,id])
const recheck=(e,w,station)=>read('select public.upt_register_layout_event_recheck($1,$2,$3) data',[e,w,station])
const state=(e,w,station)=>read('select public.upt_register_layout_event_status($1,$2,$3) data',[e,w,station])
const photoTile={id:a,name:'Cola rood',stockName:'Cola',menu:'softs',price:2,color:'#0044ff',description:'Pour froid',photo:jpeg}
const otherTile={id:b,name:'Plat water',menu:'softs',price:1}
try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create function public.upt_is_approved() returns boolean language sql stable as $f$select auth.uid() in ('${staff}','${office}','${admin}')$f$;
 create function public.upt_can_manage_administration() returns boolean language sql stable as $f$select auth.uid() in ('${office}','${admin}')$f$;
 create function public.upt_is_admin() returns boolean language sql stable as $f$select auth.uid()='${admin}'$f$;
 create table events (id uuid primary key,status text,start_at timestamptz,end_at timestamptz);
 create table workplaces (id uuid primary key,event_id uuid,is_active boolean,name text);
 create table shifts (id uuid primary key,user_id uuid,event_id uuid,status text);
 create table event_members (event_id uuid,user_id uuid);
 create table inventory_items (id uuid primary key,event_id uuid,workplace_id uuid,is_active boolean,
  catalog_item_id uuid,name text,available_quantity integer);
 create table workplace_catalog(id uuid primary key,name text,is_active boolean);
 create table workplace_catalog_items(id uuid primary key,catalog_workplace_id uuid,name text,is_active boolean);
 grant usage on schema auth,upt_private to authenticated,anon;
 `)
 for(const version of ['20261204194000_admin_register_catalog','20261204201700_admin_register_global_templates','20261204205200_register_saved_layout_library','20261204205400_register_link_layout_to_event_stock','20261204214500_admin_paper_token_tariffs','20261206222800_register_pending_layout_selection']){
  await db.exec(await readFile(new URL('../supabase/migrations/'+version+'.sql',import.meta.url),'utf8'))
 }
 // This fixture installs only the baseline template/tariff delegates.
 // The batch fixture and the full SQL suite execute both mandatory blocks.
 const fullGate=await readFile(new URL('../tests/sql/security-definer-surface.sql',import.meta.url),'utf8')
 const candidateStart=fullGate.indexOf('DO $candidate_delegates$')
 const surfaceStart=fullGate.indexOf('DO $surface$')
 assert.ok(candidateStart>0&&surfaceStart>candidateStart&&fullGate.slice(candidateStart,surfaceStart).includes('$candidate_delegates$;'))
 const registerGate=fullGate.slice(0,candidateStart)
 assert.ok(registerGate.includes('$register_guards$;'))
 const passGate=async()=>{
  await db.exec(registerGate)
  assert.equal((await query('select count(*)::int count from register_verified_delegates')).rows[0].count,10)
  await db.exec('rollback')
 }
 const rejectGate=async (patch,original,pattern)=>{
  await db.exec(patch)
  await assert.rejects(db.exec(registerGate),{message:pattern})
  await db.exec('rollback')
  await db.exec(original)
 }
 await passGate()
 await rejectGate(
  'grant execute on function upt_private.own_register_assert_admin_event(uuid) to authenticated',
  'revoke execute on function upt_private.own_register_assert_admin_event(uuid) from authenticated',
  /register authorization helper is missing, callable by clients, or unscoped/
 )
 const signature='public.upt_admin_paper_token_tariff_get(uuid)'
 const getDefinition=(await query('select pg_get_functiondef($1::regprocedure) as sql',[signature])).rows[0].sql
 assert.ok(getDefinition.includes('perform upt_private.own_register_assert_admin_event(p_event);'))
 await rejectGate(
  getDefinition.replace('perform upt_private.own_register_assert_admin_event(p_event);',
   "perform 1; -- perform upt_private.own_register_assert_admin_event(p_event);"),
  getDefinition,
  /register RPC must enforce its exact scope before touching data/
 )
 await passGate()
 await role(null)
 await assert.rejects(list('bar'),{code:'42501'})
 await role(staff)
 await assert.rejects(save('bar',null,'Denied',null,[]),{code:'42501'})
 await role(office)
 assert.deepEqual(await list('bar'),[])
 const empty=await save('bar',null,'Lege indeling',null,[])
 const bar=await save('bar',null,'Vrijdag',null,[photoTile,otherTile])
 const merch=await save('merch',null,'Merch tent',null,[{id:a,name:'Shirt',menu:'t-shirts',price:2000}])
 await defaultTo('bar',bar.id)
 assert.deepEqual((await list('bar')).map(x=>[x.name,x.isDefault]),[['Vrijdag',true],['Lege indeling',false]])
 assert.deepEqual((await load(bar.id)).tiles.map(x=>x.matchState),['pending','pending'])
 assert.deepEqual(await photos(bar.id,[a]),{[a]:jpeg})
 await assert.rejects(save('bar',bar.id,'Stale',null,[photoTile]),{code:'40001'})
 await assert.rejects(save('bar',bar.id,'No delete rights',bar.revision,[photoTile]),{code:'42501'})
 assert.equal((await load(bar.id)).name,'Vrijdag')
 const changed=await save('bar',bar.id,'Vrijdag',bar.revision,[otherTile,{...photoTile,photo:undefined}])
 assert.equal(changed.revision,2)
 assert.deepEqual(await photos(bar.id,[a]),{[a]:jpeg})
 await db.exec('reset role')
 assert.deepEqual((await query('select count(*)::int as n from inventory_items')).rows,[{n:0}])
 assert.deepEqual((await query('select count(*)::int as n from events')).rows,[{n:0}])
 await db.exec(`
 insert into workplace_catalog values ('${standard}','Bar',true);
 insert into workplace_catalog_items values ('${canonical}','${standard}','Cola',true);
 insert into events values ('${event}','draft',now()+interval '1 day',now()+interval '2 days'),
 ('${foreign}','draft',now()+interval '1 day',now()+interval '2 days');
 insert into workplaces values ('${eventBar}','${event}',true,'Bar'),('${eventMerch}','${event}',true,'Merch'),('${foreignBar}','${foreign}',true,'Bar');
 insert into event_members values ('${event}','${office}');
 `)
 await role(admin)
 for(const [e,w,kind] of [[event,eventBar,'bar'],[event,eventMerch,'merch'],[foreign,foreignBar,'bar']])
  await query("select public.upt_own_register_configure($1,$2,'own',$3,false)",[e,w,kind])
 await role(office)
 assert.equal((await load(bar.id)).tiles.find(x=>x.id===a).matchState,'matched')
 await assert.rejects(assign(foreign,foreignBar,'bar',bar.id),{code:'42501'})
 await assert.rejects(recheck(foreign,foreignBar,'bar'),{code:'42501'})
 assert.equal(await recheck(event,eventBar,'bar'),null)
 await assert.rejects(assign(event,eventBar,'bar',empty.id),{message:'own_register_template_missing'})
 const previous=await assign(event,eventBar,'bar',bar.id)
 const alternative=await save('bar',null,'Alternative',null,[{...otherTile,name:'No stock alternative'}])
 assert.equal(previous.state,'pending')
 await assert.rejects(assign(event,eventBar,'bar',alternative.id),{code:'40001'})
 await assert.rejects(changePending(event,eventBar,'bar',null,null),{code:'40001'})
 await assert.rejects(changePending(foreign,foreignBar,'bar',previous.generation,null),{code:'42501'})
 await assert.rejects(changePending(event,eventBar,'bar',previous.generation,merch.id),{message:'own_register_template_missing'})
 assert.deepEqual(await state(event,eventBar,'bar'),previous,'invalid replacement rolls back')
 await role(null)
 await assert.rejects(changePending(event,eventBar,'bar',previous.generation,null),{code:'42501'})
 await role(staff)
 await assert.rejects(changePending(event,eventBar,'bar',previous.generation,null),{code:'42501'})
 await role(office)
 const replaced=await changePending(event,eventBar,'bar',previous.generation,alternative.id)
 assert.equal(replaced.state,'pending')
 assert.notEqual(replaced.generation,previous.generation)
 assert.equal(replaced.id,alternative.id)
 await assert.rejects(changePending(event,eventBar,'bar',previous.generation,null),{code:'40001'})
 assert.deepEqual(await state(event,eventBar,'bar'),replaced)
 assert.equal(await changePending(event,eventBar,'bar',replaced.generation,null),null)
 assert.equal(await state(event,eventBar,'bar'),null)
 await db.exec('reset role')
 assert.deepEqual((await query('select count(*)::int n from upt_private.event_register_layout_tiles')).rows,[{n:0}])
 assert.deepEqual((await query('select count(*)::int n from inventory_items')).rows,[{n:0}])
 await role(office)
 assert.equal((await load(alternative.id)).tiles.length,1,'cancellation preserves library')
 const snapshot=await assign(event,eventBar,'bar',bar.id)
 assert.notEqual(snapshot.generation,previous.generation)
 await assert.rejects(changePending(event,eventBar,'bar',previous.generation,alternative.id),{code:'40001'})
 assert.equal(snapshot.state,'pending')
 assert.equal(snapshot.name,'Vrijdag')
 assert.equal((await recheck(event,eventBar,'bar')).state,'pending')
 // Subsequent global edits must never alter this frozen event selection.
 const edited=await save('bar',bar.id,'Zaterdag',changed.revision,[otherTile,{...photoTile,name:'New edit',price:5,photo:undefined}])
 assert.equal(edited.revision,3)
 await db.exec('reset role')
 await query('insert into inventory_items values($1,$2,$3,true,null,$4,7)',[stockForeign,foreign,foreignBar,'Plat water'])
 await query('insert into inventory_items values($1,$2,$3,true,null,$4,8)',[stockOther,event,eventMerch,'Plat water'])
 await query('insert into inventory_items values($1,$2,$3,true,null,$4,12)',[stock1,event,eventBar,' COLA  '])
 await role(office)
 assert.deepEqual((await state(event,eventBar,'bar')).pending,[{name:'Plat water',stockName:'Plat water',state:'pending'}])
 await db.exec('reset role')
 assert.equal((await query('select count(*)::int n from upt_private.paper_register_bar_tiles')).rows[0].n,0)
 await query('insert into inventory_items values($1,$2,$3,true,null,$4,5)',[stock2,event,eventBar,'Plat  water'])
 const copied=await query('select label,voucher_price,admin_photo is not null has_photo from upt_private.paper_register_bar_tiles where event_id=$1 order by display_order',[event])
 assert.deepEqual(copied.rows,[{label:'Plat water',voucher_price:1,has_photo:false},{label:'Cola rood',voucher_price:2,has_photo:true}])
 assert.deepEqual((await query('select available_quantity from inventory_items where id=$1',[stock2])).rows,[{available_quantity:5}])
 await role(office)
 assert.equal((await state(event,eventBar,'bar')).state,'copied')
 await assert.rejects(changePending(event,eventBar,'bar',snapshot.generation,null),{code:'40001'})
 await assert.rejects(changePending(event,eventBar,'bar',snapshot.generation,alternative.id),{code:'40001'})
 await assert.rejects(assign(event,eventBar,'bar',bar.id),{message:'own_register_template_target_not_empty'})
 await db.exec('reset role')
 // Ambiguous names must not link; deactivating a duplicate does trigger re-check.
 await query('insert into inventory_items values($1,$2,$3,true,null,$4,6),($5,$2,$3,true,null,$6,9)',[shirt,event,eventMerch,'Shirt',shirtDup,'  SHIRT  '])
 await role(office)
 assert.deepEqual((await assign(event,eventMerch,'merch',merch.id)).pending,[{name:'Shirt',stockName:'Shirt',state:'ambiguous'}])
 await db.exec('reset role')
 assert.equal((await query('select count(*)::int n from upt_private.own_register_merch_tiles')).rows[0].n,0)
 await query('update inventory_items set is_active=false where id=$1',[shirtDup])
 await role(office)
 assert.equal((await state(event,eventMerch,'merch')).state,'copied')
 assert.equal((await query("select to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') as f")).rows[0].f,null)
 if(process.env.UPT_REQUIRE_PG_LAYOUT_RACES==='1')assert.equal(typeof db.connect,'function','real PostgreSQL concurrent clients required')
 if(typeof db.connect==='function'){
  const [cancelDesk,copyDesk,cancelStock,copyStock]=[41,42,43,44].map(uuid)
  const controls=await db.connect(),stockWorker=await db.connect()
  const cancelSql='select public.upt_register_layout_event_change_pending($1,$2,$3,$4,null) data'
  const stockSql="insert into inventory_items values($1,$2,$3,true,null,'No stock alternative',7)"
  const awaitBlocked=async (worker)=>{
   const deadline=Date.now()+2300
   while(Date.now()<deadline){
    const blocks=(await query('select cardinality(pg_blocking_pids($1)) as count',[worker.processID])).rows[0].count
    if(blocks>0)return
    await new Promise(resolve=>setTimeout(resolve,20))
   }
   assert.fail('stock projection and explicit cancellation did not block on the same lock')
  }
  await db.exec('reset role')
  await query("insert into workplaces values($1,$3,true,'Race A'),($2,$3,true,'Race B')",[cancelDesk,copyDesk,event])
  await role(admin)
  for(const desk of [cancelDesk,copyDesk])await query("select public.upt_own_register_configure($1,$2,'own','bar',false)",[event,desk])
  await role(office)
  const toCancel=await assign(event,cancelDesk,'bar',alternative.id),toCopy=await assign(event,copyDesk,'bar',alternative.id)
  await controls.query("select set_config('qa.uid',$1,false)",[office])
  await controls.query('set role authenticated')
  await controls.query('begin')
  assert.equal((await controls.query(cancelSql,[event,cancelDesk,'bar',toCancel.generation])).rows[0].data,null)
  const waitingStock=stockWorker.query(stockSql,[cancelStock,event,cancelDesk]).then(()=>null,e=>e)
  await awaitBlocked(stockWorker)
  await controls.query('commit')
  assert.equal(await waitingStock,null)
  assert.equal(await state(event,cancelDesk,'bar'),null)
  await stockWorker.query('begin')
  await stockWorker.query(stockSql,[copyStock,event,copyDesk])
  const waitingCancel=controls.query(cancelSql,[event,copyDesk,'bar',toCopy.generation]).then(()=>null,e=>e)
  await awaitBlocked(controls)
  await stockWorker.query('commit')
  assert.equal((await waitingCancel)?.code,'40001')
  assert.equal((await state(event,copyDesk,'bar')).state,'copied')
  await db.exec('reset role')
  assert.deepEqual((await query('select workplace_id from upt_private.paper_register_bar_tiles where workplace_id in ($1,$2)',[cancelDesk,copyDesk])).rows,
   [{workplace_id:copyDesk}])
  assert.deepEqual((await query('select available_quantity from inventory_items where id in ($1,$2) order by id',[cancelStock,copyStock])).rows,
   [{available_quantity:7},{available_quantity:7}])
  console.log('PostgreSQL concurrent register layout: cancel-first stops projection; stock-first projects once and refuses the stale cancellation.')
 }
 console.log('Named layouts save without any event or inventory; defaults/photos/revisions, signed roles, frozen scope, ambiguity resolution and automatic stock-only linking passed.')
}finally{await db.close()}
