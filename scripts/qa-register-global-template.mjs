import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [admin,office,staff,future,other,bar,merch,secondBar,standardBar,standardMerch,cola,water,tee,inactive,idCola,idWater,idTee,otherCola,otherWater]=Array.from({length:19},(_,i)=>uuid(i+1))
const jpeg='/9j/4AAA/9k=' // Existing register's bounded JPEG envelope; browser decodes real raster imports separately.
const query=(text,params=[])=>db.query(text,params)
const role=async name=>{
 await db.exec('reset role')
 await query("select set_config('qa.uid',$1,false)",[name||''])
 await db.exec(name?'set role authenticated':'set role anon')
}
const snap=async(station='bar')=>(await query('select public.upt_own_register_template_snapshot($1) data',[station])).rows[0].data
const photo=async(station,ids)=>(await query('select public.upt_own_register_template_photos($1,$2) data',[station,ids])).rows[0].data
const edit=(station,revision,action,change)=>query('select public.upt_own_register_template_edit($1,$2,$3,$4)',[station,revision,action,JSON.stringify(change)])
const apply=(event,workplace,kind)=>query('select public.upt_own_register_apply_template($1,$2,$3)',[event,workplace,kind])
const setUp=(event,workplace,kind)=>query("select public.upt_own_register_configure($1,$2,'own',$3,false)",[event,workplace,kind])
const tile=(id,label,overrides={})=>({id:null,catalogItemId:id,menu:'softs',label,description:'Description',color:'#0055ff',price:1,photo:null,...overrides})
try{
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth; create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create function public.upt_is_approved() returns boolean language sql stable as $f$select auth.uid() in ('${staff}','${office}','${admin}')$f$;
 create function public.upt_can_manage_administration() returns boolean language sql stable as $f$select auth.uid() in ('${office}','${admin}')$f$;
 create function public.upt_is_admin() returns boolean language sql stable as $f$select auth.uid()='${admin}'$f$;
 create table events (id uuid primary key,status text,start_at timestamptz);
 create table workplaces (id uuid primary key,event_id uuid,is_active boolean,name text);
 create table shifts (id uuid primary key,user_id uuid,event_id uuid,status text);
 create table event_members (event_id uuid,user_id uuid);
 create table inventory_items (id uuid primary key,event_id uuid,workplace_id uuid,is_active boolean,
  catalog_item_id uuid,name text,available_quantity integer);
 create table workplace_catalog(id uuid primary key,name text,is_active boolean);
 create table workplace_catalog_items(id uuid primary key,catalog_workplace_id uuid,name text,is_active boolean);
 grant usage on schema auth,upt_private to authenticated,anon;
 insert into workplace_catalog values ('${standardBar}','Bar',true),('${standardMerch}','Merch',true);
 insert into workplace_catalog_items values ('${cola}','${standardBar}','Cola',true),('${water}','${standardBar}','Water',true),
  ('${tee}','${standardMerch}','Shirt',true),('${inactive}','${standardBar}','Inactive',false);
 `)
 for(const version of ['20261204194000_admin_register_catalog','20261204201700_admin_register_global_templates']){
  await db.exec(await readFile(new URL('../supabase/migrations/'+version+'.sql',import.meta.url),'utf8'))
 }
 await role(null)
 await assert.rejects(snap(),{code:'42501'})
 await role(staff)
 await assert.rejects(snap(),{code:'42501'})
 await assert.rejects(edit('bar',null,'save',tile(cola,'Cola')),{code:'42501'})
 await assert.rejects(photo('bar',[cola]),{code:'42501'})
 await role(office)
 assert.deepEqual((await snap()).tiles,[])
 assert.equal((await snap()).canArchive,false)
 assert.deepEqual((await snap()).stock.map(i=>i.id),[cola,water,tee])
 await assert.rejects(query('select * from upt_private.own_register_templates'),{code:'42501'})
 await assert.rejects(query('select * from upt_private.own_register_template_photos'),{code:'42501'})
 await assert.rejects(edit('bar',null,'save',tile(inactive,'Inactive')),{message:'own_register_template_stock_scope'})
 await assert.rejects(edit('bar',null,'save',tile(cola,'Bad photo',{photo:'PHN2Zy8+'})),{message:'own_register_bad_photo'})
 await edit('bar',null,'save',tile(cola,'First',{photo:jpeg}))
 const first=await snap()
 await assert.rejects(edit('bar',null,'save',tile(water,'Water')),{code:'40001'})
 await edit('bar',first.revision,'save',tile(water,'Water',{price:2}))
 const second=await snap()
 await assert.rejects(edit('bar',second.revision,'reorder',{menu:'softs',ids:[cola,cola]}),{message:'own_register_bad_order'})
 await edit('bar',second.revision,'reorder',{menu:'softs',ids:[water,cola]})
 const ordered=await snap()
 assert.deepEqual(ordered.tiles.map(t=>t.catalogItemId),[water,cola])
 assert.deepEqual(await photo('bar',[cola]),{[cola]:jpeg})
 await edit('bar',ordered.revision,'save',tile(cola,'Cola',{id:cola,color:'#cc4455',price:3}))
 assert.deepEqual(await photo('bar',[cola]),{[cola]:jpeg})
 await edit('merch',null,'save',tile(tee,'Shirt',{menu:'t-shirts',price:1499}))
 assert.deepEqual((await snap('merch')).tiles.map(t=>t.price),[1499])
 assert.deepEqual(await photo('merch',[cola]),{})
 await db.exec('reset role')
 assert.deepEqual((await query('select count(*)::int as n from upt_private.paper_register_events')).rows,[{n:0}])
 assert.deepEqual((await query('select count(*)::int as n from public.inventory_items')).rows,[{n:0}])
 await db.exec(`
 insert into events values ('${future}','draft',now()+interval '1 day'),('${other}','draft',now()+interval '2 days');
 insert into workplaces values ('${bar}','${future}',true,'Bar'),('${merch}','${future}',true,'Merch'),('${secondBar}','${other}',true,'Bar');
 insert into event_members values ('${future}','${office}');
 insert into inventory_items values
  ('${idCola}','${future}','${bar}',true,'${cola}','Cola',12),('${idWater}','${future}','${bar}',true,'${water}','Water',8),
  ('${idTee}','${future}','${merch}',true,'${tee}','Shirt',4),('${otherCola}','${other}','${secondBar}',true,'${cola}','Cola',6);
 `)
 await role(admin)
 await setUp(future,bar,'bar');await setUp(future,merch,'merch');await setUp(other,secondBar,'bar')
 await role(office)
 await assert.rejects(apply(other,secondBar,'bar'),{code:'42501'})
 await apply(future,bar,'bar');await apply(future,merch,'merch')
 await assert.rejects(apply(future,bar,'bar'),{message:'own_register_template_target_not_empty'})
 await role(admin)
 await assert.rejects(apply(other,secondBar,'bar'),{message:'own_register_template_stock_scope'})
 await db.exec('reset role')
 assert.equal((await query('select count(*)::int as n from upt_private.paper_register_bar_tiles where event_id=$1',[other])).rows[0].n,0)
 const applied=await query("select label,inventory_item_id,color,voucher_price,convert_to(encode(admin_photo,'base64'),'UTF8') is not null as photo from upt_private.paper_register_bar_tiles where event_id=$1 order by display_order",[future])
 assert.deepEqual(applied.rows,[
  {label:'Water',inventory_item_id:idWater,color:'#0055ff',voucher_price:2,photo:false},
  {label:'Cola',inventory_item_id:idCola,color:'#cc4455',voucher_price:3,photo:true},
 ])
 assert.equal((await query('select available_quantity from public.inventory_items where id=$1',[idWater])).rows[0].available_quantity,8)
 await role(office)
 await assert.rejects(edit('bar',(await snap()).revision,'remove',{id:cola}),{code:'42501'})
 await role(admin)
 assert.equal((await snap()).canArchive,true)
 await edit('bar',(await snap()).revision,'remove',{id:cola})
 assert.deepEqual(await photo('bar',[cola]),{})
 await edit('bar',(await snap()).revision,'remove',{id:water})
 assert.equal((await snap()).revision,null)
 await role(office)
 // Established save-from-event republishes layout and its own pictures; the later template edit cannot change existing tiles.
 await query("select public.upt_own_register_save_template($1,$2,'bar')",[future,bar])
 assert.deepEqual(await photo('bar',[cola]),{[cola]:jpeg})
 assert.deepEqual((await snap()).tiles.map(t=>t.label),['Water','Cola'])
 await db.exec('reset role')
 await db.exec(`insert into inventory_items values ('${otherWater}','${other}','${secondBar}',true,'${water}','Water',2)`)
 await role(admin)
 await apply(other,secondBar,'bar')
 assert.equal((await query("select to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') as f")).rows[0].f,null)
 console.log('Global register templates: no-event Admin access, edits and conflict control, photos, order, scoped all-or-nothing copies, and independent event stock verified.')
}finally{await db.close()}
