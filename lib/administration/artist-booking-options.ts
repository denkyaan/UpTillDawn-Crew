import type {SupabaseClient} from '@supabase/supabase-js'
import type {Database} from '../../types/crew-database.ts'
import {readCompleteRowPages} from '../complete-row-pages.ts'

type BookingOption={id:string;name:string}
type BookingOptionResult={data:BookingOption[]|null;error:boolean}

export async function readArtistBookingOptions(
 db:Pick<SupabaseClient<Database>,'from'>, kind:'event'|'agency',
):Promise<BookingOptionResult>{
 try{
  const data=await readCompleteRowPages((from,to)=>kind==='event'
   ?db.from('events').select('id,name',{count:'exact'}).order('start_at',{ascending:false}).order('id').range(from,to)
   :db.from('admin_counterparties').select('id,name',{count:'exact'}).in('kind',['supplier','both']).order('name').order('id').range(from,to),
  row=>row?.id,'artist_booking_options_unavailable')
  return {data:data.map(row=>({id:row.id,name:row.name?.trim()?row.name:row.id})),error:false}
 }catch{return {data:null,error:true}}
}
