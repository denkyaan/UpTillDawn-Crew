import {supabase} from "./supabase"

export type TaskRow={id:string;status:string;confirmed_at:string|null;tasks:{id:string;title:string;description:string|null;event_id:string|null}|null}
export type ChatRow={id:string;name:string;kind:string}

// The browser sends the signed user's token DIRECTLY to Supabase PostgREST.
// Avoid duplicate read proxies on the Worker; the existing RLS policies apply.
// Each call has a bounded result count and is cancelled when changing routes.
export async function loadTasks(uid:string,signal:AbortSignal):Promise<TaskRow[]>{
 const {data,error}=await supabase().from("task_assignments")
  .select("id,status,confirmed_at,tasks(id,title,description,event_id)")
  .eq("user_id",uid).order("created_at",{ascending:false})
  .limit(100).abortSignal(signal)
 if(error)throw new Error("tasks_unavailable")
 return (data||[]) as unknown as TaskRow[]
}
export async function loadChatList(signal:AbortSignal):Promise<ChatRow[]>{
 const {data,error}=await supabase().from("chat_channels")
  .select("id,name,kind").order("name")
  .limit(60).abortSignal(signal)
 if(error)throw new Error("chat_unavailable")
 return (data||[]) as ChatRow[]
}
