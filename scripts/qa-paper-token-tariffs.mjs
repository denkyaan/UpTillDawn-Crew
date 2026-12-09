import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [admin,office,staff,event,unassigned,external,desk]=Array.from({length:7},(_,i)=>uuid(i+1))
const auth=async id=>{await db.exec('reset role');await db.query("select set_config('qa.uid',$1,false)",[id??'']);await db.exec(id?'set role authenticated':'set role anon')}
const result=async(sql,args)=>(await db.query(sql,args)).rows[0].value
const read=eventId=>result('select public.upt_admin_paper_token_tariff_get($1) as value',[eventId])
const save=(eventId,rev,price=200,minimum=1000,amounts=[200,500,1000,2000,5000],strip=5,allowHalf=false)=>
 result('select public.upt_admin_paper_token_tariff_save($1,$2,$3,$4,$5,$6,$7) as value',[eventId,price,strip,allowHalf,minimum,amounts,rev])
const saveCup=(eventId,rev,cup,price=300,half=true)=>
 result('select public.upt_admin_paper_token_tariff_eco_save($1,$2,$3,$4,$5,$6,$7,$8) as value',[eventId,price,5,half,1000,[200,500,1000,2000,5000],rev,cup])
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
 create table inventory_items (id uuid primary key,event_id uuid,workplace_id uuid,is_active boolean,catalog_item_id uuid,name text,available_quantity integer);
 grant usage on schema auth,upt_private to authenticated,anon;
 insert into events values ('${event}','draft',now()+interval '1 day',now()+interval '2 days'),
 ('${unassigned}','draft',now()+interval '1 day',now()+interval '2 days'),
 ('${external}','draft',now()+interval '1 day',now()+interval '2 days');
 insert into event_members values ('${event}','${office}');
 `)
 for(const version of ['20261204194000_admin_register_catalog','20261204214500_admin_paper_token_tariffs']){
  await db.exec(await readFile(new URL('../supabase/migrations/'+version+'.sql',import.meta.url),'utf8'))
 }
 await db.query("insert into workplaces values ($1,$2,true,'External desk')",[desk,external])
 await db.query("insert into upt_private.paper_register_events(event_id,mode) values ($1,'eventpay')",[external])
 await auth(null)
 await assert.rejects(read(event),{code:'42501'})
 await auth(staff)
 await assert.rejects(save(event,0),{code:'42501'})
 await auth(office)
 await assert.rejects(read(unassigned),{code:'42501'})
 await assert.rejects(save(unassigned,0),{code:'42501'})
 assert.deepEqual(await read(event),{settings:null,revision:0,locked:false,reason:null})
 await assert.rejects(save(event,0,200,1000,[200,500,1000,2000,5000],0),{message:'paper_tokens_invalid_tariff'})
 await assert.rejects(save(event,0,200,1000,[200,500,500,2000,5000]),{message:'paper_tokens_invalid_tariff'})
 await assert.rejects(save(event,0,200,1000,[]),{message:'paper_tokens_invalid_tariff'})
 assert.deepEqual(await save(event,0),{settings:{voucherCents:200,vouchersPerStrip:5,allowHalf:false,minimumCents:1000,amounts:[200,500,1000,2000,5000]},revision:1,locked:false,reason:null})
 assert.deepEqual(await save(event,1,300,1500,[250,600,1500,2500,5000],6,true),{settings:{voucherCents:300,vouchersPerStrip:6,allowHalf:true,minimumCents:1500,amounts:[250,600,1500,2500,5000]},revision:2,locked:false,reason:null})
 await assert.rejects(save(event,1),{code:'40001'})
 assert.deepEqual(await save(event,2,199,1000,[200,500,1000,2000,5000],5,true),{settings:{voucherCents:199,vouchersPerStrip:5,allowHalf:true,minimumCents:1000,amounts:[200,500,1000,2000,5000]},revision:3,locked:false,reason:null})
 await assert.rejects(save(event,3,200,1000,Array.from({length:13},(_,i)=>(i+1)*100)),{message:'paper_tokens_invalid_tariff'})
 assert.deepEqual(await save(event,3,200,1000,[1000,500,200,2000]),{settings:{voucherCents:200,vouchersPerStrip:5,allowHalf:false,minimumCents:1000,amounts:[1000,500,200,2000]},revision:4,locked:false,reason:null})
 assert.deepEqual((await read(event)).settings.amounts,[1000,500,200,2000])
 await assert.rejects(db.query('select * from upt_private.paper_token_tariffs'),{code:'42501'})
 await db.exec('reset role')
 await db.exec(await readFile(new URL('../supabase/migrations/20261206174800_admin_eco_cup_tariff.sql',import.meta.url),'utf8'))
 await auth(null)
 await assert.rejects(saveCup(event,4,150),{code:'42501'})
 await auth(staff)
 await assert.rejects(saveCup(event,4,150),{code:'42501'})
 await auth(office)
 await assert.rejects(saveCup(unassigned,0,150),{code:'42501'})
 assert.equal((await read(event)).settings.ecoCupCents,undefined)
 await assert.rejects(saveCup(event,4,150,200),{message:'paper_tokens_cup_inexact'})
 await assert.rejects(saveCup(event,4,150,300,false),{message:'paper_tokens_cup_inexact'})
 await assert.rejects(saveCup(event,4,0),{message:'paper_tokens_cup_inexact'})
 assert.equal((await read(event)).revision,4)
 assert.equal((await saveCup(event,4,150)).settings.ecoCupCents,150)
 await assert.rejects(saveCup(event,4,null),{code:'40001'})
 await assert.rejects(save(event,5,200),{message:'paper_tokens_cup_inexact'})
 assert.equal((await save(event,5,300,1000,[500,1000],5,true)).settings.ecoCupCents,150)
 assert.equal((await saveCup(event,6,150,150,false)).settings.ecoCupCents,150)
 assert.equal((await saveCup(event,7,null,200,false)).settings.ecoCupCents,undefined)
 assert.equal((await read(event)).revision,8)
 await auth(admin)
 await assert.rejects(saveCup(external,0,150),{message:'paper_tokens_eventpay'})
 assert.deepEqual(await read(external),{settings:null,revision:0,locked:true,reason:'eventpay'})
 await assert.rejects(save(external,0),{message:'paper_tokens_eventpay'})
 await db.exec('reset role')
 assert.equal(await result('select count(*)::int as value from upt_private.paper_register_events where event_id=$1',[event]),0)
 assert.equal(await result('select count(*)::int as value from public.inventory_items',[]),0)
 assert.equal(await result("select to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') as value",[]),null)
 await db.query("insert into upt_private.paper_register_events(event_id,mode,paper_issued) values ($1,'own',1)",[event])
 await auth(office)
 assert.equal((await read(event)).locked,true)
 await assert.rejects(saveCup(event,8,150),{message:'paper_tokens_tariff_locked'})
 await db.exec('reset role')
 await db.query('update upt_private.paper_register_events set paper_issued=0 where event_id=$1',[event])
 await db.query("update public.events set start_at=now()-interval '10 minutes' where id=$1",[event])
 await auth(office)
 assert.equal((await read(event)).locked,true)
 await assert.rejects(saveCup(event,8,150),{message:'paper_tokens_tariff_locked'})
 console.log('Signed Administration token settings: price, minimum, strip size and an adjustable ordered tile layout; optional compatible eco cup credit saves atomically and old clients preserve it; revisions, other events/roles denied, EventPay locked, no stock or settlement activation.')
}finally{await db.close()}
