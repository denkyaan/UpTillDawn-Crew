import {supabase} from "./supabase"
import {withReadBudget} from "./request-budget"
import {confirmedChatReaders,type ChatReader} from "../../../lib/chat-reader-receipts"
export type {ChatReader}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function loadMessageReaders(messageId:string,signal:AbortSignal):Promise<ChatReader[]>{
 if(!UUID.test(messageId))throw new Error("invalid_message_id")
 // Existing security-definer function checks signed auth.uid() AND live
 // upt_can_read_channel. No unauthenticated Worker or privileged key.
 const {data,error}=await withReadBudget(signal,()=>
  Promise.resolve(supabase().rpc("upt_chat_message_readers",{p_message:messageId}).abortSignal(signal))
 )
 return confirmedChatReaders(data,error).map(row=>({...row,full_name:row.full_name.slice(0,120)}))
}
