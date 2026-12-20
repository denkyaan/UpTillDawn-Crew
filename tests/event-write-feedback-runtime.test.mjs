import test from 'node:test'
import assert from 'node:assert/strict'
import {eventCreateCopy,eventTemplateCopy,eventUpdateCopy} from '../lib/events/event-update-copy.ts'
import {parseEventCreate,parseEventDuplicate} from '../modern/src/shared/event-create-form.ts'

const windows={start_at:'2034-01-03T10:00:00+01:00',end_at:'2034-01-03T18:00:00+01:00'}
const base={...windows,name:'Synthetic event',event_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}
const data=values=>{const form=new FormData();for(const [k,v] of Object.entries(values))form.set(k,v);return form}
const translations={
 nl:[/verwijder de link/,/aanmelddeadline/,/templateonderdeel/],
 fr:[/retirez le lien/,/date limite/,/section du modèle/],
 en:[/remove the link/,/registration deadline/,/template section/],
 de:[/entferne den Link/,/Anmeldefrist/,/Abschnitt der Vorlage/],
}

test('actual form error codes map to distinct, usable event feedback in four locales',()=>{
 for(const [locale,[importLink,deadline,section]] of Object.entries(translations)){
  const create=eventCreateCopy(locale),update=eventUpdateCopy(locale),template=eventTemplateCopy(locale)
  assert.match(create.errors.event_create_import_unavailable,importLink)
  assert.notEqual(create.unknown,create.errors.event_create_import_unavailable)
  assert.notEqual(create.errors.event_create_rejected,create.errors.event_create_import_unavailable)
  assert.match(update.errors.event_edit_deadline,deadline)
  assert.match(template.errors.event_template_sections,section)
  for(const [parse,code,messages] of [
   [()=>parseEventCreate(data({...base,registration_deadline:base.end_at}),'actor',null,''),'event_edit_deadline',create],
   [()=>parseEventDuplicate(data({...base,end_at:base.start_at})),'event_edit_dates',create],
   [()=>parseEventDuplicate(data({...base,name:''})),'event_edit_invalid',create],
  ]){
   assert.throws(parse,error=>error.code===code&&messages.errors[code].length>12)
  }
  assert.ok(create.saved&&create.refresh&&update.saved&&template.saved)
 }
})
