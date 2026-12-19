import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {exportedActions} from '../modern/tooling/main-source.mjs'

test('action inventory sees plain and escaped directives, but ignores incidental matches',()=>{
 const dir=mkdtempSync(join(tmpdir(),'upt-action-marker-'))
 try{
  const cases=[
   ["'use server'; export async function save(){}",['save']],
   [String.raw`'use \x73erver'; export async function save(){}`,['save']],
   [String.raw`'u\u0073e server'; export async function save(){}`,['save']],
   ["// use server\nexport async function save(){}",[]],
   ["const sample='use server'; export async function save(){}",[]],
   ["'use client'; export async function save(){}",[]],
   ["'use server'; async function privateSave(){}; export async function save(){}",['save']],
  ]
  for(const [index,[source,expected]] of cases.entries()){
   const path=join(dir,`fixture-${index}.ts`)
   writeFileSync(path,source)
   assert.deepEqual(exportedActions(path),expected)
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
})
