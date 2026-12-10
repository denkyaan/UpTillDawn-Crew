import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const pkg=process.argv[2]
const {PGlite}=await import(pkg?pathToFileURL(pkg).href:'@electric-sql/pglite')
const {btree_gist}=await import(pkg?pathToFileURL(join(dirname(pkg),'contrib/btree_gist.js')).href:'@electric-sql/pglite/contrib/btree_gist')
const sql=await readFile(new URL('../supabase/upgrades/candidates/20261210203200_ordinary_cash_drawer_windows.sql',import.meta.url),'utf8')
const uid=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,foreignEvent,desk,otherDesk,firstWindow,secondWindow,otherWindow,staffA,staffB]=Array.from({length:9},(_,i)=>uid(i+1))
const db=new PGlite({extensions:{btree_gist}})
const scalar=async(sql,params=[]) => (await db.query(sql,params)).rows[0].result
const deny=(fn,code)=>assert.rejects(fn,error=>error.code===code)
try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema upt_private; grant usage on schema upt_private to anon,authenticated,service_role;
  create table public.workplaces(id uuid primary key,event_id uuid not null);
  create table upt_private.own_register_receipts(id uuid primary key,event_id uuid not null,workplace_id uuid not null,
   station text not null,operator_id uuid not null,recorded_at timestamptz not null);
  alter table upt_private.own_register_receipts enable row level security;`)
 await db.query('insert into public.workplaces values($1,$2),($3,$2)',[desk,event,otherDesk])
 const insert=(id,eventId,workplace,station,actor,at)=>db.query(
  'insert into upt_private.own_register_receipts(id,event_id,workplace_id,station,operator_id,recorded_at) values($1,$2,$3,$4,$5,$6)',
  [uid(id),eventId,workplace,station,actor,at])
 const start='2026-07-01T22:00:00Z', seam='2026-07-02T00:00:00Z',end='2026-07-02T03:00:00Z'
 await insert(20,event,desk,'merch',staffA,'2026-07-01T23:00:00Z')
 await db.exec(sql)
 const window=(id,workplace,station,from,to,registered='2026-07-01T12:00:00Z')=>db.query(
  'insert into upt_private.own_register_drawer_windows(id,workplace_id,station,starts_at,ends_at,registered_at) values($1,$2,$3,$4,$5,$6)',
  [id,workplace,station,from,to,registered])
 await window(firstWindow,desk,'merch',start,seam)
 await window(secondWindow,desk,'merch',seam,end)
 await window(otherWindow,otherDesk,'tokens',start,seam)
 await deny(()=>window(uid(10),desk,'merch','2026-07-01T23:00:00Z',end),'23P01')
 await deny(()=>window(uid(11),desk,'tokens',start,seam),'23P01')
 await deny(()=>window(uid(12),desk,'bar',end,'2026-07-02T04:00:00Z'),'23514')
 await deny(()=>window(uid(13),desk,'merch',end,end),'23514')
 await deny(()=>window(uid(14),desk,'merch',end,'infinity'),'23514')
 await deny(()=>window(uid(15),desk,'merch',end,'2026-07-02T04:00:00Z','2026-07-02T03:30:00Z'),'23514')
 await insert(21,event,desk,'merch',staffA,start)
 await insert(22,event,desk,'merch',staffB,'2026-07-01T23:45:00Z')
 await insert(23,event,desk,'merch',staffA,seam)
 await insert(24,event,desk,'merch',staffA,end)
 await insert(25,event,otherDesk,'tokens',staffB,start)
 await insert(26,event,desk,'bar',staffB,start)
 await insert(27,foreignEvent,desk,'merch',staffB,start)
 await db.query('insert into upt_private.own_register_receipts values($1,$2,$3,$4,$5,$6,$7)',
  [uid(28),event,desk,'merch',staffB,start,otherWindow])
 const got=await db.query('select drawer_window_id from upt_private.own_register_receipts order by id')
 assert.deepEqual(got.rows.map(r=>r.drawer_window_id),[null,firstWindow,firstWindow,secondWindow,null,otherWindow,null,null,firstWindow])
 await deny(()=>db.query('update upt_private.own_register_receipts set drawer_window_id=$1 where id=$2',[otherWindow,uid(21)]),'23503')
 await deny(()=>db.query("update upt_private.own_register_drawer_windows set ends_at=ends_at-interval '1 minute' where id=$1",[firstWindow]),'55000')
 await deny(()=>db.query('delete from upt_private.own_register_drawer_windows where id=$1',[secondWindow]),'55000')
 await window(uid(16),desk,'merch','2099-01-01T22:00:00Z','2099-01-02T00:00:00Z')
 await db.query('delete from upt_private.own_register_drawer_windows where id=$1',[uid(16)])
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(await scalar("select has_table_privilege($1,'upt_private.own_register_drawer_windows','insert,select,update,delete') result",[role]),false)
  assert.equal(await scalar("select has_function_privilege($1,'upt_private.own_register_assign_drawer_window()','execute') result",[role]),false)
  assert.equal(await scalar("select has_function_privilege($1,'upt_private.own_register_protect_drawer_window()','execute') result",[role]),false)
 }
 console.log('PASS drawer windows: shared operators, adjacent boundaries, overlap denial, unchanged history, exact scope and private grants')
}finally{await db.close()}
