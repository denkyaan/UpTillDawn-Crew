import {readStrictJson} from '../strict-json-body.ts'

// One UTF-16 code unit can take six bytes in escaped JSON; the route schemas
// independently enforce text length after decoding, including the draft receipt.
const bookingPayloadBytes={proposal:256+6*(5_000+1_000),save:256+6*(5_000+5_000)} as const

export function readBookingNotesPayload(request:Request,kind:keyof typeof bookingPayloadBytes){
 return readStrictJson(request,bookingPayloadBytes[kind],{signal:request.signal,timeoutMs:3500})
}
