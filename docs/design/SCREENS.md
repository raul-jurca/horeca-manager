# Screen index

Every screen in the design canvas: who it is for, on which device, at which route, and which spec covers it.
Read this before building or changing a page, then open the screen's source in `screens/`.

- Canvas (private to the product owner): https://claude.ai/artifact/EZcXoqd64y7E53wg6FKMXs
- Last synced: 2026-12-25 · canvas version `1798150295-7907` · 47 screens
- This file and `screens/` are a synced copy of the canvas. Do not edit them by hand.

## How to read it

- **Role**: who uses the screen. Staff roles are waiter, host, kitchen and bar staff, and manager; guests and visitors are not signed in.
- **Route**: the route named by a spec, or the one already in `apps/web/app`. `—` means no spec has named a route yet; do not invent one.
- **Spec**: the spec that covers the screen (`003a` is the first pull request of spec 003). `phase N` means the roadmap has it but the spec is not written. `none` means nothing in `docs/specs/` or `docs/ROADMAP.md` covers it.
- **Status**: `designed` is a static design in the agreed look. `prototype` is an interactive exploration the product owner has not approved; never build it unless an approved spec asks for it.
- **Source**: the file in `screens/`. It is a design reference, not code: markup with inline styles inside `<x-dc>`; `{{name}}` values, `<sc-for>` lists and `<sc-if>` branches are filled by the script at the end of the file. The copy on the screens is the Romanian UI text. The files do not render on their own.

## Where the design and the specs differ

Specs 002 and 003 were written against `docs/design/README.md`. The canvas has moved on since: tables are drawn as rings instead of tiles, the prototypes add square tables and a floor-plan builder, and several screens have no spec. Each difference is a question for the product owner. If you meet one while building, stop and report it to your caller.

## Ospătar

Staff screens on a tablet: waiters, hosts, kitchen and bar.

| # | Screen | Role | Device | Route | Spec | Status | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | Login | all staff | tablet | `/r/[tenant]/login` | 001 | designed | `screens/Login.dc.html` | Sign in; demo logins. |
| 02 | Mese · Grilă (Varianta D) | waiter | tablet | `/r/[tenant]/pos` | 003a | designed | `screens/D-Inele-sus.dc.html` | Table map as a grid. Spec 003 describes one positioned view of tiles, without a Grid / Map / 3D switch. |
| 03 | Mese · Hartă | waiter | tablet | `/r/[tenant]/pos` | 003a | designed | `screens/MeseHarta.dc.html` | Table map by position (`pos_x`, `pos_y`). |
| 03b | Mese · Hartă 3D | waiter | tablet | `/r/[tenant]/pos` | none | prototype | `screens/Mese3D.dc.html` | 3D view of the same map. |
| 03c | Mese · Aranjează: unește și desparte | waiter, manager | tablet | — | none | prototype | `screens/MeseAranjeaza.dc.html` | Join and split tables. Spec 003 lists merging tables as out of scope. |
| 04 | Comandă · Adaugă produse | waiter | tablet | `/r/[tenant]/pos/tables/[tableId]` | 003a | designed | `screens/Produse.dc.html` | Order screen: add items, send to the kitchen. |
| 05 | Nota și încasare | waiter | tablet | `/r/[tenant]/pos/tables/[tableId]/bill` | 003c | designed | `screens/Nota.dc.html` | Bill, split by person, payment. |
| 06 | Comenzi | waiter | tablet | — | none | designed | `screens/Comenzi.dc.html` | List of open orders. Not among spec 003's screens (003c has today's closed orders). |
| 07 | Bucătărie | kitchen and bar staff | tablet | `/r/[tenant]/pos/kitchen`, `/r/[tenant]/pos/bar` | 003b | designed | `screens/Bucatarie.dc.html` | Station display. |
| 08 | Rezervări | waiter, host | tablet | — | phase 4 | designed | `screens/Rezervari.dc.html` | The day's reservations: confirm, refuse, assign a table. |
| 09 | Coadă | host, waiter | tablet | — | phase 5 | designed | `screens/Coada.dc.html` | Queue at the door; add walk-ins. |
| 10 | De rezolvat | waiter | tablet | — | none | designed | `screens/Solicitari.dc.html` | Inbox "De rezolvat": guest requests from the table QR and orders ready at the pass. |

## Manager

The admin area, behind password re-auth.

| # | Screen | Role | Device | Route | Spec | Status | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 11 | Admin · Acces cu parolă | manager | tablet | `/r/[tenant]/manage` | phase 6 | designed | `screens/AdminAcces.dc.html` | Password re-auth gate. |
| 12 | Admin · Panou | manager | tablet | `/r/[tenant]/manage` | phase 6 | designed | `screens/AdminPanou.dc.html` | Today's numbers. |
| 13 | Admin · Meniu | manager | tablet | — | phase 6 | designed | `screens/AdminMeniu.dc.html` | Menu admin. |
| 13b | Admin · Meniul de pe pagina publică | manager | tablet | — | none | designed, interactive | `screens/AdminMeniuPublic.dc.html` | Picks the dishes shown in the "Din meniu" section of the restaurant's public page (at most four), their order, the section title and whether the section shows. The public page in spec 002 has no such section, and design review 2026-12-24 (S12) fills it from the Recommended star instead. |
| 14 | Admin · Mese și QR | manager | tablet | — | phase 6 | designed | `screens/AdminMese.dc.html` | Tables and their QR codes. `/manage/qr` from spec 002 has only the menu QR. |
| 14b | Admin · Spațiu și mese: constructor | manager | tablet | — | none | prototype | `screens/AdminSpatiu.dc.html` | Floor-plan builder: floors and terraces, table shape (round or square), bar, walls, entrance. Would replace screen 14. |
| 15 | Admin · Personal | manager | tablet | — | phase 6 | designed | `screens/AdminPersonal.dc.html` | Staff accounts and roles. |

## Public

What guests and visitors see, plus the queue screen for a TV.

| # | Screen | Role | Device | Route | Spec | Status | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | Landing · Aplicație | visitor | web page | `/` | 001 | designed | `screens/LandingApp.dc.html` | Platform landing page with the demo logins. |
| 17 | Landing · Restaurant | guest | web page | `/r/[tenant]` | 002 | designed | `screens/LandingRestaurant.dc.html` | The restaurant's public page. |
| 18 | Client · Meniu QR | guest at a table | phone | `/r/[tenant]/menu` | 002 | designed | `screens/Meniu.dc.html` | QR menu. |
| 19 | Client · La masă | guest at a table | phone | — | none | designed, interactive | `screens/LaMasa.dc.html` | Call the waiter, ask for the bill, ask for extras. |
| 20 | Client · Rezervare | guest | phone | — | phase 4 | designed | `screens/Rezervare.dc.html` | Book a table. |
| 21 | Client · Rezervare confirmată | guest | phone | — | phase 4 | designed | `screens/RezervareOk.dc.html` | Booking confirmed. |
| 22 | Client · Intră la coadă | guest | phone | — | phase 5 | designed | `screens/CoadaIntra.dc.html` | Join the queue. |
| 23 | Client · Coadă live | guest | phone | — | phase 5 | designed | `screens/CoadaLive.dc.html` | Live position and wait. |
| 24 | Coadă · Ecran public | public screen at the entrance | TV | — | phase 5 | designed | `screens/CoadaEcran.dc.html` | Queue screen for a TV. |
| 25 | Landing · Aplicație (telefon) | visitor | phone | `/` | 001 | designed | `screens/M-LandingApp.dc.html` | Phone version of `LandingApp.dc.html`. |
| 26 | Landing · Restaurant (telefon) | guest | phone | `/r/[tenant]` | 002 | designed | `screens/M-LandingRestaurant.dc.html` | Phone version of `LandingRestaurant.dc.html`. |

## Mobil

Phone versions of the staff and manager screens.

| # | Screen | Role | Device | Route | Spec | Status | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | Login | all staff | phone | `/r/[tenant]/login` | 001 | designed | `screens/M-Login.dc.html` | Phone version of `Login.dc.html`. |
| M02 | Mese · Grilă | waiter | phone | `/r/[tenant]/pos` | 003a | designed | `screens/M-Mese.dc.html` | Phone version of `D-Inele-sus.dc.html`. |
| M03 | Mese · Hartă | waiter | phone | `/r/[tenant]/pos` | 003a | designed | `screens/M-MeseHarta.dc.html` | Phone version of `MeseHarta.dc.html`. |
| M04 | Comanda mesei | waiter | phone | `/r/[tenant]/pos/tables/[tableId]` | 003a | designed | `screens/M-Comanda.dc.html` | A table's order on a phone. |
| M05 | Adaugă produse | waiter | phone | `/r/[tenant]/pos/tables/[tableId]` | 003a | designed | `screens/M-Produse.dc.html` | Phone version of `Produse.dc.html`. |
| M06 | Nota | waiter | phone | `/r/[tenant]/pos/tables/[tableId]/bill` | 003c | designed | `screens/M-Nota.dc.html` | Phone version of `Nota.dc.html`. |
| M07 | Comenzi | waiter | phone | — | none | designed | `screens/M-Comenzi.dc.html` | Phone version of `Comenzi.dc.html`. |
| M08 | Bucătărie | kitchen and bar staff | phone | `/r/[tenant]/pos/kitchen`, `/r/[tenant]/pos/bar` | 003b | designed | `screens/M-Bucatarie.dc.html` | Phone version of `Bucatarie.dc.html`. |
| M09 | Rezervări | waiter, host | phone | — | phase 4 | designed | `screens/M-Rezervari.dc.html` | Phone version of `Rezervari.dc.html`. |
| M10 | Coadă | host, waiter | phone | — | phase 5 | designed | `screens/M-Coada.dc.html` | Phone version of `Coada.dc.html`. |
| M11 | De rezolvat | waiter | phone | — | none | designed | `screens/M-Solicitari.dc.html` | Phone version of `Solicitari.dc.html`. |
| M12 | Mai mult | waiter | phone | — | none | designed | `screens/M-MaiMult.dc.html` | The "More" tab of the phone navigation: kitchen, requests, admin, queue screen, sign out. |
| M13 | Admin · Acces cu parolă | manager | phone | `/r/[tenant]/manage` | phase 6 | designed | `screens/M-AdminAcces.dc.html` | Phone version of `AdminAcces.dc.html`. |
| M14 | Admin · Panou | manager | phone | `/r/[tenant]/manage` | phase 6 | designed | `screens/M-AdminPanou.dc.html` | Phone version of `AdminPanou.dc.html`. |
| M15 | Admin · Meniu | manager | phone | — | phase 6 | designed | `screens/M-AdminMeniu.dc.html` | Phone version of `AdminMeniu.dc.html`. |
| M16 | Admin · Mese și QR | manager | phone | — | phase 6 | designed | `screens/M-AdminMese.dc.html` | Phone version of `AdminMese.dc.html`. |
| M17 | Admin · Personal | manager | phone | — | phase 6 | designed | `screens/M-AdminPersonal.dc.html` | Phone version of `AdminPersonal.dc.html`. |

## Screens no spec covers

These need a product owner decision and a spec before anyone builds them.

- 03b Mese · Hartă 3D (`screens/Mese3D.dc.html`, prototype): 3D view of the same map.
- 03c Mese · Aranjează: unește și desparte (`screens/MeseAranjeaza.dc.html`, prototype): Join and split tables. Spec 003 lists merging tables as out of scope.
- 06 Comenzi (`screens/Comenzi.dc.html`, designed): List of open orders. Not among spec 003's screens (003c has today's closed orders).
- 10 De rezolvat (`screens/Solicitari.dc.html`, designed): Inbox "De rezolvat": guest requests from the table QR and orders ready at the pass.
- 13b Admin · Meniul de pe pagina publică (`screens/AdminMeniuPublic.dc.html`, designed): Picks the dishes shown in the "Din meniu" section of the restaurant's public page (at most four), their order, the section title and whether the section shows. The public page in spec 002 has no such section, and design review 2026-12-24 (S12) fills it from the Recommended star instead.
- 14b Admin · Spațiu și mese: constructor (`screens/AdminSpatiu.dc.html`, prototype): Floor-plan builder: floors and terraces, table shape (round or square), bar, walls, entrance. Would replace screen 14.
- 19 Client · La masă (`screens/LaMasa.dc.html`, designed): Call the waiter, ask for the bill, ask for extras.
- M07 Comenzi (`screens/M-Comenzi.dc.html`, designed): Phone version of `Comenzi.dc.html`.
- M11 De rezolvat (`screens/M-Solicitari.dc.html`, designed): Phone version of `Solicitari.dc.html`.
- M12 Mai mult (`screens/M-MaiMult.dc.html`, designed): The "More" tab of the phone navigation: kitchen, requests, admin, queue screen, sign out.
