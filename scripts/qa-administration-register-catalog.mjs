import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [event,bar,merch,admin,office,staff,a,b,shirt,other,alien]=Array.from({length:11},(_,n)=>uuid(n+1))
const query=(text,params=[])=>db.query(text,params)
const role=async name=>{
 await db.exec('reset role')
 await query("select set_config('qa.uid',$1,false)",[name||''])
 await db.exec(name?'set role authenticated':'set role anon')
}
const snapshot=async(e=event,w=bar)=>(await query('select public.upt_own_register_admin_snapshot($1,$2) as data',[e,w])).rows[0].data
const configure=(w,station,enabled=false)=>query("select public.upt_own_register_configure($1,$2,'own',$3,$4)",[event,w,station,enabled])
const save=async(w,station,item,menu,label,price,color=null,tile=null,photo=null)=>(await query('select public.upt_own_register_admin_save_tile($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) id',
 [event,w,station,tile,item,menu,label,'description',color,price,photo])).rows[0].id
const photos=async(w,ids)=>(await query('select public.upt_own_register_admin_photos($1,$2,$3) data',[event,w,ids])).rows[0].data
const jpeg='/9j/4AAA/9k=' // A minimal sentinel for binary type/size/scope assertions. Decode is tested in browser.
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
 grant usage on schema auth,upt_private to authenticated,anon;
 insert into events values ('${event}','draft',now()+interval '1 day'),('${other}','draft',now()+interval '2 days');
 insert into workplaces values ('${bar}','${event}',true,'Bar'),('${merch}','${event}',true,'Merch'),('${alien}','${other}',true,'Other');
 insert into event_members values ('${event}','${office}');
 insert into inventory_items values
  ('${a}','${event}','${bar}',true,'${uuid(31)}','Cola',12),('${b}','${event}','${bar}',true,'${uuid(32)}','Water',8),
  ('${shirt}','${event}','${merch}',true,'${uuid(33)}','Shirt',4);
 `)
 await db.exec(await readFile(new URL('../supabase/migrations/20261204194000_admin_register_catalog.sql',import.meta.url),'utf8'))
 await role(null)
 await assert.rejects(snapshot(),{code:'42501'})
 await role(staff)
 await assert.rejects(snapshot(),{code:'42501'})
 await role(office)
 await assert.rejects(snapshot(other,alien),{code:'42501'})
 assert.equal((await snapshot()).canConfigure,false)
 await assert.rejects(configure(bar,'bar'),{code:'42501'})
 await role(admin)
 await assert.rejects(configure(bar,'bar',true),{message:'own_register_checkout_not_available'})
 await configure(bar,'bar')
 await configure(merch,'merch')
 await role(office)
 assert.equal((await snapshot()).station,'bar')
 assert.equal((await snapshot()).canArchive,false)
 assert.deepEqual((await snapshot()).stock.map(i=>i.id),[a,b])
 await assert.rejects(save(bar,'bar',shirt,'softs','wrong workplace',2),{message:'own_register_stock_scope'})
 await assert.rejects(save(bar,'bar',a,'softs','invalid pic',2,null,null,'PHN2Zy8+'),{message:'own_register_bad_photo'})
 assert.deepEqual((await snapshot()).tiles,[])
 const cola=await save(bar,'bar',a,'softs','Cola',2,'#aa55ff',null,jpeg)
 const water=await save(bar,'bar',b,'softs','Water',1)
 const tee=await save(merch,'merch',shirt,'t-shirts','T-shirt',1600,'#000000')
 await query("select public.upt_own_register_reorder($1,$2,'bar','softs',$3)",[event,bar,[water,cola]])
 assert.deepEqual((await snapshot()).tiles.map(i=>[i.id,i.hasPhoto,i.color]),[[water,false,null],[cola,true,'#aa55ff']])
 assert.deepEqual((await snapshot(event,merch)).tiles.map(i=>[i.id,i.price]),[[tee,1600]])
 assert.deepEqual(await photos(bar,[cola]),{[cola]:jpeg})
 assert.deepEqual(await photos(merch,[cola]),{})
 await assert.rejects(photos(bar,Array(17).fill(cola)),{code:'22023'})
 await query("select public.upt_own_register_save_template($1,$2,'bar')",[event,bar])
 assert.equal((await snapshot()).hasDefault,true)
 await assert.rejects(query("select public.upt_own_register_archive_tile($1,$2,'bar',$3)",[event,bar,cola]),{code:'42501'})
 await role(admin)
 await query("select public.upt_own_register_archive_tile($1,$2,'bar',$3)",[event,bar,cola])
 assert.deepEqual(await photos(bar,[cola]),{})
 assert.deepEqual((await snapshot()).tiles.map(i=>i.id),[water])
 await db.exec('reset role')
 assert.deepEqual((await query("select available_quantity from public.inventory_items where id=$1",[a])).rows,[{available_quantity:12}])
 assert.equal((await query("select to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') as f")).rows[0].f,null)
 console.log('Signed Administration register: event and role scope, dormant setup, exact stock/catalogue/photo, template, reorder and archive verified; no checkout RPC.')
}finally{await db.close()}
