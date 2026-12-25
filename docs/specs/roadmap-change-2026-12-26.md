# Roadmap change 2026-12-26: automatic erasure of guest contact data (spec 007 scope)

Author: tech lead, from the product owner's request of 2026-12-26 · Status: owner scope, defaults confirmed 2026-12-26, to be
written into spec 007 (phase 11, launch preparation) when it is drafted

The owner asked for this directly and through the owner's agent. Phase 9b continues and is not
interrupted. This note records the scope so spec 007 carries it; it is not built before phase 11.

## Why

Bookings and queue entries hold guest personal data: name, phone and email. The platform should
keep it only as long as the visit needs it, so the database stays small and no personal data is
kept after the visit (GDPR data minimisation and storage limitation).

## Scope added to spec 007

1. **Bookings.** The guest's email, phone and, by default, name (kept as initials) are erased
   automatically:
   - 24 hours after the booking's end;
   - or 24 hours after it is cancelled, declined or marked no-show.
2. **Queue.** The optional phone and the name are erased 24 hours after the entry ends (seated,
   left, removed or expired).
3. **What stays.** The row stays, anonymous, for the stats and the activity feed: time, party
   size, table, status and source.
4. **Guest links.** Once a booking is erased, its private link and `.ics` stop working and show
   "This booking has ended".
5. **Notification outbox.** The recipient address and the rendered body are dropped once a
   message is sent or has failed for good, and when its booking or entry is erased.
6. **How it runs.**
   - In the nightly job, together with the 12-month activity-log pruning.
   - Idempotent.
   - Audited as a count of the rows erased; no personal data in the audit.
7. **Tests (pgTAP).**
   - A booking 25 hours after its end is erased; one 23 hours after its end is not.
   - A cancelled booking, and a no-show booking.
   - A queue entry.
8. **Terms and privacy pages** (the legal pages already in spec 007) state:
   - what is collected when a guest books or joins the queue;
   - why: to confirm the visit and contact the guest about it;
   - that it is erased automatically 24 hours after the visit;
   - that backups keep it until they expire, naming the hosting provider's backup window (filled
     in at deploy, phase 15);
   - that the restaurant is the controller and the platform the processor;
   - how to ask for earlier deletion.

## Owner choices (confirmed 2026-12-26)

- **Timing:** 24 hours after the visit ends, or after a cancel, decline or no-show.
- **Name:** erased too, keeping only the initials. The queue follows the same rule.

No questions are open.
