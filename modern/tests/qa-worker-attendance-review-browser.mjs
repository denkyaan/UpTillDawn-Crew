import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {workflowCopy} from '../src/shared/workflow-copy.ts'
import {timekeepingCopy} from '../src/shared/timekeeping-copy.ts'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39581',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'worker-attendance-review',bundleUrl,tracked:[
 'modern/src/components/checkin-review.tsx','modern/src/shared/timekeeping-copy.ts',
]})
const mocks={
 session:"export const useSession=()=>({identity:{id:'local-reviewer'}})",
 'operational-mutations':"export const writesAvailable=()=>true",
 'checkin-review':`
  function pending(kind){if(window.unavailable===kind)throw Error('fixture read failure');return window.rows[kind].map(row=>({...row}))}
  export const pendingReviewCheckins=()=>pending('in'),pendingReviewCheckouts=()=>pending('out');
  async function decision(kind,id,approve,reason){
   window.calls.push([kind,id,approve,reason]);
   await new Promise((resolve,reject)=>{window.settleDecision=ok=>{
    if(ok){window.rows[kind]=window.rows[kind].filter(row=>row.id!==id);resolve()}
    else reject(Error('fixture absent decision confirmation'))
   }})
  }
  export const decideAllowedCheckin=(...args)=>decision('in',...args)
  export const decideAllowedCheckout=(...args)=>decision('out',...args)`,
}
const {outputFiles}=await build({
 absWorkingDir:root,outfile:'bundle.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 nodePaths:[resolve(root,'modern/node_modules')],define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-attendance-review',setup(p){
  p.onResolve({filter:/^\.\.\/lib\/(session|operational-mutations|checkin-review)$/},args=>
   ({path:args.path.split('/').pop(),namespace:'attendance-review-fixture'}))
  p.onLoad({filter:/.*/,namespace:'attendance-review-fixture'},({path})=>({loader:'js',contents:mocks[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Review from './modern/src/components/checkin-review'
  createRoot(document.querySelector('main')).render(<Review eventId="local-event"/>)
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const checkoutFailure={
 nl:'De check-outbeslissing is niet bevestigd.',
 fr:'Décision du pointage de sortie non confirmée.',
 en:'Check-out decision was not confirmed.',
 de:'Check-out-Entscheidung nicht bestätigt.',
}
const rows={
 in:[{id:'attendance-in',user_id:'entrance-worker',early_reason:'Briefing'}],
 out:[{id:'attendance-out',user_id:'leaving-worker'}],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(['nl','fr','en','de'].map(async locale=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(url===origin+'/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.rows=${JSON.stringify(rows)};window.calls=[];
      </script><script src="/bundle.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const t=workflowCopy(locale),tt=timekeepingCopy(locale)
    const row=name=>page.locator('li').filter({hasText:name})
    await page.getByRole('heading',{name:t.pendingCheckins,exact:true}).waitFor()
    await page.getByRole('heading',{name:tt.pendingOut,exact:true}).waitFor()
    const arrive=row('entrance'),depart=row('leaving-')
    await arrive.getByText('Briefing',{exact:true}).waitFor()
    await arrive.getByRole('button',{name:t.approve,exact:true}).evaluate(el=>{el.click();el.click()})
    assert.deepEqual(await page.evaluate(()=>window.calls),[['in','attendance-in',true,'']])
    await page.evaluate(()=>window.settleDecision(true))
    await arrive.waitFor({state:'detached'})
    await depart.getByRole('button',{name:t.deny,exact:true}).click()
    const form=depart.locator('form'),reason=form.getByRole('textbox',{name:t.reason,exact:true}),submit=form.getByRole('button',{name:t.deny,exact:true})
    await reason.fill('  ')
    assert.equal(await submit.isEnabled(),false)
    await reason.fill('Vérifier la fin de service')
    await submit.evaluate(el=>{el.click();el.click()})
    const rejection=['out','attendance-out',false,'Vérifier la fin de service']
    assert.deepEqual(await page.evaluate(()=>window.calls),[['in','attendance-in',true,''],rejection])
    await page.evaluate(()=>window.settleDecision(false))
    await depart.getByRole('alert').filter({hasText:checkoutFailure[locale]}).waitFor()
    assert.equal(await reason.inputValue(),'Vérifier la fin de service')
    await submit.click()
    assert.deepEqual(await page.evaluate(()=>window.calls),[['in','attendance-in',true,''],rejection,rejection])
    await page.evaluate(()=>window.settleDecision(true))
    await depart.waitFor({state:'detached'})
    await evidence?.finish(page)
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    console.log('PASS actual Worker attendance review',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
}finally{await browser.close()}
