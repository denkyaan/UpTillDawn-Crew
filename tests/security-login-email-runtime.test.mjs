import assert from 'node:assert/strict'
import test from 'node:test'
import {sendSecurityLoginEmail} from '../lib/security-login-email.ts'

function stub(t,result,key='test-only-not-a-real-key'){
 const env={RESEND_API_KEY:key,SECURITY_ALERT_EMAIL:'alert@example.invalid',SECURITY_FROM_EMAIL:'Test <sender@example.invalid>'}
 for(const [name,value] of Object.entries(env)){
  const previous=process.env[name]
  if(value)process.env[name]=value;else delete process.env[name]
  t.after(()=>previous===undefined?delete process.env[name]:process.env[name]=previous)
 }
 const events=[],errors=[]
 t.mock.method(console,'error',(...values)=>errors.push(values))
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  assert.equal(url,'https://api.resend.com/emails')
  assert.equal(request.method,'POST')
  assert.equal(request.headers.Authorization,'Bearer '+key)
  assert.ok(request.signal instanceof AbortSignal)
  events.push(JSON.parse(request.body))
  return result(request.signal)
 })
 return {events,errors}
}
const ok=()=>({ok:true})
const event={outcome:'success',login:'fixture@example.invalid',portal:'admin'}

test('unconfigured notification does not contact the mail service',async t=>{
 const f=stub(t,ok,'')
 assert.equal(await sendSecurityLoginEmail(event),false)
 assert.deepEqual(f.events,[])
 assert.match(f.errors[0][0],/ontbreekt/)
})

const devices=[
 ['success','GESLAAGD','iPhone Safari/42','iPhone','Safari'],
 ['blocked','GEBLOKKEERD','iPad Firefox/42','iPad','Mozilla Firefox'],
 ['denied','GEWEIGERD','Android Mobile Chrome/42','Android telefoon','Google Chrome'],
 ['failure','MISLUKT','Android OPR/42 Chrome/42','Android toestel','Opera'],
 ['success','GESLAAGD','Windows NT Edg/42 Chrome/42','Windows-pc','Microsoft Edge'],
 ['success','GESLAAGD','Macintosh','Mac','Onbekende browser'],
 ['success','GESLAAGD','Linux','Linux-computer','Onbekende browser'],
 ['success','GESLAAGD',null,'Onbekend toestel','Onbekende browser'],
]
for(const [outcome,label,userAgent,device,browser] of devices)test('security email reports outcome/device '+label+'/'+device,async t=>{
 const f=stub(t,ok)
 assert.equal(await sendSecurityLoginEmail({...event,outcome,userAgent}),true)
 assert.equal(f.events.length,1)
 const [mail]=f.events
 assert.deepEqual(mail.to,['alert@example.invalid'])
 assert.equal(mail.from,'Test <sender@example.invalid>')
 assert.equal(mail.subject,'[UpTillDawn] Admin login '+label)
 assert.ok(mail.text.includes('Toestel: '+device))
 assert.ok(mail.text.includes('Browser: '+browser))
 assert.ok(mail.text.includes('Europe/Brussels'))
 assert.ok(!mail.text.includes('Gekoppeld account'))
 assert.ok(!mail.html.includes('maps?q='))
 assert.deepEqual(f.errors,[])
})

test('security email includes only valid map coordinates and escapes user-controlled HTML fields',async t=>{
 const f=stub(t,ok)
 const special='<fixture> & "quotes" \'apostrophe\''
 assert.equal(await sendSecurityLoginEmail({...event,login:special,canonicalLogin:'other-'+special,
  ip:special,reason:special,approximateLocation:special,userAgent:special,latitude:'50.85',longitude:'4.35'}),true)
 const [mail]=f.events
 assert.ok(mail.text.includes('Login: '+special))
 assert.ok(mail.text.includes('Gekoppeld account: other-'+special))
 assert.ok(mail.text.includes('50.85000, 4.35000'))
 assert.ok(mail.html.includes('https://www.google.com/maps?q=50.85%2C4.35'))
 assert.ok(!mail.html.includes('<fixture>'))
 assert.ok(mail.html.includes('&lt;fixture&gt; &amp; &quot;quotes&quot; &#039;apostrophe&#039;'))
})

for(const [latitude,longitude] of [['91','1'],['1','-181'],['Infinity','2'],['2','bogus'],['','2']])
 test('bad coordinates omit the map: '+latitude+'/'+longitude,async t=>{
  const f=stub(t,ok)
  assert.equal(await sendSecurityLoginEmail({...event,login:'',canonicalLogin:'',latitude,longitude}),true)
  const [mail]=f.events
  assert.ok(mail.text.includes('Login: onbekend'))
  assert.ok(!mail.html.includes('maps?q='))
  assert.ok(mail.text.includes('IP-geolocatiecoördinaten (benadering): niet beschikbaar'))
 })

test('mail service rejection and unreadable response are not reported as success',async t=>{
 let consumed=false,cancelled=false
 const f=stub(t,()=>({ok:false,status:429,text:async()=>{consumed=true;throw Error('response body unavailable')},
  body:{cancel:async()=>{cancelled=true}}}))
 assert.equal(await sendSecurityLoginEmail(event),false)
 assert.deepEqual(f.errors[0][1],{status:429})
 assert.equal(consumed,false)
 assert.equal(cancelled,true)
})

test('mail request failure returns false and does not retry',async t=>{
 const f=stub(t,()=>{throw new Error('test network outage')})
 assert.equal(await sendSecurityLoginEmail(event),false)
 assert.equal(f.events.length,1)
 assert.deepEqual(f.errors[0][1],{timedOut:false})
})

test('a late mail receipt cannot hold the login or be retried, and its body is released',async t=>{
 let begin,release,cancelled=false
 const started=new Promise(resolve=>{begin=resolve})
 const f=stub(t,signal=>new Promise(resolve=>{release=resolve;begin(signal)}))
 t.mock.timers.enable({apis:['setTimeout']})
 const result=sendSecurityLoginEmail(event)
 const signal=await started
 t.mock.timers.tick(3500)
 assert.equal(await result,false)
 assert.equal(signal.aborted,true)
 assert.deepEqual(f.errors[0][1],{timedOut:true})
 release({ok:true,status:202,body:{cancel:async()=>{cancelled=true}}})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(cancelled,true)
 assert.equal(f.events.length,1)
})

test('an accepted mail receipt releases the unused body without waiting for it',async t=>{
 let cancelled=false
 const f=stub(t,()=>({ok:true,status:202,body:{cancel:()=>{cancelled=true;return new Promise(()=>{})}}}))
 assert.equal(await sendSecurityLoginEmail(event),true)
 assert.equal(cancelled,true)
 assert.equal(f.events.length,1)
 assert.deepEqual(f.errors,[])
})
