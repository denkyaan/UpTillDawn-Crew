type Job={key:string;run:(signal:AbortSignal)=>Promise<string>;done:(value:string)=>void}
const limit=160
const failureCooldownMs=30_000

export function chatTranslationKey(scope:string,locale:string,id:string,body:string){
  return JSON.stringify([scope,locale,id,body])
}

export function rememberChatTranslation<V>(previous:Record<string,V>,key:string,value:V):Record<string,V>{
  const next={...previous}
  delete next[key]
  next[key]=value
  const keys=Object.keys(next)
  if(keys.length>limit)delete next[keys[0]]
  return next
}

export function createChatTranslationQueue(now=Date.now,timeoutMs=12_000){
  const successes=new Map<string,string>()
  const failures=new Map<string,number>()
  let queued:Job[]=[]
  let active:{key:string;result:Promise<string>}|null=null
  let manualPending=false

  function boundedSet<V>(map:Map<string,V>,key:string,value:V){
    map.delete(key)
    map.set(key,value)
    const oldest=map.keys().next()
    if(map.size>limit&&!oldest.done)map.delete(oldest.value)
  }
  function execute(job:Job){
    const controller=new AbortController()
    let timer:ReturnType<typeof setTimeout>
    const timeout=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{controller.abort();reject(new Error('CHAT_TRANSLATION_TIMEOUT'))},timeoutMs)
    })
    const result=Promise.race([
      Promise.resolve().then(()=>job.run(controller.signal)),timeout,
    ]).finally(()=>clearTimeout(timer)).then(value=>{
      boundedSet(successes,job.key,value)
      failures.delete(job.key)
      return value
    },error=>{
      boundedSet(failures,job.key,now())
      throw error
    })
    active={key:job.key,result}
    const finish=()=>{active=null;pump()}
    void result.then(finish,finish)
    return result
  }
  function pump(){
    if(active||manualPending)return
    while(queued.length){
      const job=queued.shift()!
      const value=successes.get(job.key)
      if(value!==undefined){job.done(value);continue}
      const failedAt=failures.get(job.key)
      if(failedAt!==undefined&&now()-failedAt<failureCooldownMs)continue
      void execute(job).then(job.done,()=>{})
      break
    }
  }
  return {
    replaceAutomatic(jobs:Job[]){
      queued=jobs.slice(0,20)
      pump()
    },
    async manual(job:Job){
      const value=successes.get(job.key)
      if(value!==undefined)return value
      if(active?.key===job.key)return active.result
      if(manualPending)throw new Error('CHAT_TRANSLATION_BUSY')
      manualPending=true
      try{
        if(active)await active.result.catch(()=>{})
        queued=queued.filter(item=>item.key!==job.key)
        return await execute(job)
      }finally{manualPending=false;pump()}
    },
  }
}
