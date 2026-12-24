# Roadmap change 2026-12-24: English UI now, multi-language as the last phase

Author: product owner (owner decision Q1, drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-24)
Source: design review `docs/design/reviews/2026-12-24.md`, question Q1 and the owner's answer

## Decision

- The app's default language is **English**. Every phase builds its UI in English from now on.
  Demo data (restaurant names, dishes, addresses) stays Romanian.
- A new final phase adds multi-language support.
  - English stays the default, and Romanian, Spanish and German are added.
  - Each signed-in user picks a display language, which is saved in their user settings.
  - Guests get their browser's language when it is supported, otherwise English. There is
    no per-restaurant language setting.

## Changes to `docs/ROADMAP.md`

1. Add a row:

   | Phase | Spec | Scope |
   | --- | --- | --- |
   | 8 | `008-i18n.md` | Multi-language UI: English (default), Romanian, Spanish, German; per-user display language in user settings; guests get their browser's language when supported, otherwise English |

2. Add this rule under the table:

   > **Phase 8 (multi-language) is always the last phase. Any phase or feature added
   > later goes before it.**

3. The other line changes already planned with 003a part 2 still apply. The phase 3 line
   drops "POS UI is human-owned". The merge wording becomes "merged by the tech lead
   once CI is green and the required reviews have passed; the product owner may also
   merge".

## Convention from now on (to keep phase 8 small)

- Every feature keeps its user-facing strings in one module per feature, for example
  `apps/web/lib/copy/pos.ts`, exported as plain constants or small functions. Components
  import from there and never inline the text.
- Dates, times, numbers and money are formatted only through the helpers in
  `apps/web/lib/format/`, which take a locale argument.
  - **Dates and times:** an English locale with a 24-hour clock (`en-GB`) for now, so no
    Romanian weekday or month names appear in the English UI.
  - **Money:** keeps spec 002's settled format, "42,00 lei".
  - This mix is deliberate. Phase 8 makes both depend on the user's language. Note for
    phase 8: `formatMoney` turns "RON" into "lei" with a regex that only matches
    `ro-RO` output.
- Code review checks this for new screens from 003a part 2 onward. Screens built before
  then move over in phase 8.

This adds no new dependency now. Phase 8 picks the i18n library.

## Open questions

- None blocking.
