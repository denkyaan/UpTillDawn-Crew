import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('visible event creation uses the catalog-aware action and recovery uses the same event',()=>{
 const source=readFileSync(new URL('../app/(app)/events/manager-page.tsx',import.meta.url),'utf8')
 assert.match(source,/import \{[^}]*createEvent[^}]*\} from '@\/lib\/actions\/events'/)
 const create=source.match(/<ConfirmedWriteForm id="event-aanmaken"[\s\S]*?<\/ConfirmedWriteForm>/)?.[0]
 assert.match(create,/createAction=\{createEvent\}/)
 assert.match(create,/name="event_workspace" value=\{workspace\}/)
 const form=source.match(/<form action=\{syncCatalogToEvent\}>[\s\S]*?<\/form>/)?.[0]
 assert.match(form,/name="event_id" value=\{event.id\}/)
 assert.match(form,/name="workplace_setup" value="retry"/)
 assert.match(source,/user.isAdmin&&params.event===event.id&&params.workplace_setup==='retry'/)
 for(const locale of ['nl','fr','en','de'])
  assert.match(source,new RegExp(locale+':\\{saved:"[^"]+",retry:"[^"]+",help:"[^"]+"\\}'))
})
