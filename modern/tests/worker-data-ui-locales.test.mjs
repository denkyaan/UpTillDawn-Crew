import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const url=new URL('../src/components/data-ui.tsx',import.meta.url).href
const slot=Symbol.for('upt.data-ui.locale.fixture')
const fixture='data:text/javascript,'+encodeURIComponent(`import {copy} from ${JSON.stringify(new URL('../src/shared/i18n.ts',import.meta.url).href)};
export const useLocale=()=>{const locale=globalThis[Symbol.for("upt.data-ui.locale.fixture")];return {locale,t:copy(locale)}}`)
const hooks=registerHooks({
 resolve(id,context,next){return context.parentURL===url&&id==='../lib/use-locale'?{url:fixture,shortCircuit:true}:next(id,context)},
 load(value,context,next){return value!==url?next(value,context):{
  format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(value),'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText,
 }},
})
const {DataList,Refresh,Timestamp,WhenLoading}=await import(url).finally(()=>hooks.deregister())

const labels={
 nl:['Gegevens worden opgehaald…','Gegevens tijdelijk onbereikbaar.','Geen gegevens beschikbaar voor je huidige toegang.','Vernieuwen'],
 fr:['Chargement des données…','Données temporairement indisponibles.','Aucune donnée disponible pour votre niveau d’accès.','Actualiser'],
 en:['Loading data…','Data temporarily unavailable.','No data available for your current access.','Refresh'],
 de:['Daten werden geladen…','Daten vorübergehend nicht verfügbar.','Für deinen aktuellen Zugriff sind keine Daten verfügbar.','Aktualisieren'],
}
for(const [locale,[loadingLabel,errorLabel,emptyLabel,refreshLabel]] of Object.entries(labels)){
 test('Worker shared read-state controls preserve content and use the app language: '+locale,t=>{
  globalThis[slot]=locale
  t.after(()=>delete globalThis[slot])
  const ready='Selected event row'
  const pending=WhenLoading({loading:true,error:null,children:ready})
  assert.equal(pending.props.role,'status')
  assert.equal(pending.props.children,loadingLabel)
  const failed=WhenLoading({loading:false,error:'fixture reason',children:ready})
  assert.equal(failed.props.role,'alert')
  assert.equal(failed.props.children,errorLabel)
  assert.equal(WhenLoading({loading:false,error:null,children:ready}).props.children,ready)
  assert.equal(WhenLoading({loading:true,error:null,children:ready,loadingLabel:'Specific local notice'}).props.children,'Specific local notice')
  assert.equal(WhenLoading({loading:false,error:'offline',children:ready,failureLabel:'Specific local failure'}).props.children,'Specific local failure')
  assert.equal(DataList({empty:true,children:ready}).props.children,emptyLabel)
  assert.equal(DataList({empty:true,children:ready,emptyLabel:'Specific local empty'}).props.children,'Specific local empty')
  assert.equal(DataList({empty:false,children:ready}).props.children,ready)
  let calls=0
  const retry=Refresh({onClick(){calls++}})
  assert.equal(retry.props.children,refreshLabel)
  retry.props.onClick()
  assert.equal(calls,1)
  assert.equal(Refresh({label:'Specific local retry',onClick(){}}).props.children,'Specific local retry')
  const iso='2031-02-12T19:11:00Z'
  const when=Timestamp({value:iso})
  assert.equal(when.props.dateTime,iso)
  assert.equal(when.props.children,new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso)))
  assert.equal(Timestamp({value:iso,locale:'fr'}).props.children,new Intl.DateTimeFormat('fr',{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso)))
  assert.equal(Timestamp({value:'unavailable'}).props.children,'—')
  assert.equal(Timestamp({value:null}).props.children,'—')
 })
}
