export function memoryDB(){
 const dbs=new Map()
 return {open(name){
  const request={}
  queueMicrotask(()=>{
   const fresh=!dbs.has(name)
   if(fresh)dbs.set(name,new Map())
   const stores=dbs.get(name)
   request.result={
    objectStoreNames:{contains:k=>stores.has(k)},
    createObjectStore(k,{keyPath}){stores.set(k,{keyPath,data:new Map()})},
    transaction(k){
     const {keyPath,data}=stores.get(k), tx={}
     const req=fn=>{
      const r=new EventTarget()
      queueMicrotask(()=>{r.result=fn();r.onsuccess?.();r.dispatchEvent(new Event('success'))})
      return r
     }
     tx.objectStore=()=>({
      get:id=>req(()=>structuredClone(data.get(id))),
      getAll:()=>req(()=>structuredClone([...data.values()])),
      put:row=>req(()=>data.set(row[keyPath],structuredClone(row))),
      delete:id=>req(()=>data.delete(id)),
     })
     setImmediate(()=>tx.oncomplete?.())
     return tx
    },
    close(){},
   }
   if(fresh)request.onupgradeneeded?.()
   request.onsuccess?.()
  })
  return request
 }}
}
