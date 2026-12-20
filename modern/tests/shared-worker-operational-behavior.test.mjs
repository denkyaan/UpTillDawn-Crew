// The Worker also imports these tracked modules directly. Run the same
// dependency-free behavioral fixtures in the isolated Worker suite so parser
// and workflow assertions remain identical between runtimes.
import '../../tests/facebook-event-import.test.mjs'
import '../../tests/guestlist-delimited.test.mjs'
import '../../tests/work-hours-export-shifts.test.mjs'
import '../../tests/work-attachment-confirmation.test.mjs'
import '../../tests/event-member-receipt.test.mjs'
