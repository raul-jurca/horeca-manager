# 0007. POS table shapes and map elements

- Status: Accepted
- Date: 2026-12-25

## Context

The POS draws each room the way it looks: square and rectangular tables, a bar with
stools, walls and an entrance. A waiter must recognise the room on a 10" tablet. Stools
take orders like tables. The room editor (phase 9) will write the layout later, so
phase 3 must not open a write path for it.

## Decision

- An area has a canvas size in grid units: `grid_width` and `grid_height`, 4 to 200.
- A table has a `shape` (`square`, `rectangle` or `stool`), a `width` and `height` in
  grid units, and a position (`pos_x`, `pos_y`). A square has equal sides. A stool is
  1 by 1 with one seat. The database checks these rules.
- A stool is a `dining_tables` row. It holds one open order like any table, with the
  same states.
- The bar, walls and entrance are `map_elements` rows, with a kind, a position, a size
  and an optional label. They cannot hold orders. Clients can only read them.
- Phase 3 has no client write grant for the new columns or for `map_elements`. Only the
  seed and migrations write them.
- The geometry is pure code (`apps/web/lib/domain/map-geometry.ts`). A grid unit is never
  drawn below 44 px. A room that does not fit pans instead of shrinking. Every touch
  target is at least 44 px.
- Whether a table or element fits inside its canvas, and whether two tables overlap, is
  checked by pgTAP and by the Vitest seed test. A check constraint cannot see other rows.

## Alternatives considered

- **A JSON layout column on `areas`.** One write would replace the whole room, and SQL
  could not check each table. Rows keep the rules in the database and under RLS. Rejected.
- **Pixel positions.** The room would not scale to other screens, and the 44 px rule
  could not be enforced. Grid units keep the rule. Rejected.
- **Stools as map elements.** A stool must hold an order and show a state, so it needs
  the same row as a table. Rejected.
- **Round tables and rotation now.** Out of scope for phase 3 (design review Q8). A new
  shape needs a migration that widens the check.

## Consequences

- A new shape or element kind needs a migration, a changed check constraint and a pgTAP
  test.
- The seed must fit its canvas. pgTAP and the Vitest seed test check it. The phase 9
  editor must enforce the same rules on save, because the database cannot.
- The fit rule depends on the viewport measured in `map-geometry.ts`. When the top bar or
  the page layout changes, measure it again and run the seed test.
- Stools are table rows, so table counts and table lists include them.
