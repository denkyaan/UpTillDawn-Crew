import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {pathToFileURL} from "node:url"
import {readAdministrationInventorySummary} from "../lib/administration/inventory-discrepancy-summary.ts"

export async function verifyInventoryDiscrepancySummary(modulePath) {
 assert.ok(modulePath, "Pass the isolated PGlite package's entry path")
 const {PGlite} = await import(pathToFileURL(modulePath).href)
 const db = new PGlite()
 const eventA = "00000000-0000-4000-8000-000000000001"
 const eventB = "00000000-0000-4000-8000-000000000002"
 const never = "00000000-0000-4000-8000-000000000003"
 const rpc = "public.upt_administration_inventory_discrepancy_summary"
 const summary = async (event = null) => {
  const query = event ? `select ${rpc}($1::uuid) as summary` : `select ${rpc}() as summary`
  const {rows} = await db.query(query, event ? [event] : [])
  return readAdministrationInventorySummary(rows[0].summary)
 }
 try {
  await db.exec(`
   create role anon;
   create role authenticated;
   create role service_role;
   create schema auth;
   create function auth.uid() returns uuid language sql stable as $$
     select nullif(current_setting('qa.actor', true), '')::uuid
   $$;
   grant usage on schema auth to authenticated;
   create function public.upt_can_manage_administration() returns boolean language sql stable as $$
     select nullif(current_setting('qa.administration', true), '') = 'yes'
   $$;
   create table public.events(id uuid primary key, name text not null, can_read boolean not null);
   create table public.inventory_items(id integer primary key, event_id uuid references events(id),
     missing_quantity integer not null, damaged_quantity integer not null, can_read boolean not null);
   alter table public.events enable row level security;
   alter table public.inventory_items enable row level security;
   grant select on public.events,public.inventory_items to authenticated;
   create policy events_visible on public.events for select to authenticated using (can_read);
   create policy stock_visible on public.inventory_items for select to authenticated using (can_read);
   insert into public.events values ('${eventA}','Visible event',true),('${eventB}','Hidden event name',false);
   insert into public.inventory_items
   select n, '${eventA}', 2, 1, true from generate_series(1,5010) n;
   insert into public.inventory_items values
     (6001,'${eventA}',200,100,false),
     (6002,'${eventB}',13,8,true),
     (6003,null,10,9,true),
     (6004,null,0,0,false);
  `)
  await db.exec(await readFile(new URL("../supabase/migrations/20261203223600_administration_inventory_discrepancy_summary.sql", import.meta.url), "utf8"))
  await db.exec("set role anon")
  await assert.rejects(summary(), {code:"42501"})
  await db.exec("reset role; set role service_role")
  await assert.rejects(summary(), {code:"42501"})
  await db.exec("reset role; set role authenticated")
  await assert.rejects(summary(), {code:"42501"})
  await db.exec("set qa.actor = '00000000-0000-4000-8000-000000000004'; set qa.administration = 'no'")
  await assert.rejects(summary(), {code:"42501"})
  await db.exec("set qa.administration = ''")
  await assert.rejects(summary(), {code:"42501"})
  await db.exec("set qa.administration = 'yes'")
  assert.deepEqual(await summary(), {
   totalItems:"5012",groups:[
    {eventId:eventA,eventName:"Visible event",items:"5010",missing:"10020",damaged:"5010"},
    {eventId:eventB,eventName:null,items:"1",missing:"13",damaged:"8"},
    {eventId:null,eventName:null,items:"1",missing:"10",damaged:"9"},
   ],
  })
  assert.deepEqual(await summary(eventA), {
   totalItems:"5010",groups:[{eventId:eventA,eventName:"Visible event",items:"5010",missing:"10020",damaged:"5010"}],
  })
  assert.deepEqual(await summary(never), {totalItems:"0",groups:[]})
  console.log("Administration inventory aggregate passed exact totals for 5,012 visible rows and all access/filter checks.")
 } finally {
  await db.close()
 }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
 await verifyInventoryDiscrepancySummary(process.argv[2])
}
