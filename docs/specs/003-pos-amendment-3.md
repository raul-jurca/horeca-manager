# Spec 003, amendment 3: table shapes and map elements (003a part 2)

Author: product owner (owner decision Q2, drafted by tech lead) · Status: approved (product owner + tech reviewer agents, 2026-12-24) · Amends `docs/specs/003-pos.md`, AC 5–6, delivered in 003a part 2
Source: design review `docs/design/reviews/2026-12-24.md` Q2 and the owner's answer

## Problem

Real dining rooms are not a grid of identical tiles. Managers place square tables, long
rectangular tables, a bar with stools, walls and an entrance. The POS map must draw each
room the way it really looks, from data, so that a waiter recognises it. The editor that
creates and changes the map belongs to tables admin (spec 006, S13). This amendment covers
the data model and the POS rendering only.

## User stories

- As a **waiter**, I see my room as it is: each table in its own shape and size, the bar
  with its stools, the walls and the entrance. Each table and stool also shows its state.
- As a **manager**, later in phase 6, I draw that room in an editor. The data defined here
  is what the editor saves.

## Acceptance criteria

1. **Area canvas.** Each area has a canvas size in grid units (`grid_width`,
   `grid_height`, each 4–200).
   - The POS map scales the canvas to fit the screen, but a grid unit is never drawn
     smaller than 44 px. When an area does not fit at 44 px per unit, the map pans
     instead of shrinking.
   - Tables never overlap, and each table covers at least one unit. The centres of
     neighbouring tables are therefore always at least 44 px apart at render scale, and
     hit areas never overlap.
   - **The fit rule uses the map viewport, not the whole screen.** The viewport is the
     1280×800 landscape layout minus the top bar, the area tabs and the side panel. T4b
     measures it from the T4 layout; the estimate is about 900×650 px.
   - The seeded areas are sized to fit that viewport at 44 px per unit (about 20×14 units
     or less). Spec 003 AC 5 ("a whole area fits without scrolling on a 10" tablet")
     therefore still holds. On phones, the map pans.
   - A Vitest check uses that viewport to prove three things for every seeded area: it
     fits, a unit is at least 44 px, and no hit areas overlap.
2. **Tables have a shape and a size.** Each table has a `shape`: `square`, `rectangle` or
   `stool`. Each table also has a size in grid units (`width`, `height`) and a position
   (`pos_x`, `pos_y`, the top-left corner).
   - A square has `width` equal to `height`.
   - A stool is 1×1.
   - The POS draws every table from its own data, and no single look is hard-coded.
3. **State on every table.** Every table, stools included, shows its state (spec 003 AC 6:
   Attention, Bill, Seated, Free).
   - It uses the `table-*` token as a ring or outline around the shape, plus a text label
     or an icon.
   - Square and rectangular tables both show their label and seat count. When seated,
     they also show the guest count and the time since seating, scaled to fit
     (spec 003 AC 6).
   - Stools show only their label and the state icon. Their other details are in the
     side panel.
   - Every table is still a touch target of at least 44 px. Stools get a hit area of at
     least 44 px, even if they are drawn smaller.
4. **Map elements.** Each area can have map elements of kind `bar`, `wall` or `entrance`,
   each with a position, a size, and an optional label (for example "Bar" or "Entrance").
   - Elements are drawn under the tables and use neutral tokens only.
   - Elements are not interactive.
   - The bar counter is an element, and its stools are tables placed next to it.
5. **Stools hold orders.** A stool takes an order exactly like a table: one open order per
   stool, with the same order screen, the same bill flow and the same states. A stool is
   a `dining_tables` row with shape `stool` and 1 seat, placed along the bar. The bar,
   the walls and the entrance cannot hold orders.
6. **Seed.** Each tenant's seed shows every kind:
   - at least one square and one rectangular table;
   - a bar element with 4–6 stools;
   - walls along the room;
   - an entrance.
   The "E2E" area keeps its four squares and gets one stool (`E2E-S1`) for the stool
   test. Existing tables keep their ids and labels, and get shapes and sizes that match
   the room.
7. **No editor in phase 3.** Writes to `width`, `height`, `shape` and the map elements
   come with tables admin in phase 6 (S13). Phase 3 has no write function or grant for
   them. Only the seed and migrations write them.
8. **Security and tests.**
   - `map_elements` has `tenant_id`, RLS, read access for members only, and no client
     writes. `select` is granted to `authenticated` only, never to `anon`. It has
     `unique (tenant_id, id)`, composite foreign keys to `areas`, and checks that
     positions are at least 0 and sizes are 1–200.
   - The new `areas` and `dining_tables` columns get no update grants.
   - `diningTableSchema` (`satisfies Row`) is updated together with `pnpm db:types`.
   - The table count in pgTAP `001` goes up by 1.
   - Whether elements and tables fit inside their area's canvas is checked by a seed or
     pgTAP assertion in phase 3. A check constraint cannot do it, and the phase 6
     editor will enforce it.
   - pgTAP proves cross-tenant isolation, that writes fail with `42501`, and that the
     shape and size checks hold.
   - Vitest covers the pure geometry, which scales grid units to the screen and keeps
     the hit area at least 44 px.
   - Playwright checks that the map draws a square, a rectangle, the bar with stools,
     and the walls and entrance. It also checks that a stool can be opened, ordered on
     and sent, on its own E2E-area stool, and that the state ring and label are on
     every table.

## Out of scope

- The editor: drag, resize, rotate, add and delete (spec 006, S13).
- Rotation, round tables, joining tables, and the 3D map (design review Q8 and Q12).

## Data

| Entity | Change | Read | Write |
| --- | --- | --- | --- |
| `areas` | + `grid_width`, `grid_height` (int, 4–200; defaults that fit the current seed) | members | seed or migration (phase 6: owner, manager) |
| `dining_tables` | + `shape` (`square` \| `rectangle` \| `stool`, default `square`), `width`, `height` (int, 1–20, default 2). Square means width = height, and stool means 1×1 (checks). | members | seed or migration (phase 6: owner, manager) |
| `map_elements` | new: `area_id`, `kind` (`bar` \| `wall` \| `entrance`), `pos_x`, `pos_y`, `width`, `height` (grid units), `label` (optional, 1–40) | members | seed or migration (phase 6: owner, manager) |

The POS snapshot loader returns the shapes, sizes, area canvas size and elements. The
Realtime topics do not change, because map data changes only in phase 6.

## Timing

This is part of 003a part 2. It adds a database task (T4a) and a change to T4's map
rendering (T4b). T5 adds the stool and shape checks. The visual hold on the map lifts once
this amendment is approved. If 003a part 2 goes over 50 files, T6's docs move to 003b.

## Open questions

- None blocking.
