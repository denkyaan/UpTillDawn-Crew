// The AppLayout carries both menu implementations; use the visible exact
// category, not DOM order or a timer. Scope the change to roles navigation.
export function roleMenuTarget({key,expanded,pressed}={}){
 if(typeof key!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(key)||key==='home')return null
 if(expanded==='true'||expanded==='false')return {key,attribute:'aria-expanded',value:expanded==='true'?'false':'true'}
 if(pressed==='true'||pressed==='false')return {key,attribute:'aria-pressed',value:'true'}
 return null
}

export function visibleRoleMenuReady({key,attribute,value}){
 const visible=e=>{
  const r=e?.getBoundingClientRect()
  if(!r||!r.width||!r.height)return false
  const style=getComputedStyle(e)
  return style.display!=='none'&&style.visibility!=='hidden'
 }
 const button=Array.from(document.querySelectorAll('button[data-role-category]')).find(e=>e.dataset.roleCategory===key&&visible(e))
 if(!button||button.getAttribute(attribute)!==value)return false
 if(attribute==='aria-expanded'&&value==='true'){
  const id=button.getAttribute('aria-controls')
  return Boolean(id&&visible(document.getElementById(id)))
 }
 return true
}

export async function readRoleMenuTarget(control){
 return roleMenuTarget(await control.evaluate(e=>({
  key:e.getAttribute('data-role-category'),
  expanded:e.getAttribute('aria-expanded'),pressed:e.getAttribute('aria-pressed')
 })))
}
