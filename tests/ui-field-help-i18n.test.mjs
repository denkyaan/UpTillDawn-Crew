import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'

function clean(value){
  return value.replace(/\s+/g,' ').trim()
}

function catalogKeys(source){
  return new Set([...source.matchAll(/^\s{2}(['"])(.*?)\1\s*:\s*\{[^\n]*\bfr\s*:[^\n]*\ben\s*:[^\n]*\bde\s*:/gm)].map(match=>clean(match[2])))
}

test('all field-help labels and descriptions have NL/FR/EN/DE runtime coverage',async()=>{
  const [help,extension,complete,app,appExtra,crew,crewExtra,god]=await Promise.all([
    Promise.all(['ui-field-help.ts','ui-navigation-help.ts'].map(file=>readFile(new URL('../lib/'+file,import.meta.url),'utf8'))).then(parts=>parts.join('\n')),
    readFile(new URL('../lib/ui-translation-extensions.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-complete.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-catalog-app.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-catalog-app-extra.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-catalog-crew.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-catalog-crew-extra.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/ui-translation-catalog-god.ts',import.meta.url),'utf8'),
  ])
  const covered=new Set([
    ...catalogKeys(extension),...catalogKeys(complete),...catalogKeys(app),...catalogKeys(appExtra),
    ...catalogKeys(crew),...catalogKeys(crewExtra),...catalogKeys(god),
  ])
  const sf=ts.createSourceFile('ui-field-help.ts',help,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
  const visible=[]
  function visit(node){
    if(ts.isPropertyAssignment(node)){
      const name=node.name.getText(sf).replace(/^['"]|['"]$/g,'')
      if((name==='label'||name==='description')&&(ts.isStringLiteral(node.initializer)||ts.isNoSubstitutionTemplateLiteral(node.initializer))){
        visible.push(clean(node.initializer.text))
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(sf)
  const missing=[...new Set(visible.filter(value=>/[A-Za-zÀ-ÿ]/.test(value)&&!covered.has(value)))].sort()
  assert.equal(missing.length,0,'Missing four-language field-help translations:\n'+missing.map(value=>'- '+value).join('\n'))
})

test('field and navigation help use exact known descriptions and safe fallbacks in the runtime',async()=>{
  const [{fieldHelp,platformModuleHelp},{featureHelp,humanizeTechnicalKey}]=await Promise.all([
    import('../lib/ui-field-help.ts'),import('../lib/ui-navigation-help.ts'),
  ])
  const {registerHooks}=await import('node:module')
  const root=new URL('../',import.meta.url)
  const hooks=registerHooks({resolve(specifier,context,next){
    if(specifier.startsWith('@/lib/')&&context.parentURL?.startsWith(new URL('lib/',root).href))
      return {url:new URL(specifier.slice(2)+'.ts',root).href,shortCircuit:true}
    return next(specifier,context)
  }})
  let translateRuntimeUi
  try{({translateRuntimeUi}=await import('../lib/ui-translation-runtime.ts'))}
  finally{hooks.deregister()}
  const fallback=fieldHelp('future_internal_column')
  assert.equal(fallback.label,'Technisch veld')
  assert.equal(fieldHelp('approved').label,'Goedgekeurd')
  assert.equal(fieldHelp('enabled').label,'Bruikbaar')
  assert.notEqual(fieldHelp('enabled').description,fieldHelp('visible').description)
  assert.deepEqual(platformModuleHelp('status'),fieldHelp('status'),'known fallback stays specific')
  assert.deepEqual(platformModuleHelp('future_internal_column'),fallback)
  assert.equal(humanizeTechnicalKey('new_workplace_slot'),'New Workplace Slot')
  const unknown=featureHelp('new_workplace_slot')
  assert.equal(unknown.label,'New Workplace Slot')
  assert.equal(featureHelp('new_workplace_slot','Werkpost').label,'Werkpost')
  assert.equal(featureHelp('events','Unrelated custom label').label,'Evenementen')
  for(const entry of [fallback,fieldHelp('approved'),fieldHelp('enabled'),featureHelp('events'),unknown,
    ...['automations','planning','templates','reporting','assets','knowledge','qr','rollouts','recovery'].map(platformModuleHelp)]){
    assert.ok(entry.label.trim()&&entry.description.trim())
    const localized=['nl','fr','en','de'].map(locale=>translateRuntimeUi(entry.description,locale))
    assert.equal(localized[0],entry.description)
    assert.equal(new Set(localized).size,4,entry.label+' lacks a distinct description for one language')
  }
})
