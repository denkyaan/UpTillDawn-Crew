import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {transformSync} from 'esbuild'
import {HelpDestinationAvailability,helpDestinations} from '../components/layout/help-destination-availability.ts'

const source=new URL('../components/layout/help-destination-card.tsx',import.meta.url)
const hooks=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===source.href&&id==='next/link')return next('next/link.js',context)
  if(context.parentURL===source.href&&id==='./help-destination-availability')return next(id+'.ts',context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  const {code}=transformSync(readFileSync(source,'utf8'),{loader:'tsx',jsx:'automatic',format:'esm',target:'es2022'})
  return {format:'module',source:code,shortCircuit:true}
 },
})
const {HelpDestinationCard}=await import(source.href).finally(()=>hooks.deregister())

function render(destination,availability){
 const card=createElement(HelpDestinationCard,{destination,title:'Fictieve titel',description:'Uitleg van de actie.'})
 return renderToStaticMarkup(availability===undefined?card:
  createElement(HelpDestinationAvailability.Provider,{value:availability},card))
}
test('every Help card is descriptive but non-interactive until its own destination is available',()=>{
 assert.deepEqual(helpDestinations,['events','briefings','operations','settings'])
 for(const destination of helpDestinations){
  const another=helpDestinations.find(value=>value!==destination)
  for(const availability of [undefined,{}, {[destination]:false,[another]:true}]){
   const html=render(destination,availability)
   assert.match(html,/<article/)
   assert.match(html,/Fictieve titel/)
   assert.match(html,/Uitleg van de actie/)
   assert.match(html,/verborgen voor jouw rol/)
   assert.doesNotMatch(html,/<a\b|<button\b|tabindex=/i)
  }
  const html=render(destination,{[destination]:true,[another]:false})
  assert.match(html,new RegExp('href="/'+destination+'"'))
  assert.doesNotMatch(html,/verborgen voor jouw rol/)
 }
})
