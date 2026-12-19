// The artist-booking table restricts status to these four values.
// An unknown status is a failed read, not an editable booking.
export const isBookingNotesStatus=(value:unknown):value is 'enquiry'|'negotiating'|'confirmed'|'cancelled'=>
 value==='enquiry'||value==='negotiating'||value==='confirmed'||value==='cancelled'
