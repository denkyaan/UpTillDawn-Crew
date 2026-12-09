import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import test from 'node:test'
import {build} from 'esbuild'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const openCopy={
 nl:'Deze melding staat open voor handmatige controle.',
 en:'This case is open for manual review.',
 fr:'Ce signalement reste ouvert pour vérification manuelle.',
 de:'Diese Meldung ist zur manuellen Prüfung offen.',
}
const receipt={
 receiptId:'11a8a32e-10c8-4fe2-9d27-c40a020fef29',station:'merch',
 recordedAt:'2034-01-03T23:30:09Z',originalCents:1238,cashCents:1240,
 issuedVouchers:0,redeemedHalfUnits:0,lines:[{label:'Shirt',quantity:1,unit:1238}],
 cup:null,correctionReason:'wrong_items',reviewClosedAt:null,canCloseReview:false,
}

test('open receipt review is explicit for read-only and authorized roles in all four languages',async()=>{
 const {outputFiles}=await build({
  entryPoints:[process.env.UPT_TEST_REVIEW_COMPONENT??'components/sales/own-register-review-disposition.tsx'],
  bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,external:['react','react/jsx-runtime'],
  plugins:[{name:'read-only-render',setup(b){
   b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'db',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function createClient(){throw Error("render must not call database")}' }))
   b.onResolve({filter:/^@\//},a=>b.resolve(resolve(process.cwd(),a.path.slice(2)),{kind:a.kind,resolveDir:process.cwd()}))
  }}],
 })
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 const render=(locale,evidence)=>renderToStaticMarkup(createElement(mod.exports.OwnRegisterReviewDisposition,{
  locale,eventId:'d4e22682-f91f-4d6e-85ea-677123ef9161',workplaceId:'84359cfb-67c5-4579-8994-efc8b7b589c8',evidence,
 }))
 for(const [locale,openness] of Object.entries(openCopy)){
  const readOnly=render(locale,receipt)
  assert.ok(readOnly.includes(openness),locale)
  assert.match(readOnly,/role="status" data-own-review-open="true"/)
  assert.doesNotMatch(readOnly,/<(?:button|input|form)\b/)
  const approver=render(locale,{...receipt,canCloseReview:true})
  assert.ok(approver.includes(openness))
  assert.match(approver,/<button[^>]+disabled=""/,'closure still requires explicit confirmation')
  const closed=render(locale,{...receipt,reviewClosedAt:'2034-01-04T01:03:04Z'})
  assert.match(closed,/data-own-review-closed/)
  assert.doesNotMatch(closed,/data-own-review-open|<(?:button|input|form)\b/)
 }
})
