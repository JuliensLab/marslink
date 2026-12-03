import { TUNED_PROFILES } from "./paperPlanProfiles.js?v=5.91";
// paperPlan.js — the paper's measurement plan: every simulation the figures and
// tables of the AA paper need, as data the "Measure all" runner executes in
// sequence through the LIVE (sliders) path. One plan item = one measurement SET
// in the archive (baseline config stored once, per-scenario entries store only
// the swept deltas + sized values + metrics).
//
// Derived from doc 7 ("Marslink - Julien 7/8"): Fig 5 (concentric scaling,
// §8.4), Fig 6 (optimized placement, §8.5), Fig 9 (transfer S² series, §9.4),
// Fig 12 (capacity vs total sats + breakevens, §13), Fig 13 (geometry/date
// invariance, §13/G2), Fig 14 (coverage Monte-Carlo, §13), Table 1 (transfer
// scenarios at 10 Gbps), Table 2 (goal summary), §10 junction window law
// (B2 recalibration). Tables 3–5 and Fig 15 are analytic (cost model on the
// measured laws) — no runs needed.
//
// Item shape the runner interprets:
//   id, title, feeds     — provenance (feeds names the figure/table served)
//   family               — "Contoured concentric" | "Contoured transfer"
//   sliders              — RAW slider values / radio labels applied before the
//                          run (the clean baseline; laser tech 7 = ×128 pow2)
//   sens.ringSegs        — ring-axis segments run sequentially into one set
//   sens.rate            — second axis {mode:"inring"|"total", start,end,step}
//   sens.placement       — "current" | {dateRangeDays, samples}
//   sens.flow            — false | {budgetSec}
//   settleMaxSec         — optional live-settle limit for this item (default
//                          600 s; 3× the flow budget, 120–600 s, on flow items).
//                          Set on the items whose fleets are large enough that
//                          an honest converge can take longer.
//   expectedSats         — optional: satellites of the item's heaviest unit,
//                          for the runner's pre-flight. Without it the count
//                          is estimated from family, ring count and rate
//                          (expectedSats() at the end of this file).
//   manual + note        — listed but not runnable by the runner (yet)
//   estMin               — rough serial live-mode duration, for the panel

// Bump when the plan's items, baselines, or semantics change — recorded into
// every measurement set's `run` block so a dataset names the plan that made it.
// v3: execution mode is chosen in the panel (LIVE sliders by default — the
// correctness guarantee: every measurement drives the real sliders and the
// live sim, monitorable in the 3D view); geometry grids run live by stepping
// the main-UI placement sliders per cell.
// v4: baseline pins the fleet cap to 1,000,000 (heavy items — the R→120 fleet
// tail, 10 Gbps transfer rows — exceed the 100k default and silently truncated
// with "too many satellites"); baselines also now derive from FACTORY defaults
// (simUi._factoryDefaults) rather than the runtime-mutated slidersData values.
// v5: b2-junction-recal pins junction rings OFF (manual / 0 / 0) — BASE's auto
// growth absorbs the very saturation knee the item measures, and every growth
// round rebuilds the fleet, stretching live settles. Live-exec rows are also
// now validated at record time (settle + build-freshness + design-drift guards
// in simUi) and archive flagged `measureFailed` instead of passing as clean —
// pre-v5 live sets could contain silently stale rows (rAF-starved hidden tab).
// v6: ADDS the three fig14 probe-grid items (coverage-probe capacity+latency
// distributions × 16 geometry cells for 2-ring transfer / 40-ring transfer /
// concentric R50, all ≈10 Gbps at ×128) — probe items force live exec and the
// runner drives the coverage field per item; rows carry a `coverage` block.
// estMin values recalibrated from the v2 campaign's measured wall times (see
// TIME MODEL below). No semantics changed for the 8 existing items — their v5
// sets remain valid; the version chip will read stale but re-measuring them is
// only needed for their own failed rows.
// v7: MATCHED-CAPACITY RULE (Julien, after the deck's slide-20 mismatch —
// conc R28 @2 Gbps vs transfer @10 Gbps was uncomparable): every head-to-head
// item group compares the three systems at ONE capacity point. The fig13
// geometry grids are now the matched 1 Gbps trio (conc R22 ≈ 1.03 Gbps /
// 2-ring @1 Gbps / NEW 40-ring @1 Gbps — the deck's slide-20 basis and the
// V1 program point); the probe grids stay the matched ≈10 Gbps trio (conc
// R50 ≈ 9.8 / 2-ring / 40-ring — the paper's Table-1/Fig-14 point). The old
// 10 Gbps 2-ring grid survives as b3-grid-tran-10g: its stronger worst-cell
// flow dip (84.5% @10G vs 93% @1G) is the demand-dependent junction
// saturation §13 discusses — a per-family finding, not a head-to-head.
// v8: ADDS v1-ships-conc-1g — concentric R22 ≈1 Gbps coverage-probe item
// (per-ship capacity+latency distributions at the V1 program point, 16
// geometry cells). Feeds §17's ship-service claim (currently an estimate)
// and the concentric companion of Table 1. Earth↔Mars latency at this
// point is already measured by the fig13 matched 1 Gbps grids.
// v9: ADDS ships-conc-10g — the ≈10 Gbps concentric companion (ridge R50 ≈
// 9.8 Gbps, ≈57k sats) of the same probe measurement: Table 1's matched-
// capacity concentric row (ship capacity+latency), 16 geometry cells.
// v10 (after the 2026-11 settle diagnosis): (1) the runner now colors links by
// Capacity on every item that does not solve flow — with the default Flow
// coloring the live pipeline solved max-flow after every links compute, and
// each sizing/verification step of a flow-free item queued behind a solve
// nobody read (the "did not settle within 600s" rows of v2/v3: R50 probe
// cells, the fig9 heavy tail, the R120 fleet point). (2) REMOVED ships-conc-10g:
// it was the same measurement as fig14-probes-conc (R50, 500 probes, 16 cells,
// flow off), which now also feeds the concentric row of the 10 Gbps scenario
// table. (3) ADDED fig14-probes-tran1 / -tran20 / -tran60 so every ring count
// of that table has ship columns from the same 500-probe × 16-geometry field
// (they came from 3,000-probe single-date manual saves at a 0.1 AU link
// range). (4) The maximum link range is now a documented baseline entry, and
// probe rows archive it together with kbps-resolution capacities. (5) The
// simulation clock is pinned to PLAN_EPOCH_ISO before every unit — it used to
// be whatever date the page happened to start on. (6) Optional per-item
// settleMaxSec for the largest fleets.
// v11: ADDS the two flow-solved concentric measurements at the matched 10 Gbps
// point (ridge R50 ≈ 9.8 Gbps): table1-conc-10g (same date as the transfer
// rows of the 10 Gbps scenario table) and b3-grid-conc-10g (16 geometries).
// The scenario table's latency columns were relay-network latency (planetary
// ring to planetary ring); they become Earth↔Mars latency from the flow
// solve, which the concentric row did not have — the R50 probe item measures
// ship service with flow off. The grid gives the concentric range over the
// synodic geometry (its latency follows the light-time floor, so a single
// date near opposition would flatter it next to the geometry-flat transfer
// rows).
// v12: (1) the relay ring count is no longer clamped at the slider's limit of
// 100: a sweep value of 120 used to build 100 rings while the row stayed
// labelled 120 (the "R120" point of fig5-fleet in v11 is a 100-ring fleet).
// Rows now record the ring count counted from the built fleet, keep the value
// asked for beside it, and fail when the two differ. (2) ADDED fig5-ridge-flow:
// the concentric scaling series with the flow solve on. (3) ADDED
// fig9-transfer-r40: the 40-ring transfer series at in-ring rates the
// simulator can settle; fig9-transfer keeps its ring counts 1–20 and no longer
// asks for 40 rings at 500–4000 Mbps (fleets of up to 5×10⁵ satellites).
// (4) Probe rows carry the multi-path rate to each planet beside the single-path
// one. (5) FLEET block: items with `fleet: {ships, terminals}` place a fleet
// (200 and 1,000 ships in flight to Mars: the paper's assumption for 2035 and
// for 2040) on real transfer orbits (the window in flight on the date measured)
// on each settled build. Every ship points one terminal at the nearest relay
// satellite with a free terminal, one ship per free terminal; with `terminals`
// 3 it also keeps two for neighbouring ships, which chains the convoy. Ships
// are served first (the relay network carries nothing else): the block records
// the combined rate of the whole fleet transmitting at once, each ship's own
// link, and one ship transmitting alone through its neighbours. On
// table1-transfer-10g, table1-conc-10g and the new v1-fleet-conc-1g.
// Geometry-grid items cannot carry it (planets pinned by angle would not match
// the ships' orbits). (6) Items may list `dates`: the same build measured at
// several instants instead of the plan epoch (v1-fleet-conc-1g follows its
// fleet at one, three, five and seven months after departure).
// v13: (1) Items may carry `curves`: profiles of the adapted-ring curves applied
// on top of the baseline's default profiles (the reproducibility contract below
// holds: a curve is either its default or an item's override, listed with the
// item). (2) ADDED the five fig5-placement-* items: the ring profiles that the
// optimizer runs of the placement figure tuned at 10, 20, 30 and 40 rings
// (paperPlanProfiles.js), measured next to uniform placement on thirteen dates.
// At the time of those runs the optimizer scored a candidate with the relay
// satellites at one instant (its 4- and 16-geometry modes moved the planets
// only), so the gain it reported was never measured on another arrangement of
// the rings. The relay rings turn at different rates: two neighbouring rings
// shift by one satellite spacing in a few weeks, so each date is a different
// arrangement.
// v14: (1) Items may ask for a snapshot (`snapshot: true`): the row then keeps
// the position of every satellite and the list of links with their capacity,
// for figures drawn from simulator output. (2) A geometry item may list its own
// cells, `placement: { cells: [{ e, m }] }`, besides the 4- and 16-cell grids.
// (3) ADDED the three fig1-systems-* items: the three systems of the 1 Gbps
// comparison (the builds of the fig13 grids), one snapshot each, with Earth
// placed next to the junction of a ring of the transfer pair with the Earth ring.
// (4) ADDED b4-pair-at-node-1g: the pair built with its apsidal line on the node
// of the two orbital planes (the other transfer items use the default direction).
// v15: THE PAIR OF TRANSFER RINGS IS BUILT ON THE NODE. The paper describes the
// pair with its apsidal lines on the line where the two orbital planes cross
// (longitude 49.6°), where each ring meets one planetary ring in its own plane.
// Up to v14 every transfer item used the family's default apsidal direction
// (longitude 0°), so the pair that was measured sat about 50° from that line.
// The 2-ring items now carry PAIR_NODE (apsidal direction 50°, the slider's
// step being 1°): fig13-grid-tran, b3-grid-tran-10g, fig14-probes-tran2 and
// fig1-systems-tran2 are changed in place, and two items are ADDED for the pair
// rows of the items that sweep several ring counts: fig9-transfer-pair (the
// 2-ring series of fig9-transfer) and table1-pair-10g (the 2-ring row of
// table1-transfer-10g, with its fleet block). The 2-ring rows of fig9-transfer
// and table1-transfer-10g stay as measured, on the default direction; the
// paper's tables and figures take the pair from the two new items. Single
// rings and fans keep the default direction (first ring at longitude 0°, the
// others spread evenly). REMOVED b4-pair-at-node-1g, which the changed
// fig13-grid-tran replaces. The fig1-systems-* snapshots move Earth next to the
// new junction (Earth angle 76°: longitude 46°).
// v16: ADDED v1-fleet-conc-windows and v2-fleet-pair-windows: the fleet block
// three months after each of the five Earth→Mars departure windows from 2026
// to 2035. The rings of the pair are transfer orbits: a fleet that leaves
// Earth near the node of the two planes flies along one of them (the window of
// October 2026 does, 13° from the node), a fleet that leaves elsewhere does
// not. One window says little about the pair; five give the spread. The
// concentric item is the reference: rings all around the Sun.
// v17: the simulations asked for by an independent referee read of the paper.
// (1) THE RECOMMENDED SYSTEMS THEMSELVES. The paper recommends a concentric
// system of 1 Gbps and a pair of 1 Tbps at a laser factor of 100. The factor is
// a power of two in the simulator, and capacity is linear in it (item
// f-linearity-conc-* checks that on one build at 64, 128 and 256), so the same
// fleets are built at 128 for 1.28 times the capacity: v1-rec-grid is the
// concentric system with 24 rings over 16 geometries, v2-rec-pair-1t the pair at
// 1.28 Tbps (about 340,000 satellites). (2) THE PAIR AT SCALE: v2-pair-100g-grid,
// the pair at 100 Gbps over 16 geometries, between the 10 Gbps already measured
// and the 1.28 Tbps. (3) CLEARANCE: every transfer item builds its rings tangent
// to the planetary orbits (clearance 0). v2-pair-clearance-1g keeps the rings
// outside the standoff of each planet (7 and 2.3 million km). (4) SUN EXCLUSION
// at 10° and 20° (the baseline is 5°) for the three systems of 1 Gbps over 16
// geometries, and at 0° for reference. (5) SYNODIC CYCLE: v1-rec-dates and
// v2-pair-dates, 13 dates spread over one synodic period, flow solve on.
// (6) The fig1-systems-* snapshots are taken with the flow solve on, so that a
// solver outside the simulator can be checked against them.
// v18 (2026-11-30): two items changed after the first results of v17. (1) The
// pair at 100 Gbps with a clearance of one Hill radius needs one intermediate
// junction ring; v2-pair-100g-grid now measures the tangent pair at the same
// capacity on ONE geometry (it was 16), to tell whether that ring comes from
// the clearance. (2) v2-rec-pair-1t could not work as written: a link is
// capped at the terminal line rate, 100 Gbps by default, and the second system
// asks 320 Gbps of each in-ring link. The item now sets the line rate to the
// 10 Tbps of the cost model (100 channels of 100 Gbps), keeps the rings one
// Hill radius from the planetary orbits, and runs on one geometry.
// v19 (2026-11-30): v2-pair-hill-100g-direct. The junction of a ring that keeps
// a clearance has a ceiling (private/data/current/paperplans/v17/
// make_junction_law.py): with one Hill radius it is about 75 Gbps per ring at
// Earth, so the pair at 100 Gbps (50 Gbps per ring) should close its junctions
// directly, with about 1,600 links per ring at Earth. v2-pair-hill-100g got an
// intermediate junction ring from the automatic sizing; this item switches the
// junction rings off to measure the direct junction. v2-rec-pair-1t stays in
// the plan as a record: it does not settle, its junctions being above their
// ceiling (readings in v17/v2-rec-pair-1t-live-capture.json).
// v20 (2026-11-30): THE TRANSFER RINGS AS DESIGNED. Julien: the rings lie in
// Mars's plane exactly (no junction ring at Mars; the plane step is taken at
// Earth, where a junction ring is smaller) and keep a distance from the
// planetary rings. Every transfer item so far ran at the family defaults
// instead: inclination 50% (each ring at the inclination of its semi-major
// axis) and clearance 0 (tangent). The `design-*` items measure the design as
// intended, to compare with the paper's rows: the pair at 1 and 10 Gbps in
// Mars's plane, tangent and with the clearance, the 40-ring fan at 10 Gbps in
// Mars's plane, tangent and with the clearance, and the pair at 100 Gbps with
// the clearance and the junction rings off (a check of the junction law at a
// third distance). THE CLEARANCE is the one the propulsion sets (Julien,
// 2026-11-30): a passing satellite balances the planet's pull with its
// thruster, so the closest distance is sqrt(GM m / F) = 2.17 million km at
// Earth and 0.71 million km at Mars for one 170 mN thruster on 2 t.
// Also in this version: the nearest-partner search of the junction links no
// longer skips one satellite (simTopology.js, commit a77352a).
// v21 (2026-12-01): v2-design-pair-1t, THE SECOND SYSTEM AS CHOSEN. Julien
// (2026-11-30): the pair, rings in Mars's plane, about 0.6 million km from the
// Earth ring, one junction link per satellite. The junction ceiling goes as
// 1/clearance^3: at 0.6 million km the direct junction passes about 420 Gbps
// per ring at a laser factor of 100, and intermediate junction rings at Earth,
// which take up the plane step, add up to about 40% (private/data/current/
// paperplans/v17/make_distance_trade.py). The item builds that pair at
// 1.28 Tbps (laser factor 128), line rate 10 Tbps, 0.71 million km kept at
// Mars, junction rings sized automatically, on one geometry.
// v22 (2026-12-01): v2-design-pair-1t-direct. The run of v21 gave what the
// junction rule predicts: at 0.6 million km the junctions with the Earth ring
// pass 608 and 590 Gbps of the 645 that each ring carries (rule: 610 and 590),
// and one junction ring at Earth (50,086 satellites) closes them. The item of
// v22 builds the same pair 0.5 million km from the Earth ring with the junction
// rings off: by the rule its junctions close directly with a margin of 25%.
// Flow solve off in both items: at this size (about 400,000 links) the worker
// stops with "Invalid array length" after the links are built, so the row could
// not settle; capacity is that of the routes.
// v23 (2026-12-01): two items asked by Julien. (1) fig-fleet-picture: "we need
// to add an image of this [a swarm in the same window], including the edge
// network the starships create". A fleet item may now ask for the picture of
// the fleet (`fleet.picture`): the positions of the ships, the relay satellite
// each one points its network terminal at, and the links between ships; with
// `snapshot`, the row also keeps every satellite and every link of the
// network. (2) fig5-ridge-flow-dates: "The scaling laws are measured on one
// date. Why can't we measure on several dates?" The builds of the fit of the
// concentric law (20 to 70 rings, flow solve on) on four other dates of the
// synodic period.
// v24 (2026-12-01): fleet-transit-snapshots. Julien: "I want to see a
// distribution of the capacity and latency for individual ships once their
// network is established, over the course of a mars trip (take 10 snapshots
// over the course for example)". The first system with fleets of 200 and of
// 1,000 spacecraft at ten moments of the transit, every 22 days after the
// window of 30 October 2026. A fleet item may set `fleet.sample`: the number of
// spacecraft on which the rate of one spacecraft transmitting alone, through
// the links of the others, is measured (12 by default).
// v25 (2026-12-01): the same trip on the second system. Julien, on the figure
// of v24: "why don't we have any spacecraft with more than 1Mbps? Perhaps we
// need to do this with the second system". The first system carries 1 Gbps in
// all, so 1,000 spacecraft cannot average more than 1 Mbps each. Two items:
// v2-fleet-transit-snapshots, the second system as chosen (0.5 million km from
// the Earth ring, no junction ring, 1.28 Tbps at a laser factor of 128, about
// 339,000 satellites) on the real dates of the trip, and
// v2-fleet-transit-10g, the same rings built for 10 Gbps, a ten-minute check of
// the same measurement before the long run.
// v28 (2026-12-04): the concentric family at 95 and 120 rings with time for the
// flow solve to finish. fig5-ridge-flow gave the solve 120 s and it timed out at
// these two sizes, so the paper showed the routes of the relay rings alone there.
// Julien, on that sentence of the paper: "Can we solve this?", then "re-run".
// Four items: conc-flow-auto-95/120 (as sized by the simulator, like
// fig5-ridge-flow) and conc-flow-planet-95/120 (planetary rings at the first
// estimate, like conc-flow-planet-*), flow budget 3,600 s.
export const PLAN_VERSION = 28;

// TIME MODEL (fitted on the v2 campaign's 103 clean timed rows, 2026-07-30):
// per-scenario settle wall time is LINEAR in fleet size — t ≈ 0.64 ms × sats
// (R² = 0.74; residual spread ×0.35–×13, the tail = extra sizing rounds) — and
// a flow solve adds a family-dependent constant: ≈ +30 s (transfer) / +120 s
// (concentric lattice — denser flow graph). Sat count predicts better than the
// link-count proxy for settles; rows now record `linkCount` so a proper
// link-based flow model can be fitted from v3 data on. estMin per item ≈
// Σ cells × t(expected sats), rounded up.

// REPRODUCIBILITY CONTRACT: before each item the runner pins EVERY
// build-affecting input — all ~120 sliders to their slidersData defaults and
// the five adapted-ring curves to their default profiles — then applies the
// item's family and the overrides below. So each input a set records is either
// (a) a slidersData default (the documented design choice), (b) a BASE/item
// override listed here with its reason, or (c) a per-scenario value derived by
// the sizing pipeline and recorded in the entry's `sized` block. Nothing is
// inherited from whatever the live UI happened to hold.
//
// Shared overrides, each with its reason — DATA, not comments, so the plan
// overview in the UI can show the why next to the what.
// Reference epoch of every plan measurement (PLAN_VERSION 10). The app's clock
// otherwise starts at "the next Earth→Mars departure window + 3 months",
// counted from the day the page is opened — so the same plan, same inputs,
// measured in a different synodic cycle sees a different relay phasing and
// returns different numbers. 2027-01-30 is the clock the v2/v3 campaigns ran
// on (opened July–August 2026); a page opened in November 2026 starts on
// 2029-03-13 instead, where the same concentric R50 inputs measure 9.58 Gbps
// with 56,766 satellites instead of 9.79 Gbps with 56,864. Pinned, the
// November run reproduces the July fleet and capacity exactly. Noon UTC is the midpoint of that day's 24 h compute
// window — the instant link geometry is evaluated at. The runner sets the
// clock to this instant before every unit of every item and records it in
// each set's `run` block.
export const PLAN_EPOCH_ISO = "2027-01-30T12:00:00Z";

// Dates of the fig5-placement-* items (noon UTC, the instant the day's links
// are evaluated at). The first group brackets 2000-01-01 00:00, the instant the
// optimizer's 4- and 16-geometry modes held the relay satellites at; the second
// starts on the plan epoch, where the app clock stood when the optimizer runs
// were made; the third spreads over the following two years.
// Three months after each Earth→Mars departure window from 2026 to 2035
// (departures on 2026-10-30, 2028-12-13, 2031-02-15, 2033-05-02 and
// 2035-06-26, as the simulator finds them). Earth then leaves from
// longitudes about 13°, 31°, 84°, 8° and 44° away from the node line.
export const FLEET_WINDOW_DATES = [
  "2027-01-30T12:00:00Z", "2029-03-13T12:00:00Z", "2031-05-15T12:00:00Z", "2033-08-02T12:00:00Z", "2035-09-26T12:00:00Z",
];

// Thirteen dates spread over one synodic period (780 days) from the plan epoch.
export const SYNODIC_DATES = [
  "2027-01-30T12:00:00Z", "2027-04-05T12:00:00Z", "2027-06-09T12:00:00Z", "2027-08-13T12:00:00Z", "2027-10-17T12:00:00Z",
  "2027-12-21T12:00:00Z", "2028-02-24T12:00:00Z", "2028-04-29T12:00:00Z", "2028-07-03T12:00:00Z", "2028-09-06T12:00:00Z",
  "2028-11-10T12:00:00Z", "2029-01-14T12:00:00Z", "2029-03-20T12:00:00Z",
];

// Four dates of SYNODIC_DATES, a quarter of a synodic period apart, on which the
// concentric sizing law is measured again (the plan epoch is the fifth).
export const LAW_DATES = ["2027-08-13T12:00:00Z", "2028-02-24T12:00:00Z", "2028-09-06T12:00:00Z", "2029-03-20T12:00:00Z"];

// Ten moments of a transit that leaves in the window of 30 October 2026: every 22 days, from day 22 to day 220.
export const TRANSIT_DATES = [
  "2026-11-21T12:00:00Z", "2026-12-13T12:00:00Z", "2027-01-04T12:00:00Z", "2027-01-26T12:00:00Z", "2027-02-17T12:00:00Z",
  "2027-03-11T12:00:00Z", "2027-04-02T12:00:00Z", "2027-04-24T12:00:00Z", "2027-05-16T12:00:00Z", "2027-06-07T12:00:00Z",
];

export const PLACEMENT_DATES = [
  "1999-12-31T12:00:00Z", "2000-01-01T12:00:00Z", "2000-01-04T12:00:00Z", "2000-01-15T12:00:00Z", "2000-03-01T12:00:00Z",
  "2027-01-30T12:00:00Z", "2027-02-02T12:00:00Z", "2027-02-14T12:00:00Z", "2027-03-30T12:00:00Z",
  "2027-07-30T12:00:00Z", "2028-01-30T12:00:00Z", "2028-07-30T12:00:00Z", "2029-03-13T12:00:00Z",
];

// Rows flagged `runner: true` are not slider overrides: they document what the
// runner itself pins (shown in the plan overview alongside the slider rows).
export const BASE_DOC = [
  { key: "simulation date (clock)", runner: true, value: PLAN_EPOCH_ISO, shown: "2027-01-30 12:00 UTC",
    why: "A fixed reference epoch, set before every unit: the app clock otherwise starts from the day the page is opened (next departure window + 3 months), so a plan run in another synodic cycle measured a different relay phasing — the same concentric R50 inputs read 9.79 Gbps / 56,864 satellites on this clock and 9.58 Gbps / 56,766 on the 2029-03-13 clock a November-2026 page load starts with." },
  { key: "display.links-colors", runner: true, value: "per item", shown: "Flow on flow items · Capacity otherwise",
    why: "Flow coloring makes the live pipeline solve max-flow after every links compute, and the worker cannot be interrupted: on flow-free items every sizing and verification step waited for a solve nobody read (the \"did not settle within 600s\" rows of the v2/v3 campaigns)." },
  { key: "laser_technology.improvement-factor", value: 7, shown: "×128 (2^7)",
    why: "The paper's reference laser-technology factor — every quoted capacity is at ×128 and rescales linearly (§7)." },
  { key: "simulation.maxSatCount", value: 6, shown: "1,000,000 (10^6)",
    why: "Fleet cap raised above every item's need (the R→120 fleet tail approaches 3×10⁵ sats; 10 Gbps transfer rows ~10⁵): at the 100k default, heavy items truncate the build (\"too many satellites\") and measure a capped fleet." },
  { key: "simulation.maxDistanceAU", value: 1, shown: "1 AU (the slider default)",
    why: "No artificial range cut-off: capacity already falls as 1/d², so a long link is weak, not forbidden. This is also what a probe's \"connected\" flag depends on — at 0.1 AU (≡ the 0.5 Mbps contour at ×128) the 2-ring transfer field reads 68% connected, at 1 AU 100% with the far probes below 0.5 Mbps — so ship coverage is read from the archived capacity distribution at a stated threshold, never from the flag." },
  { key: "relay_type.planet_sizing", value: "auto", shown: "auto",
    why: "Planet rings must be sized BY the measured relay capacity (§11's sizing rule), not left at manual rates." },
  { key: "simulation.planet-placement", value: "Date", shown: "Date",
    why: "Real ephemeris placement; the grid/date items sweep placement explicitly." },
  { key: "ring_earth.side-extension-degrees-slider", value: 180, shown: "180°",
    why: "Full 360° planetary rings: §11 requires full rings so every relay route can attach around the circumference." },
  { key: "ring_mars.side-extension-degrees-slider", value: 180, shown: "180°",
    why: "Same as the Earth ring — full circumference." },
  { key: "adapted_rings.flow-solver", value: "push-relabel", shown: "push-relabel",
    why: "The only max-flow solver that works for contoured concentric (topology-aware is broken there); one solver across the whole plan keeps flow numbers comparable." },
  { key: "adapted_eccentric_rings.flow-solver", value: "push-relabel", shown: "push-relabel",
    why: "Same solver for the transfer family — comparability." },
  { key: "adapted_rings.auto_route_count", value: "yes", shown: "auto",
    why: "The concentric scaling law is measured on the auto-route ridge (§8.4); the sweet-spot item overrides this to sweep route count manually." },
  { key: "adapted_eccentric_rings.junction-ring-mode", value: "auto", shown: "auto",
    why: "Junction rings grow empirically until each ring's two-route demand is met (§10)." },
];
const BASE = Object.fromEntries(BASE_DOC.filter((d) => !d.runner).map((d) => [d.key, d.value]));

// The pair of transfer rings on the node of the two orbital planes: apsidal
// line of the first ring at longitude 50° (the node is at 49.6°; the slider
// steps by 1°), the second ring 180° from it. See the v15 note above.
const PAIR_NODE = { "adapted_eccentric_rings.argument-of-perihelion": 50 };

// Everything NOT listed in BASE_DOC or an item's own overrides is pinned to its
// slidersData default by the runner — the documented design choice.

export const PAPER_PLAN = [
  {
    id: "conc-sweetspot",
    title: "Concentric sweet spot — route count vs theory optimum",
    feeds: "Eqs (6)–(8) validation: T(N) peaks at N_opt ≈ 15.8·R and the peak matches the closed form — the justification for measuring the scaling law ON the auto-route ridge",
    family: "Contoured concentric",
    sliders: { ...BASE, "adapted_rings.auto_route_count": "no" },
    sens: {
      // Per-segment route sweeps bracket each ring count's predicted optimum
      // (N_opt ≈ 15.8·R): the peak's LOCATION tests Eq (7), its VALUE Eq (8).
      ringSegs: [
        { start: 4, end: 4, step: 1, route: { start: 20, end: 120, step: 20 } },
        { start: 10, end: 10, step: 1, route: { start: 60, end: 280, step: 40 } },
        { start: 20, end: 20, step: 1, route: { start: 120, end: 560, step: 80 } },
        { start: 30, end: 30, step: 1, route: { start: 180, end: 840, step: 120 } },
        { start: 40, end: 40, step: 1, route: { start: 240, end: 1120, step: 160 } },
      ],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 4,
  },
  {
    id: "fig5-ridge",
    title: "Concentric scaling law on the ridge",
    feeds: "Fig 5 (filled), §8.4 exponent, Table 2 G1 — wide ring-count range at the auto-route sweet spot",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 2, end: 10, step: 2 }, { start: 15, end: 30, step: 5 }, { start: 40, end: 60, step: 10 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 3,
  },
  {
    id: "fig5-fleet",
    title: "Concentric total-fleet tail (R→120)",
    feeds: "Fig 5 (hollow), S^1.55 total-fleet exponent",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 70, end: 120, step: 25 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 15,
  },
  {
    id: "fig5-ridge-flow",
    title: "Concentric scaling with the flow solve on (ring counts 10–120)",
    feeds: "Concentric scaling figure and the sizing law: DELIVERED (max-flow) capacity against fleet size, next to the routed capacity of fig5-ridge / fig5-fleet. Above about 60 rings the routes deliver less than the relay rings could carry (92% at 50 rings, 70% at 95): this item measures how much of that the flow solver recovers, which decides the capacity the sizing law is fitted on. Every row also carries the subnetwork-use block.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 10, end: 30, step: 10 }, { start: 40, end: 60, step: 10 }, { start: 70, end: 120, step: 25 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 120 },
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 45,
  },
  {
    id: "fig5-ridge-flow-dates",
    title: "Concentric scaling with the flow solve on, 20 to 70 rings, on four other dates of the synodic period",
    feeds: "The sizing law of the concentric family on other dates. The fit of delivered capacity against relay satellites (20 to 70 rings) was made on 30 January 2027 only (fig5-ridge-flow); these are the same builds on four dates a quarter of a synodic period apart.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    dates: LAW_DATES,
    sens: {
      ringSegs: [{ start: 20, end: 70, step: 10 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 180 },
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 100,
  },
  {
    id: "fleet-transit-snapshots",
    title: "A fleet along its transit on the first system: ten snapshots, rate and latency of the individual spacecraft (200 and 1,000 spacecraft)",
    feeds: "Figure of the fleet along its trip: at ten moments of the transit, the spread over the spacecraft of the rate of their own link, of the rate of one spacecraft transmitting alone through the links of the others, and of the latency to Earth and to Mars; and the rate of the whole fleet.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    // 30 spacecraft per snapshot for the rate of one spacecraft alone: each is a maximum flow through the links of the
    // whole fleet, and 200 of them kept the page busy for more than half an hour on the first snapshot.
    fleet: { ships: [200, 1000], terminals: [1, 3], sample: 30 },
    dates: TRANSIT_DATES,
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 30,
  },
  {
    id: "v2-fleet-transit-10g",
    title: "A fleet along its transit on the rings of the second system built for 10 Gbps: ten snapshots (200 and 1,000 spacecraft)",
    feeds: "Check of v2-fleet-transit-snapshots at a scale that runs in ten minutes: the pair of transfer rings of the second system (Mars's plane, 0.5 and 0.71 million km) sized for 10 Gbps. The distance from a spacecraft to the rings is the same as at full scale; the satellites along the rings are fewer and the network carries 10 Gbps.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100,
      "adapted_eccentric_rings.earth-side-clearance-x": 500000, "adapted_eccentric_rings.mars-side-clearance-x": 710000,
      "adapted_eccentric_rings.junction-ring-mode": "manual", "adapted_eccentric_rings.junction-ring-count": 0, "adapted_eccentric_rings.junction-ring-count-mars": 0 },
    fleet: { ships: [200, 1000], terminals: [1, 3], sample: 30 },
    dates: TRANSIT_DATES,
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 10000, end: 10000, step: 1 }, placement: "current", flow: false },
    estMin: 12,
  },
  {
    id: "v2-fleet-transit-snapshots",
    title: "A fleet along its transit on the second system at full scale (1.28 Tbps, about 339,000 satellites): ten snapshots (200 and 1,000 spacecraft)",
    feeds: "Figure of the fleet along its trip on the second system: the system of v2-design-pair-1t-direct (Mars's plane, 0.5 million km from the Earth ring, no junction ring, line rate 10 Tbps) on the ten real dates of the transit that leaves in the window of 30 October 2026, with the rate of every spacecraft's own link, the rate of one spacecraft transmitting alone through the links of the others (30 spacecraft per date), the latency to Earth and to Mars, and the rate of the whole fleet.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100,
      "adapted_eccentric_rings.earth-side-clearance-x": 500000, "adapted_eccentric_rings.mars-side-clearance-x": 710000, "laser_technology.terminal-line-rate-gbps": 4,
      "adapted_eccentric_rings.junction-ring-mode": "manual", "adapted_eccentric_rings.junction-ring-count": 0, "adapted_eccentric_rings.junction-ring-count-mars": 0 },
    fleet: { ships: [200, 1000], terminals: [1, 3], sample: 30 },
    dates: TRANSIT_DATES,
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1280000, end: 1280000, step: 1 }, placement: "current", flow: false },
    heavy: true,
    settleMaxSec: 7200,
    expectedSats: 345000,
    estMin: 600,
  },
  {
    id: "fig-fleet-picture",
    title: "Picture of a fleet in transit on the first system: the ships, their links to the network and the links between ships (200 and 1,000 spacecraft)",
    feeds: "Figure of a fleet in the same window: the concentric system of 1 Gbps (22 rings) three months after the window of October 2026, with the position of every ship, the relay satellite each ship points at, and the links between ships. The row also keeps every satellite and every link of the network.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    fleet: { ships: [200, 1000], terminals: [1, 3], picture: true },
    snapshot: true,
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 3,
  },
  {
    id: "fig9-transfer",
    title: "Transfer S² series (fixed R × in-ring rate)",
    feeds: "Fig 9, Eq (12) constants, §9.4",
    family: "Contoured transfer",
    sliders: { ...BASE },
    sens: {
      ringSegs: [
        { start: 1, end: 1, step: 1 }, { start: 2, end: 2, step: 1 }, { start: 4, end: 4, step: 1 },
        { start: 10, end: 10, step: 1 }, { start: 20, end: 20, step: 1 },
      ],
      rate: { mode: "inring", start: 500, end: 4000, step: 875 },
      placement: "current",
      flow: false,
    },
    settleMaxSec: 1800, // the high-rate tail reaches ~2×10⁵ satellites
    estMin: 90,
  },
  {
    id: "fig9-transfer-r40",
    title: "Transfer S² series at 40 rings (in-ring rate 100–400 Mbps)",
    feeds: "Transfer scaling figure, 40-ring series. fig9-transfer asks for 500–4000 Mbps per ring at every ring count, which at 40 rings means fleets of 170,000 to 520,000 satellites: above about 230,000 one links computation takes 5 to 7 minutes and a scenario cannot settle. This item measures the same law at 40 rings on fleets of about 80,000 to 160,000 satellites.",
    family: "Contoured transfer",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 40, end: 40, step: 1 }],
      rate: { mode: "inring", start: 100, end: 400, step: 100 },
      placement: "current",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 50,
  },
  // ── fig13: the MATCHED 1 Gbps geometry-grid trio (v7 rule). One capacity
  //    point across all three systems — conc R22 ≈ 1.03 Gbps on the measured
  //    ridge, both transfer grids at 1 Gbps total — so Fig 13 / deck slide 20
  //    compare like for like (latency, delivered fraction AND fleet size).
  {
    id: "fig13-grid-conc",
    title: "Concentric R22 geometry grid ×16 @ ≈1 Gbps (flow ON)",
    feeds: "Fig 13 + §13 G2 + deck slide 20: capacity invariance, latency by geometry group, matched-capacity fleet — measured 2026-07-31: routed 1.029 Gbps invariant, flow 94–108%, 13,054 sats",
    family: "Contoured concentric",
    // Geometry ×16 places the planets by angle, decoupled from any calendar —
    // the date-independence device the paper's Fig 13 is built on. In live
    // exec (the default) the runner steps the MAIN-UI placement sliders
    // (Geometry + Earth/Mars angle offsets) per cell — real sliders, real sim;
    // in worker exec the sens placement axis sweeps the grid in one run.
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "geometry-16",
      flow: { budgetSec: 90 },
    },
    estMin: 15,
  },
  {
    id: "fig13-grid-tran",
    title: "Transfer 2-ring geometry grid ×16 @ 1 Gbps, pair on the node (flow ON)",
    feeds: "Geometry figure, transfer pair + the table of the three systems at 1 Gbps. Pair on the node of the two planes since v15 (before: default direction, 9,601 satellites, routed 1.005 Gbps, flow 93–100%).",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "total", start: 1000, end: 1000, step: 1 },
      placement: "geometry-16",
      flow: { budgetSec: 90 },
    },
    estMin: 8,
  },
  {
    id: "fig13-grid-tran40",
    title: "Transfer 40-ring geometry grid ×16 @ 1 Gbps (flow ON)",
    feeds: "Fig 13 / deck slide 20 third column — measured 2026-07-31: routed 1.046 Gbps invariant, flow 93–100%, 24,823 sats",
    family: "Contoured transfer",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 40, end: 40, step: 1 }],
      rate: { mode: "total", start: 1000, end: 1000, step: 1 },
      placement: "geometry-16",
      flow: { budgetSec: 90 },
    },
    estMin: 12,
  },
  {
    id: "b3-grid-tran-10g",
    title: "Transfer 2-ring geometry grid ×16 @ 10 Gbps, pair on the node (flow ON)",
    feeds: "§13 rotated-geometry junction saturation: the worst-cell delivered fraction is DEMAND-dependent (84.5% in the M0 cells @10 Gbps vs 93% @1 Gbps) — a per-family finding, kept OUT of the matched head-to-head trio",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: { budgetSec: 90 },
    },
    estMin: 15,
  },
  {
    id: "table1-transfer-10g",
    title: "Table 1 rows — transfer at 10 Gbps total (flow ON)",
    feeds: "Table 1, Table 2 G5, Fig 14 configs",
    family: "Contoured transfer",
    sliders: { ...BASE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    sens: {
      ringSegs: [
        { start: 1, end: 1, step: 1 }, { start: 2, end: 2, step: 1 }, { start: 20, end: 20, step: 1 },
        { start: 40, end: 40, step: 1 }, { start: 60, end: 60, step: 1 },
      ],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "current",
      flow: { budgetSec: 120 },
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 20,
  },
  {
    id: "table1-conc-10g",
    title: "10 Gbps scenario table — concentric R50, same date (flow ON)",
    feeds: "10 Gbps scenario table, concentric row: Earth↔Mars best/median latency and delivered flow on the same date as the transfer rows (table1-transfer-10g)",
    family: "Contoured concentric",
    sliders: { ...BASE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    sens: {
      ringSegs: [{ start: 50, end: 50, step: 1 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 120 },
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 4,
  },
  {
    id: "b3-grid-conc-10g",
    title: "Concentric R50 geometry grid ×16 @ ≈10 Gbps (flow ON)",
    feeds: "10 Gbps scenario table, concentric row: range of Earth↔Mars latency and delivered flow over 16 Earth/Mars geometries — the matched-capacity partner of b3-grid-tran-10g",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 50, end: 50, step: 1 }],
      rate: null,
      placement: "geometry-16",
      flow: { budgetSec: 120 },
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 30,
  },
  {
    id: "b2-junction-recal",
    title: "Junction window-law recalibration (single ring × rate)",
    feeds: "§10 J(n) + w(x) recalibration — the raw junction-pair angle arrays (junctionAngles) ride every entry, live and worker alike (runPipeline attaches them too)",
    family: "Contoured transfer",
    // Junction rings OFF: the knee IS the measurement — §10's window law is
    // fitted on the natural (junction-ring-free) planet↔relay window, and
    // BASE's auto growth widens exactly the bottleneck being measured. The
    // relay/junction complex stays the bottleneck; planet rings auto-size to
    // match it (BASE planet_sizing) so supporting capacity sits at/above it.
    sliders: { ...BASE,
      "adapted_eccentric_rings.junction-ring-mode": "manual",
      "adapted_eccentric_rings.junction-ring-count": 0,
      "adapted_eccentric_rings.junction-ring-count-mars": 0,
    },
    sens: {
      ringSegs: [{ start: 1, end: 1, step: 1 }],
      rate: { mode: "inring", start: 500, end: 16000, step: 3875 },
      placement: "current",
      flow: false,
    },
    estMin: 5,
  },
  {
    id: "eq13-planet-law",
    title: "Planetary-ring law N ∝ r·√T (no runs needed)",
    feeds: "Eq (13) / §11 validation",
    manual: true,
    note: "No dedicated sweep: every auto-sized entry in every set archives the sized rate (sized block) with earthSats/marsSats. Fitting N against √T across ALL sets validates Eq (13) over the full capacity range — an analysis step on data the other items already produce.",
  },
  // ── fig14 probe grids: coverage-probe capacity + latency DISTRIBUTIONS per
  //    geometry cell at ≈10 Gbps / ×128 — the three head-to-head scenarios
  //    (2-ring, 40-ring, concentric R50) plus the remaining ring counts of the
  //    10 Gbps scenario table (1, 20, 60 rings), all on the same field.
  //    probes: {count, seed} makes the runner enable + configure the coverage
  //    field for the item and FORCES live exec (the field is measured on the
  //    main thread against the displayed window — worker scenarios never build
  //    it). Every row archives a `coverage` block: per-connected-probe Mbps to
  //    the network and end-to-end to each planet, plus the matching latencies
  //    (500 probes, seed 1 — same cloud for all three scenarios and all cells).
  {
    id: "fig14-probes-tran2",
    title: "Coverage probes ×16 geom — transfer 2 rings @ 10 Gbps, pair on the node",
    feeds: "Fig 14 / Table 1 ship columns / §13 G3 — probe capacity+latency distributions per geometry cell",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: false,
    },
    estMin: 8,
  },
  {
    id: "fig14-probes-tran40",
    title: "Coverage probes ×16 geom — transfer 40 rings @ 10 Gbps",
    feeds: "Fig 14 / Table 1 ship columns / §13 G3 — the many-ring transfer coverage case",
    family: "Contoured transfer",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 40, end: 40, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 18,
  },
  {
    id: "fig14-probes-tran1",
    title: "Coverage probes ×16 geom — transfer 1 ring @ 10 Gbps",
    feeds: "10 Gbps scenario table, ship columns — the single-ring (throughput-and-cost) case on the same probe field as the head-to-head trio",
    family: "Contoured transfer",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 1, end: 1, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: false,
    },
    estMin: 8,
  },
  {
    id: "fig14-probes-tran20",
    title: "Coverage probes ×16 geom — transfer 20 rings @ 10 Gbps",
    feeds: "10 Gbps scenario table, ship columns — the 20-ring coverage fan",
    family: "Contoured transfer",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 20, end: 20, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 14,
  },
  {
    id: "fig14-probes-tran60",
    title: "Coverage probes ×16 geom — transfer 60 rings @ 10 Gbps",
    feeds: "10 Gbps scenario table, ship columns — the 60-ring coverage fan (≈92k satellites)",
    family: "Contoured transfer",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 60, end: 60, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "geometry-16",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 22,
  },
  {
    id: "fig14-probes-conc",
    title: "Coverage probes ×16 geom — concentric R50 (≈10 Gbps)",
    feeds: "Fig 14 / §13 G3 + the concentric row of the 10 Gbps scenario table — concentric coverage and ship service at the matched capacity (ridge: R50 ≈ 9.8 Gbps)",
    family: "Contoured concentric",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 50, end: 50, step: 1 }],
      rate: null,
      placement: "geometry-16",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 14,
  },
  {
    id: "v1-ships-conc-1g",
    title: "V1 ship service — concentric R22 probes ×16 geom (≈1 Gbps)",
    feeds: "§17 V1 ship-service claim (measured, replaces the shared-Mbps estimate) + Table 1 concentric companion: per-ship access capacity and latency distributions at the V1 program point. Earth↔Mars latency at R22 ≈1 Gbps is already covered by fig13-grid-conc.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    probes: { count: 500, seed: 1 },
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "geometry-16",
      flow: false,
    },
    estMin: 8,
  },
  {
    id: "v1-fleet-conc-1g",
    title: "V1 fleet service — concentric R22 along one transit (≈1 Gbps)",
    feeds: "Staged-plan section: service to a fleet in transit at the V1 point. Fleets of 200 and of 1,000 spacecraft on real transfer orbits (the window of 30 October 2026), followed at one, three, five and seven months after departure; each ship with one laser terminal toward the relay network, alone or with two more toward neighbouring ships. Combined rate of the fleet, rate per ship, link distances, latency.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    dates: ["2026-11-30T12:00:00Z", "2027-01-30T12:00:00Z", "2027-03-30T12:00:00Z", "2027-05-30T12:00:00Z"],
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 3,
  },
  // ── The pair on the node, for the items that sweep several ring counts (v15).
  {
    id: "fig9-transfer-pair",
    title: "Transfer S² series for the pair on the node (2 rings × in-ring rate)",
    feeds: "Transfer scaling figure, 2-ring series, and the constant of the law at two rings. Same rates as fig9-transfer, whose own 2-ring series is on the default direction.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "inring", start: 500, end: 4000, step: 875 },
      placement: "current",
      flow: false,
    },
    estMin: 4,
  },
  {
    id: "table1-pair-10g",
    title: "Pair on the node at 10 Gbps total (flow ON), with the fleet block",
    feeds: "Table of the systems sized for 10 Gbps, row of the pair; table of the fleet in transit, row of the pair. Same inputs as the 2-ring row of table1-transfer-10g, which is on the default direction.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "current",
      flow: { budgetSec: 120 },
    },
    estMin: 3,
  },
  // ── Opening figure: the three systems of the 1 Gbps comparison, drawn from a
  //    snapshot of each (positions and links). Same builds as the fig13 grids;
  //    one geometry cell, chosen so that Earth sits next to the place where a
  //    ring of the transfer pair meets the Earth ring (the node of the two
  //    planes, longitude 49.7°; the placement reference is 330°, hence an Earth
  //    angle of 76°: Earth at longitude 46°).
  ...[
    { key: "conc", family: "Contoured concentric", rings: 22, rate: null, what: "concentric, 22 rings" },
    { key: "tran2", family: "Contoured transfer", rings: 2, rate: { mode: "total", start: 1000, end: 1000, step: 1 }, what: "transfer, 2 rings on the node", extra: PAIR_NODE },
    { key: "tran40", family: "Contoured transfer", rings: 40, rate: { mode: "total", start: 1000, end: 1000, step: 1 }, what: "transfer, 40 rings" },
  ].map((v) => ({
    id: `fig1-systems-${v.key}`,
    title: `Opening figure: ${v.what} at 1 Gbps, positions and links`,
    feeds: "Opening figure of the paper (the three systems side by side, whole view and detail next to Earth). The row keeps the position of every satellite and every link.",
    family: v.family,
    sliders: { ...BASE, ...(v.extra || {}) },
    snapshot: true,
    sens: {
      ringSegs: [{ start: v.rings, end: v.rings, step: 1 }],
      rate: v.rate,
      placement: { cells: [{ e: 76, m: 215 }] },
      flow: { budgetSec: 90 },
    },
    estMin: 2,
  })),
  // ── v17: the recommended systems, the pair at scale, clearance, Sun exclusion, synodic cycle.
  ...[6, 8].map((x) => ({
    id: `f-linearity-conc-x${2 ** x}`,
    title: `Linearity in the laser factor: concentric, 24 rings at ×${2 ** x}`,
    feeds: "The statement that capacity is linear in the laser factor, which lets the systems recommended at a factor of 100 be simulated at 128: the same build at 64, 128 (v1-rec-dates, plan date) and 256.",
    family: "Contoured concentric",
    sliders: { ...BASE, "laser_technology.improvement-factor": x },
    sens: { ringSegs: [{ start: 24, end: 24, step: 1 }], rate: null, placement: "current", flow: false },
    estMin: 1,
  })),
  {
    id: "v1-rec-grid",
    title: "First system as recommended: concentric, 24 rings ×16 geometries (flow ON)",
    feeds: "The first system of the staged plan: 1 Gbps at a laser factor of 100 is 1.28 Gbps at 128, about 24 rings. Fleet, delivered capacity and latency over 16 geometries.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: { ringSegs: [{ start: 24, end: 24, step: 1 }], rate: null, placement: "geometry-16", flow: { budgetSec: 90 } },
    estMin: 15,
  },
  {
    id: "v1-rec-dates",
    title: "First system as recommended over a synodic period: concentric, 24 rings on 13 dates (flow ON)",
    feeds: "Limitation 'one date': delivered capacity and latency of the first system on 13 dates spread over 780 days.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    dates: SYNODIC_DATES,
    sens: { ringSegs: [{ start: 24, end: 24, step: 1 }], rate: null, placement: "current", flow: { budgetSec: 90 } },
    estMin: 12,
  },
  {
    id: "v2-pair-dates",
    title: "Pair on the node at 1 Gbps over a synodic period: 13 dates (flow ON)",
    feeds: "Limitation 'one date': delivered capacity and latency of the pair on 13 dates spread over 780 days.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    dates: SYNODIC_DATES,
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1000, end: 1000, step: 1 }, placement: "current", flow: { budgetSec: 90 } },
    estMin: 5,
  },
  {
    id: "v2-pair-clearance-1g",
    title: "Pair on the node at 1 Gbps, rings kept outside the planets' standoffs ×4 geometries (flow ON)",
    feeds: "The clearance of the transfer rings. Every other transfer item builds the rings tangent to the planetary orbits. Here the perihelion stays 7 million km outside Earth's orbit and the aphelion 2.3 million km inside Mars's orbit, the standoffs of the station-keeping analysis; the junction then has to bridge that distance.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-side-clearance-x": 7000000, "adapted_eccentric_rings.mars-side-clearance-x": 2300000 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1000, end: 1000, step: 1 }, placement: "geometry-4", flow: { budgetSec: 90 } },
    estMin: 4,
  },
  // The same pair with clearances at 10 and 100 Gbps: with the rings 7 and 2.3 million km from the planetary orbits,
  // a junction link is long whatever the density of the rings, so the junction has to grow in number of links, or
  // through intermediate junction rings (sized automatically here, as in every transfer item).
  ...[[10000, "10g", 6, 90, 1800], [100000, "100g", 30, 180, 3600]].map(([mbps, tag, est, budget, settle]) => ({
    id: `v2-pair-clearance-${tag}`,
    title: `Pair on the node at ${mbps / 1000} Gbps, rings kept outside the planets' standoffs ×4 geometries (flow ON)`,
    feeds: "How the junctions of the pair scale with capacity when the rings stay outside the standoff of each planet (7 and 2.3 million km): fleet, intermediate junction rings and delivered capacity.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-side-clearance-x": 7000000, "adapted_eccentric_rings.mars-side-clearance-x": 2300000 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: mbps, end: mbps, step: 1 }, placement: "geometry-4", flow: { budgetSec: budget } },
    heavy: mbps > 10000,
    settleMaxSec: settle,
    estMin: est,
  })),
  // A smaller clearance: one Hill radius of each planet (1.5 million km for Earth, 1.1 for Mars), the distance
  // inside which the planet's gravity dominates. A transfer-ring satellite passes its junction only briefly,
  // unlike a satellite of the planetary ring, which stays next to its planet.
  ...[[1000, "1g", 4, 90, 900, 4], [10000, "10g", 6, 90, 1800, 4], [100000, "100g", 30, 180, 3600, 4]].map(([mbps, tag, est, budget, settle]) => ({
    id: `v2-pair-hill-${tag}`,
    title: `Pair on the node at ${mbps / 1000} Gbps, rings one Hill radius from the planetary orbits ×4 geometries (flow ON)`,
    feeds: "How the junctions of the pair scale with capacity when the rings stay one Hill radius away from the orbit of each planet (1.5 and 1.1 million km): fleet, intermediate junction rings and delivered capacity. Between the tangent rings of the other transfer items and the full standoff of v2-pair-clearance-*.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-side-clearance-x": 1500000, "adapted_eccentric_rings.mars-side-clearance-x": 1100000 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: mbps, end: mbps, step: 1 }, placement: "geometry-4", flow: { budgetSec: budget } },
    heavy: mbps > 10000,
    settleMaxSec: settle,
    estMin: est,
  })),
  ...[0, 10, 20].flatMap((deg) => [
    { key: "conc", family: "Contoured concentric", rings: 22, rate: null, extra: {}, est: 15 },
    { key: "tran2", family: "Contoured transfer", rings: 2, rate: { mode: "total", start: 1000, end: 1000, step: 1 }, extra: PAIR_NODE, est: 4 },
    { key: "tran40", family: "Contoured transfer", rings: 40, rate: { mode: "total", start: 1000, end: 1000, step: 1 }, extra: {}, est: 12 },
  ].map((v) => ({
    id: `sun${deg}-grid-${v.key}`,
    title: `Sun exclusion ${deg}°: ${v.key === "conc" ? "concentric, 22 rings" : v.key === "tran2" ? "pair on the node" : "transfer, 40 rings"} at 1 Gbps ×16 geometries (flow ON)`,
    feeds: "Sensitivity to the Sun exclusion angle. Every link is removed when either of its two satellites sees the other within that angle of the Sun's disc; the baseline is 5°. Radial links look toward the Sun, links along a ring do not.",
    family: v.family,
    sliders: { ...BASE, ...v.extra, "simulation.solarExclusionDeg": deg },
    sens: { ringSegs: [{ start: v.rings, end: v.rings, step: 1 }], rate: v.rate, placement: "geometry-16", flow: { budgetSec: 90 } },
    estMin: v.est,
  }))),
  // ── v20: the design as intended. Inclination 100 % = Mars's plane exactly; THRUST clearance = 2.17 million km
  //    at Earth and 0.71 million km at Mars (one 170 mN thruster on 2 t balances the planet's pull there).
  ...[[1000, "1g", 4, 90, 900], [10000, "10g", 6, 90, 1800], [100000, "100g", 12, 180, 1800]].flatMap(([mbps, tag, est, budget, settle]) => [
    { key: "tangent", extra: {}, what: "tangent rings" },
    { key: "thrust", extra: { "adapted_eccentric_rings.earth-side-clearance-x": 2170000, "adapted_eccentric_rings.mars-side-clearance-x": 710000 }, what: "rings at the distance the propulsion sets (2.17 and 0.71 million km)" },
    // at 100 Gbps the junction with the Earth ring is above its ceiling at that distance: junction rings off, one geometry, to read what it passes
    { key: "thrust-direct", extra: { "adapted_eccentric_rings.earth-side-clearance-x": 2170000, "adapted_eccentric_rings.mars-side-clearance-x": 710000,
      "adapted_eccentric_rings.junction-ring-mode": "manual", "adapted_eccentric_rings.junction-ring-count": 0, "adapted_eccentric_rings.junction-ring-count-mars": 0 }, what: "rings at the distance the propulsion sets, junction rings off" },
  ].filter((v) => (mbps === 100000) === (v.key === "thrust-direct")).map((v) => ({
    id: `design-pair-${v.key}-${tag}`,
    title: `Pair on the node in Mars's plane at ${mbps / 1000} Gbps, ${v.what} ×4 geometries (flow ON)`,
    feeds: "The pair as designed: rings in Mars's plane (inclination 100 %), with or without a clearance. To compare with the pair of the paper, measured at inclination 50 % and tangent.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100, ...v.extra },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: mbps, end: mbps, step: 1 }, placement: v.key === "thrust-direct" ? { cells: [{ e: 90, m: 90 }] } : "geometry-4", flow: { budgetSec: budget } },
    heavy: mbps > 10000,
    settleMaxSec: settle,
    estMin: est,
  }))),
  ...[
    { key: "tangent", extra: {} },
    { key: "thrust", extra: { "adapted_eccentric_rings.earth-side-clearance-x": 2170000, "adapted_eccentric_rings.mars-side-clearance-x": 710000 } },
  ].map((v) => ({
    id: `design-fan40-${v.key}-10g`,
    title: `Transfer, 40 rings in Mars's plane at 10 Gbps, ${v.key === "thrust" ? "at the distance the propulsion sets" : "tangent"} (flow ON)`,
    feeds: "The 40-ring fan as designed (Mars's plane), to compare with the 40-ring row of table1-transfer-10g (inclination 50 %, tangent: 78,582 satellites).",
    family: "Contoured transfer",
    sliders: { ...BASE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100, ...v.extra },
    sens: { ringSegs: [{ start: 40, end: 40, step: 1 }], rate: { mode: "total", start: 10000, end: 10000, step: 1 }, placement: "current", flow: { budgetSec: 180 } },
    heavy: true,
    settleMaxSec: 3600,
    expectedSats: 80000,
    estMin: 10,
  })),
  {
    id: "v2-pair-hill-100g-direct",
    title: "Pair on the node at 100 Gbps, rings one Hill radius from the planetary orbits, junction rings off, one geometry (flow ON)",
    feeds: "Check of the junction law: below the ceiling of a junction with a clearance, the junction closes directly and no intermediate junction ring is needed.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-side-clearance-x": 1500000, "adapted_eccentric_rings.mars-side-clearance-x": 1100000,
      "adapted_eccentric_rings.junction-ring-mode": "manual", "adapted_eccentric_rings.junction-ring-count": 0, "adapted_eccentric_rings.junction-ring-count-mars": 0 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 100000, end: 100000, step: 1 }, placement: { cells: [{ e: 90, m: 90 }] }, flow: { budgetSec: 180 } },
    heavy: true,
    settleMaxSec: 1800,
    expectedSats: 95000,
    estMin: 10,
  },
  {
    id: "v2-pair-100g-grid",
    title: "Pair on the node at 100 Gbps, tangent rings, one geometry (flow ON)",
    feeds: "The tangent pair at 100 Gbps, to compare with v2-pair-hill-100g: does the intermediate junction ring found there come from the clearance?",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 100000, end: 100000, step: 1 }, placement: { cells: [{ e: 90, m: 90 }] }, flow: { budgetSec: 180 } },
    heavy: true,
    settleMaxSec: 1800,
    expectedSats: 95000,
    estMin: 10,
  },
  {
    id: "v2-rec-pair-1t",
    title: "Second system as recommended: pair on the node at 1.28 Tbps, line rate 10 Tbps, Hill clearance, one geometry (flow ON)",
    feeds: "The second system of the staged plan: 1 Tbps at a laser factor of 100 is 1.28 Tbps at 128, about 340,000 satellites before any junction ring. Fleet, junctions, delivered capacity and latency.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-side-clearance-x": 1500000, "adapted_eccentric_rings.mars-side-clearance-x": 1100000, "laser_technology.terminal-line-rate-gbps": 4 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1280000, end: 1280000, step: 1 }, placement: { cells: [{ e: 90, m: 90 }] }, flow: { budgetSec: 1500 } },
    heavy: true,
    settleMaxSec: 7200,
    expectedSats: 390000,
    estMin: 90,
  },
  {
    id: "v2-design-pair-1t",
    title: "Second system as chosen: pair on the node in Mars's plane at 1.28 Tbps, 0.6 million km from the Earth ring, line rate 10 Tbps, one geometry (flow ON)",
    feeds: "The second system of the staged plan as designed: rings in Mars's plane, 0.6 million km from the Earth ring and 0.71 million km from the Mars ring, one junction link per satellite, junction rings sized automatically. 1 Tbps at a laser factor of 100 is 1.28 Tbps at 128. Fleet, junction rings, junction capacity per ring and delivered capacity.",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100,
      "adapted_eccentric_rings.earth-side-clearance-x": 600000, "adapted_eccentric_rings.mars-side-clearance-x": 710000, "laser_technology.terminal-line-rate-gbps": 4 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1280000, end: 1280000, step: 1 }, placement: { cells: [{ e: 90, m: 90 }] }, flow: false },
    heavy: true,
    settleMaxSec: 14400,
    expectedSats: 390000,
    estMin: 150,
  },
  {
    id: "v2-design-pair-1t-direct",
    title: "Second system without a junction ring: pair on the node in Mars's plane at 1.28 Tbps, 0.5 million km from the Earth ring, junction rings off, one geometry",
    feeds: "The second system at the distance where the junction rule says that the junctions with the Earth ring close directly (0.5 million km, margin of 25%): fleet and junction capacity per ring, to compare with v2-design-pair-1t (0.6 million km, one junction ring).",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE, "adapted_eccentric_rings.earth-mars-orbit-inclination-pct": 100,
      "adapted_eccentric_rings.earth-side-clearance-x": 500000, "adapted_eccentric_rings.mars-side-clearance-x": 710000, "laser_technology.terminal-line-rate-gbps": 4,
      "adapted_eccentric_rings.junction-ring-mode": "manual", "adapted_eccentric_rings.junction-ring-count": 0, "adapted_eccentric_rings.junction-ring-count-mars": 0 },
    sens: { ringSegs: [{ start: 2, end: 2, step: 1 }], rate: { mode: "total", start: 1280000, end: 1280000, step: 1 }, placement: { cells: [{ e: 90, m: 90 }] }, flow: false },
    heavy: true,
    settleMaxSec: 7200,
    expectedSats: 345000,
    estMin: 60,
  },
  // ── Placement figure: does a tuned ring profile keep its gain on other dates?
  //    Uniform placement and the four tuned profiles, same inputs otherwise, on
  //    the thirteen PLACEMENT_DATES. Capacity of the explicit routes (the
  //    quantity the optimizer worked on), flow solve off.
  {
    id: "fig5-placement-uniform-dates",
    title: "Uniform ring placement at 10, 20, 30 and 40 rings on 13 dates",
    feeds: "Placement figure and its section: the reference for the four tuned-profile items below. Same builds as fig5-ridge at 10 to 40 rings, measured on thirteen dates instead of the plan epoch alone.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    dates: PLACEMENT_DATES,
    sens: {
      ringSegs: [{ start: 10, end: 40, step: 10 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 15,
  },
  ...[10, 20, 30, 40].map((r) => ({
    id: `fig5-placement-tuned-r${r}-dates`,
    title: `Tuned ring profile of the ${r}-ring optimizer run on 13 dates`,
    feeds: "Placement figure and its section: the gain of optimized over uniform placement, read on dates the optimizer never saw. The two curves it moved (ring spacing and apsidal orientation, paperPlanProfiles.js) replace the default profiles; everything else is the baseline.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    curves: TUNED_PROFILES[r],
    dates: PLACEMENT_DATES,
    sens: {
      ringSegs: [{ start: r, end: r, step: 1 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: Math.max(2, Math.round(r * r / 100)),
  })),
  // ── A fleet in transit over five departure windows (v16).
  {
    id: "v1-fleet-conc-windows",
    title: "V1 fleet service over five departure windows — concentric R22 (≈1 Gbps)",
    feeds: "Staged-plan section and the fleet table: the first system serving fleets of 200 and of 1,000 spacecraft three months after each of five departure windows (2026 to 2035). Reference for v2-fleet-pair-windows.",
    family: "Contoured concentric",
    sliders: { ...BASE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    dates: FLEET_WINDOW_DATES,
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "current",
      flow: false,
    },
    estMin: 3,
  },
  {
    id: "v2-fleet-pair-windows",
    title: "Pair on the node at 10 Gbps: fleet service over five departure windows",
    feeds: "Staged-plan section and the fleet table: what the pair offers a fleet depends on where Earth is at departure, because its rings are transfer orbits. Fleets of 200 and of 1,000 spacecraft three months after each of five departure windows (2026 to 2035).",
    family: "Contoured transfer",
    sliders: { ...BASE, ...PAIR_NODE },
    fleet: { ships: [200, 1000], terminals: [1, 3] },
    dates: FLEET_WINDOW_DATES,
    sens: {
      ringSegs: [{ start: 2, end: 2, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "current",
      flow: false,
    },
    estMin: 5,
  },
  // ── v26 (2026-12-02): after the second independent read of the short paper, and Julien's answers of that day.
  // (1) The pin correction (simSatellites.updateSatellitesPositions): the items that pin the planets at a longitude are
  //     measured again; their definitions do not change (request in the paper's data folder, paperplans/v26).
  // (2) Where a concentric build loses against its closed form. In every build with a flow solve the maximum flow
  //     fills the two links from Earth to its ring, which are sized on the routes of the relay rings, before it fills
  //     the relay network. These items switch the automatic sizing of the planetary rings off. The rings then stay at
  //     the first estimate that applySimpleDefaults writes for the ring count (half of what the routes would carry if
  //     each had the rate of one radial hop), which gives the two links at Earth more than twice the flow, so that the
  //     flow shows what the relay network itself can carry.
  //     v26 wrote rates by hand for the planetary rings in these items; they were not used, because
  //     applySimpleDefaults writes its own after the item's sliders (seen in the capacity of the planet links of the
  //     rows). v27 removes them and says what the builds are; the builds themselves are the same.
  ...[10, 22, 30, 50, 70].map((rings) => ({
    id: `conc-flow-planet-${rings}`,
    title: `Concentric ${rings} rings with the planetary rings at the simulator's first estimate, automatic sizing off (flow ON)`,
    feeds: "What the concentric relay network can carry when the planetary rings are not the limit: the same build as fig5-ridge-flow at this ring count, with the automatic sizing of the planetary rings off, so that the two links at each planet offer more than twice the flow. Read with the delivered capacity of fig5-ridge-flow (conc-flow-auto-22 for 22 rings) and with the interfaces of the flow card.",
    family: "Contoured concentric",
    sliders: { ...BASE, "relay_type.planet_sizing": "off" },
    sens: {
      ringSegs: [{ start: rings, end: rings, step: 1 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 300 },
    },
    heavy: rings >= 50,
    settleMaxSec: 1800,
    estMin: rings >= 50 ? 5 : 2,
  })),
  {
    id: "conc-flow-auto-22",
    title: "Concentric 22 rings as sized by the simulator, flow ON, on the date of the scaling law",
    feeds: "The reference of conc-flow-planet-22: the same 22 rings with the planetary rings sized by the simulator, on 30 January 2027 (fig5-ridge-flow has 20 and 30 rings, not 22).",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: 22, end: 22, step: 1 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 300 },
    },
    estMin: 2,
  },
  // ── v28 (2026-12-04): 95 and 120 rings with the flow solve given time to finish (fig5-ridge-flow timed out there
  //     at 120 s). As sized by the simulator, then with the planetary rings at the first estimate.
  ...[95, 120].map((rings) => ({
    id: `conc-flow-auto-${rings}`,
    title: `Concentric ${rings} rings as sized by the simulator, flow ON with time to finish (3,600 s)`,
    feeds: "The concentric scaling figure and Section 5.2 of the paper: the delivered capacity at 95 and 120 rings, where fig5-ridge-flow timed out and only the routes of the relay rings alone were known. Read with the junction with the Earth ring (capacityCard / flowCard interfaces).",
    family: "Contoured concentric",
    sliders: { ...BASE },
    sens: {
      ringSegs: [{ start: rings, end: rings, step: 1 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 3600 },
    },
    heavy: true,
    settleMaxSec: 7200,
    estMin: rings >= 120 ? 60 : 30,
  })),
  ...[95, 120].map((rings) => ({
    id: `conc-flow-planet-${rings}`,
    title: `Concentric ${rings} rings with the planetary rings at the simulator's first estimate, automatic sizing off (flow ON, 3,600 s)`,
    feeds: "As conc-flow-planet-10 to 70, at 95 and 120 rings: what the relay network delivers when the planetary rings are not the limit, beside conc-flow-auto-95/120.",
    family: "Contoured concentric",
    sliders: { ...BASE, "relay_type.planet_sizing": "off" },
    sens: {
      ringSegs: [{ start: rings, end: rings, step: 1 }],
      rate: null,
      placement: "current",
      flow: { budgetSec: 3600 },
    },
    heavy: true,
    settleMaxSec: 7200,
    estMin: rings >= 120 ? 60 : 30,
  })),
  // (3) A fleet in transit against the number of transfer rings. Julien, on "V2 does not replace V1 for spacecraft in
  //     transit": "let's compare. Looks like with enough rings, it would." The pair at 10 Gbps is v2-fleet-transit-10g.
  {
    id: "fleet-transit-rings-10g",
    title: "A fleet along its transit on transfer systems of 4, 10, 20 and 40 rings sized for 10 Gbps: ten snapshots (200 and 1,000 spacecraft)",
    feeds: "How many transfer rings it takes to serve a fleet in transit: the rate of the whole fleet and the latency to Earth and to Mars at the ten dates of the trip, on fans of 4, 10, 20 and 40 rings of 10 Gbps, beside the pair of 10 Gbps (v2-fleet-transit-10g), the pair at full scale (v2-fleet-transit-snapshots) and the concentric system of 1 Gbps (fleet-transit-snapshots).",
    family: "Contoured transfer",
    sliders: { ...BASE },
    // the rate of one spacecraft alone is not needed here: three spacecraft per date keep the step short
    fleet: { ships: [200, 1000], terminals: [1, 3], sample: 3 },
    dates: TRANSIT_DATES,
    sens: {
      ringSegs: [{ start: 4, end: 4, step: 1 }, { start: 10, end: 20, step: 10 }, { start: 40, end: 40, step: 1 }],
      rate: { mode: "total", start: 10000, end: 10000, step: 1 },
      placement: "current",
      flow: false,
    },
    heavy: true,
    settleMaxSec: 1800,
    estMin: 120,
  },
  {
    id: "fig14-coverage",
    title: "Coverage Monte-Carlo (probe field)",
    feeds: "Fig 14, Table 1 ship columns, §13 G3",
    manual: true,
    note: "SUPERSEDED for the 16-geometry × 3-scenario grid by the runnable fig14-probes-* items above. Manual path (other configs): set the config, enable Coverage probes, let the sim settle, then Save from the Archive tab (coverage distributions are captured automatically).",
  },
  {
    id: "fig6-optimized",
    title: "Optimized ring placement",
    feeds: "Fig 6, §8.5 optimized law",
    manual: true,
    note: "Optimizer runs (10,000 steps per R at R = 10–40): use the Optimized sensitivity sweep with the band solver configured per §8.5 — hours per point, not suited to the sequential runner.",
  },
];

// ── Expected fleet size of a unit (for the runner's pre-flight) ─────────────
// The pre-flight dry-runs the heaviest unit of a selection before anything is
// archived, so units have to be ranked without building them. These laws are
// fitted on the fleets the v11 and v12 campaigns built at the shared baseline
// above (laser factor ×128, full planetary rings sized by the relay capacity)
// and reproduce them within a few percent:
//   Concentric: relay satellites = rings × routes, and on the auto-route ridge
//     routes ≈ 15.84 × rings (39,600 relay satellites at 50 rings, 228,000 at
//     120). The two planetary rings together ≈ 17,264 × (relay / 39,600)^0.72
//     (17,264 at 50 rings, 61,612 at 120).
//   Transfer: relay satellites ≈ 134.6 × rings × √(in-ring Mbps), 148.5 for a
//     single ring (3,321 at 1 × 500 Mbps; 107,644 at 40 × 400 Mbps). The two
//     planetary rings together ≈ 167.6 × √(total Mbps), total = 2 × rings ×
//     in-ring (5,300 at 1 Gbps; 16,776 at 10 Gbps). Intermediate junction
//     rings are not counted: up to 12% more on the largest fleets measured.
// An item whose own sliders leave that baseline (another laser factor, partial
// planetary rings) should state `expectedSats`.

/** Values of a swept axis {start, end, step}, as the sweep enumerates them; [null] without an axis. */
const axisValues = (ax) => {
  if (!ax) return [null];
  const step = ax.step > 0 ? ax.step : 1;
  const out = [];
  for (let v = ax.start; v <= ax.end; v += step) out.push(v);
  return out.length ? out : [null];
};

/**
 * Expected satellite count of one scenario of `item`: `ringCount` relay rings
 * and `axisValue` on the item's second axis (Mbps for the transfer family,
 * route count for a concentric item with manual routes; null without one).
 */
export function expectedSats(item, ringCount, axisValue = null) {
  const rings = Math.max(0, +ringCount || 0);
  if (item.family === "Contoured transfer") {
    const given = axisValue != null ? +axisValue : 50; // 50 Mbps: the in-ring slider default
    const inRing = item.sens?.rate?.mode === "total" ? given / (2 * Math.max(1, rings)) : given;
    const relay = (rings === 1 ? 148.5 : 134.6 * rings) * Math.sqrt(inRing);
    return Math.round(relay + 167.6 * Math.sqrt(2 * rings * inRing));
  }
  const manualRoutes = axisValue != null && item.sliders?.["adapted_rings.auto_route_count"] === "no";
  const relay = rings * (manualRoutes ? +axisValue : 15.84 * rings);
  return Math.round(relay + 17264 * Math.pow(relay / 39600, 0.72));
}

/**
 * The heaviest scenario `item` asks for: {segIndex, ringCount, axisValue, sats},
 * or null for a manual item. `axisValue` is null when the item sweeps no second
 * axis (a concentric item on automatic routes ignores one).
 */
export function heaviestUnit(item) {
  if (!item || item.manual || !item.sens) return null;
  const hasAxis = item.family === "Contoured transfer" || item.sliders?.["adapted_rings.auto_route_count"] === "no";
  let best = null;
  (item.sens.ringSegs || []).forEach((sg, segIndex) => {
    const step = sg.step > 0 ? sg.step : 1;
    for (let r = sg.start; r <= sg.end; r += step) {
      for (const v of axisValues(hasAxis ? sg.route || item.sens.rate : null)) {
        const sats = expectedSats(item, r, v);
        if (!best || sats > best.sats) best = { segIndex, ringCount: r, axisValue: v, sats };
      }
    }
  });
  if (best && item.expectedSats > 0) best.sats = Math.round(item.expectedSats);
  return best;
}
