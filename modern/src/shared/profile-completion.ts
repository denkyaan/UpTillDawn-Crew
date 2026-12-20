/** The audited profile RPC returns one row. If setup is not required, it is
 * complete by definition; don't publish contradictory onboarding state. */
export function confirmedProfileCompletion(value:unknown){
 if(!Array.isArray(value)||value.length!==1)return null
 const state:unknown=value[0]
 if(!state||typeof state!=="object"||!("required" in state)||!("completed" in state)||
  typeof state.required!=="boolean"||typeof state.completed!=="boolean"||
  (!state.required&&!state.completed))return null
 return {required:state.required,completed:state.completed}
}
