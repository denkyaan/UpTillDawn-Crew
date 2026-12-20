import assert from 'node:assert/strict'
import test from 'node:test'
import {validOperationalChecklists,validOperationalChecklistTemplates,validOperationalChecklistItems} from '../lib/crew/checklist-read-shapes.ts'

const checklist={id:'checklist',event_id:'event',workplace_id:'place',kind:'opening',title:'Opening checklist',status:'open',description:null}
const template={id:'template',catalog_workplace_id:null,kind:'safety',title:'Reusable checklist'}
test('only explicit empty arrays or complete distinct checklist rows are a valid read',()=>{
 assert.equal(validOperationalChecklists([]),true)
 assert.equal(validOperationalChecklists([checklist,{...checklist,id:'completed',status:'completed',description:'Notes'}]),true)
 for(const input of [null,undefined,{},[null],[[]],[checklist,checklist],[{...checklist,event_id:null}],[{...checklist,title:'  '}],[{...checklist,status:'unknown'}],[{...checklist,description:{}}]])assert.equal(validOperationalChecklists(input),false)
})
test('unverified template catalogue scope never silently becomes global',()=>{
 assert.equal(validOperationalChecklistTemplates([]),true)
 assert.equal(validOperationalChecklistTemplates([template,{...template,id:'scoped',catalog_workplace_id:'bar'}]),true)
 for(const input of [null,undefined,{rows:[]},[null],[template,template],[{...template,catalog_workplace_id:undefined}],[{...template,catalog_workplace_id:' '}],[{...template,kind:'unknown'}]])assert.equal(validOperationalChecklistTemplates(input),false)
})

test('missing or malformed item completion fields cannot enable checklist closing',()=>{
 const row={id:'item',label:'Required safety check',required:true,requires_photo:false,completed_at:null,completed_by:null,photo_path:null}
 assert.equal(validOperationalChecklistItems([row]),true)
 assert.equal(validOperationalChecklistItems([{...row,completed_at:'2034-01-01T10:00:00Z',completed_by:'person'}]),true)
 for(const broken of [
  {...row,required:null},{...row,required:'false'},{...row,required:undefined},{...row,requires_photo:null},
  {...row,completed_at:'not a date'},{...row,completed_at:123},{...row,label:{}},{...row,photo_path:{}},{...row,completed_by:false}
 ])assert.equal(validOperationalChecklistItems([broken]),false)
})
