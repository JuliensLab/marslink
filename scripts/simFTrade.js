// simFTrade.js — analytic laser-technology-factor trade panel.
//
// Computes, from the paper's scaling laws ONLY (no simulation), the fleet size
// and program cost of the concentric and 2-ring-transfer families over a grid
// of laser factors f and capacity targets, plus a component-based model of the
// first-terminal cost as a function of f (telescope / laser / modulation /
// receiver / converter, cost-optimal allocation of the f budget across them).
//
// Anchors: laws at f = ×128 (paper Sections 8–11); cost model = the simulator's
// stated unit assumptions (paper Table 3); Starlink-class terminal as the ×1
// baseline (monostatic, 75 mm class); Wright's law un-applied from the volume
// price to recover the first-unit terminal cost. Launch follows the website's
// deployment model analytically (simDeployment.js): per section the Starship
// gives the satellites the heliocentric velocity change of the first Hohmann
// burn, flown from low Earth orbit (so the burn includes leaving Earth's
// gravity well), and returns; satellites do the second burn electrically,
// tankers refill the mission propellant in LEO.

import { calculateHohmannDeltaV_km_s } from "./simDeltaV.js?v=5.90";

export const DEFAULTS = {
  // Decade ladder; ×1 = Starlink-class hardware as-is. Measurements behind the
  // scaling laws were run at f = ×128 — decade values are exact linear rescales.
  factors: [1, 10, 100, 1000, 1e4, 1e5],
  capsGbps: [1, 1000, 1e6],
  ringCount: 2,            // transfer rings (user-selectable, default 2)
  // Scaling-law constants, all quoted at f = ×128
  // Concentric relay law, T = concA·S^concP [Gbps, S = relay satellites]:
  // UNIFORM ring placement, DELIVERED capacity (the maximum flow from Earth to
  // Mars), measured on the optimal-route-count ridge at 20 to 70 rings under
  // the scripted plan (plan v12; R² = 0.9998; largest point 28.7 Gbps with
  // 77,560 relay satellites). Delivered capacity is within 2% of what the
  // relay rings carry alone wherever both are measured, and the law matches
  // the relay-alone capacity within 3% at 95 and 120 rings (136 Gbps), where
  // the flow solve did not finish. Explicit one-path routes carry 4 to 18%
  // less (their own fit, ring counts 10–95: 6.46e-6·S^1.340). The
  // optimized-placement fit (single date, ring counts 10–40, route capacity)
  // is kept as an upside, not as the sizing basis.
  concA: 3.26e-6,
  concP: 1.42,
  concAOpt: 1.89e-5,
  concPOpt: 1.26,
  concPlacement: "uniform", // "uniform" | "optimized"
  concMeasuredMaxGbps: 28.7, // largest measured point of the delivered-capacity law (at ×128)
  routesPerRingCount: 15.83, // √3·π·r_M/(r_M − r_E): routes N = 15.83·R at the optimum, so N = √(15.83·S)
  kT: 1.07e-7,             // transfer: T = kT·S²/R  [Gbps]
  planetK: 5260,           // planetary rings, both planets: S = planetK·√T(Gbps), T delivered (plan v12)
  // Per-link max data rate. NOT physics — an electronics/architecture knob:
  // Starlink's demonstrated 100 Gbps is the ×1 anchor; TBIRD flew 200 Gbps
  // from a CubeSat (Schieler 2023), NICT demonstrated 2 Tbps with small
  // flight-class terminals (2025), DLR 13.16 Tbps over 10.45 km of atmosphere
  // by 54-channel WDM, and ESA HydRON targets Tbps ISLs. Raising it = more
  // WDM channels behind the same monostatic telescope, priced per channel in
  // terminalForFactor below.
  lineRateGbps: 100,       // one channel
  maxChannels: 100,        // channels one terminal may carry; beyond, parallel layers
  channelKg: 2,            // electronics mass per extra channel module
  planetLoadFactor: 0.5,   // mean load along a planetary ring / load next to the planet
  pooledLearning: true,    // Wright's law per product on its own count (see programCostB)
  concFloorRelay: 1000,    // flag concentric cells whose relay count drops below this
  // Program-cost model (paper Table 3)
  busFirstM: 5,            // $M, first satellite bus
  extrasConcM: 1.0,        // $M, solar+radiator first-unit (concentric relay)
  extrasTransferM: 1.65,   // $M, aphelion arrays + perihelion radiators (transfer)
  extrasPlanetM: 1.35,     // $M, planetary rings (Earth-ring 1.0 / Mars-ring 1.65 average)
  extrasJunctionM: 1.0,    // $M, junction rings
  termVolM: 0.05,          // $M, Starlink-class terminal at volume — deduced from published
                           // satellite unit costs (~$0.25-1M for V1.5/V2 mini) at 3 ISLs per
                           // satellite on an RF-dominated payload; ISLs are a small line item
  starlinkN0: 10000,       // terminals over which that volume price was learned
  wright: 0.85,            // progress ratio per production doubling
  launchFirstM: 20,        // $M, first Starship-class flight (economics.launch-cost-slider)
  satsPerFlight: 37,       // legacy model only: 1 flight per ≈37 sats, tankers incl.
  satMassKg: 2000,         // ≈2 t satellite class (dry bus + propellant)
  includeLaunch: true,     // add launch cost (deployment-model flights under Wright's law)
  // Deployment model (mirrors simDeployment.js analytically). The launcher is
  // the Starship V4 class as announced (targets, not flown: first flight
  // planned for 2027): 200 t to LEO fully reusable, a ship about 40% longer
  // than V3 with more than 60% more propellant (about 2,600 t against the
  // 1,600 t of V3; Musk, post on X, 16 November 2026). Dry mass and landing reserve
  // are not published: the 120 t and 20 t of the shorter ship are scaled with
  // that stretch. Same values as the Launch Vehicle sliders (slidersData.js).
  leoPayloadT: 200,        // t to LEO per launch; also a tanker's propellant delivery
  starshipDryT: 170,       // t (simDeployment vehicleProperties.starship)
  starshipPropCapT: 2600,  // t propellant capacity
  boosterPropCapT: 4050,   // t, booster propellant (footprint figures only, not in the cost)
  starshipIspS: 370,       // s
  landingPropT: 30,        // t reserved for deorbit + landing
  escapeDvKmS: 3.2,        // LEO → Earth-SOI escape (simDeployment.ESCAPE_BURN_DV_KM_S)
  concMeanA: 1.26,         // AU, satellite-weighted mean concentric ring
  transferA: 1.26,         // AU + e of the tangency transfer ellipse (Fig 9)
  transferE: 0.206,
  marsA: 1.524,            // AU, Mars planetary ring
  junctionSats: 0,         // transfer-family junction rings: no closed form; 0 = plane-node pair
  // Terminals per satellite, per network section
  termsConc: 5,            // concentric relay: 2 radial + 2 in-ring + 1 access
  termsTransfer: 3,
  termsPlanet: 3,
  termsJunction: 2,
  // Component model of one terminal (shares of the FIRST-unit cost)
  shares: { telescope: 0.35, laser: 0.20, modem: 0.15, receiver: 0.15, converter: 0.05, structure: 0.10 },
  apertureMm: 75,          // ×1 baseline aperture (monostatic, tx+rx shared)
  laserW: 2,               // ×1 baseline optical transmit power (assumption)
  // Telescope cost ∝ (D/D0)^betaD (f contribution: D⁴). Evidence: space OTA
  // ≈ D^1.8–2.0 (Stahl 2010, doi:10.1117/1.3430603; van Belle, Meinel &
  // Meinel 2004, doi:10.1117/12.552181), ground observatories D^2.5–2.8
  // (Meinel 1979, Opt. Eng. 18, 645). Terminal-level default 2.25 = the space
  // band's center plus the pointing burden (beamwidth ∝ λ/D tightens with D).
  betaD: 2.25,
  betaP: 0.8,              // laser + converter cost ∝ (P/P0)^betaP  (f contribution: P)
  // Photon-efficiency headroom over the ×1 baseline, on the link budget of the
  // paper (Section 4.2): aperture efficiency 0.55 per telescope, 5 dB of
  // optics and pointing losses, 1550 nm. On that budget the baseline terminal
  // (75 mm, 2 W, 100 Gbps at 3,000 km) receives 13.5 photons per bit, i.e.
  // 0.074 bit per photon. The improved receiver is taken at 0.5 bit per photon
  // after coding: 0.5 / 0.0742 = 6.74. The losses are kept at 5 dB (no gain).
  // With these two values the factor of a terminal is the one the paper's
  // budget gives it: 0.125 m and 5 W is ×130, and Table B.1 lists the
  // terminals this model builds. (Until 2026-11-28 the model took ×20 and ×2,
  // which put its terminals a factor of 6 above that budget.)
  rhoGain: 6.74,           // photon efficiency: 0.074 → 0.5 bit per photon (bounded)
  lossGain: 1,             // optics/pointing losses kept at 5 dB
  wallPlug: 0.15,          // optical W per electrical W
  busPerKwM: 0.2,          // $M per kW (solar 0.1 + radiator 0.1), first-unit rates
  massKg: 10,              // ×1 baseline terminal mass
  legacyTerminals: false,  // true = flat $0.2M first-unit terminals (paper Table 4 model)
};

/* ───────────────────────── model ───────────────────────── */

// Cost-optimal terminal for factor f: engage the bounded cheap lever first
// (photon efficiency, up to rhoGain), then split the remainder between aperture
// (gain D⁴, cost ∝ D^betaD) and laser power (gain P, cost ∝ P^betaP + bus kW)
// by 1-D search. Returns the first-unit cost of a ONE-channel terminal, its
// bus-power adder, mass, D and P, plus the first-unit cost and mass of one
// extra 100 Gbps channel module (laser + modem + converter behind the same
// telescope — electronics, not optics: the TBIRD / NICT / HydRON path).
export function terminalForFactor(f, a = DEFAULTS) {
  const firstM = a.termVolM * Math.pow(a.starlinkN0, -Math.log2(a.wright));
  const s = a.shares;
  const cheap = Math.min(f, a.rhoGain * a.lossGain);
  const pcEngaged = cheap > 4; // photon-counting receive chain in play
  const fRem = Math.max(1, f / cheap);

  let best = null;
  const steps = 400;
  const dmMax = Math.pow(fRem, 0.25);
  for (let i = 0; i <= steps; i++) {
    const dm = Math.pow(dmMax, i / steps);          // D/D0 ∈ [1, fRem^¼]
    const pm = fRem / Math.pow(dm, 4);              // P/P0 makes up the rest
    const optW = a.laserW * pm;
    const busKw = (optW / a.wallPlug - a.laserW / a.wallPlug) / 1000;
    const hwM =
      firstM * (
        s.telescope * Math.pow(dm, a.betaD) +
        (s.laser + s.converter) * Math.pow(pm, a.betaP) +
        (s.modem + s.receiver) * (pcEngaged ? 2 : 1) +
        s.structure);
    const busM = busKw * a.busPerKwM;
    if (!best || hwM + busM < best.hwM + best.busM) {
      best = { hwM, busM, dm, pm, optW,
        elecW: optW / a.wallPlug,
        apertureMm: a.apertureMm * dm,
        massKg: a.massKg * (0.4 * Math.pow(dm, 2.5) + 0.2 * Math.pow(pm, 0.8) + 0.4) };
    }
  }
  return { firstBaseM: firstM, pcEngaged, ...best,
    channelFirstM: firstM * (s.laser + s.modem + s.converter), // one more transceiver chain
    channelKg: a.channelKg };
}

// One link carries at most `maxChannels` channels of `lineRateGbps`. A section
// whose links must carry more is built as parallel LAYERS (rings side by side),
// each carrying an equal share at the limit. Returns the channel count a link
// needs and the number of layers, both continuous and ≥ 1.
export function linkPlan(peakGbps, a = DEFAULTS) {
  const cap = a.lineRateGbps * Math.max(1, a.maxChannels);
  const layers = Math.max(1, peakGbps / cap);
  const channels = Math.max(1, Math.min(peakGbps, cap) / a.lineRateGbps);
  return { cap, layers, channels };
}

// Network sections per family from the ×128-anchored laws (rescaled linearly
// in f), each with its own terminal count and solar/radiator extras. The
// family total is the SUM of its sections. Each section also reports the peak
// rate one of its trunk links must carry, the channels that takes and the
// number of parallel layers the link limit imposes:
//   planetary rings   peak T/2 next to the planet (each side), falling along
//                     the ring as traffic leaves on routes — channel modules
//                     are counted at the mean load (planetLoadFactor);
//   transfer rings    T/(2R) on each of a ring's two paths, end to end;
//   concentric relay  T/N per radial route, with N = √(√3·π·r_M/D · S) routes
//                     at the optimal route count (N ≈ 15.8·R, S = N·R).
// Layered sections are sized layer by layer: L layers each carrying T/L.
export function sectionsFor(family, tGbps, f, a = DEFAULTS) {
  const scale = f / 128;
  const layered = (peak, sizeOne) => {
    const p = linkPlan(peak, a);
    return { ...p, S: p.layers * sizeOne(tGbps / p.layers) };
  };
  const pl = layered(tGbps / 2, (t) => a.planetK * Math.sqrt(t) / Math.sqrt(scale));
  const planet = { name: "planetary rings", S: pl.S, k: a.termsPlanet, kTrunk: 2, extrasM: a.extrasPlanetM,
    peakGbps: tGbps / 2, layers: pl.layers, channels: Math.max(1, a.planetLoadFactor * pl.channels) };
  if (family === "concentric") {
    const law = concLaw(a);
    const sizeOne = (t) => Math.pow(t / (law.A * scale), 1 / law.p);
    // Route rate at the single-layer size; layering (never reached in the
    // paper's range) would split the routes' load the same way.
    const s1 = sizeOne(tGbps);
    const routeGbps = tGbps / Math.sqrt(a.routesPerRingCount * s1);
    const rl = layered(routeGbps, sizeOne);
    return [
      { name: "concentric relay", S: rl.S,
        k: a.termsConc, kTrunk: 2, extrasM: a.extrasConcM,
        peakGbps: routeGbps, layers: rl.layers, channels: rl.channels },
      planet,
    ];
  }
  const tr = layered(tGbps / (2 * a.ringCount), (t) => Math.sqrt((t * a.ringCount) / (a.kT * scale)));
  const out = [
    { name: "transfer rings", S: tr.S, k: a.termsTransfer, kTrunk: 2, extrasM: a.extrasTransferM,
      peakGbps: tGbps / (2 * a.ringCount), layers: tr.layers, channels: tr.channels },
    planet,
  ];
  if (a.junctionSats > 0) {
    out.push({ name: "junction rings", S: a.junctionSats, k: a.termsJunction, kTrunk: 0, extrasM: a.extrasJunctionM,
      peakGbps: 0, layers: 1, channels: 1 });
  }
  return out;
}

// The concentric relay law in use: measured uniform placement (default) or the
// optimized-placement fit (an upside: single date, four ring counts).
export function concLaw(a = DEFAULTS) {
  return a.concPlacement === "optimized" ? { A: a.concAOpt, p: a.concPOpt } : { A: a.concA, p: a.concP };
}

export function fleetFor(family, tGbps, f, a = DEFAULTS) {
  const secs = sectionsFor(family, tGbps, f, a);
  return { relay: secs[0].S, planet: secs[1].S,
    total: secs.reduce((s, x) => s + x.S, 0), sections: secs };
}

// Burn from low Earth orbit that leaves Earth with the excess velocity vInf
// (km/s): sqrt(v_esc² + vInf²) − v_circ. The parking orbit is the one whose
// escape burn is escapeDv (v_esc = √2·v_circ): 7.73 and 10.93 km/s for 3.2.
// vInf = 0 gives the escape burn itself; 1.67 km/s gives 3.33; 2.93 gives 3.59.
export function leoDepartureDv(vInf, escapeDv) {
  const vCirc = escapeDv / (Math.SQRT2 - 1), vEsc = vCirc * Math.SQRT2;
  return Math.sqrt(vEsc * vEsc + vInf * vInf) - vCirc;
}

// Deployment profile for one section (mirrors simDeployment.js analytically).
// The Starship gives the satellites the heliocentric velocity change of the
// section's first burn (vInf), from low Earth orbit, and flies a symmetric
// return; the satellites fly the second Hohmann burn, inclination,
// station-keeping and end-of-life return on their own electric propulsion
// (inside their ≈2 t). Tankers refill the full mission propellant in LEO
// before departure. Returns dv = the launcher's burn from LEO, and vInf.
export function deployFor(sectionName, satKg, a = DEFAULTS) {
  let dv, vInf;
  if (sectionName === "concentric relay") {
    vInf = calculateHohmannDeltaV_km_s({ a: 1, e: 0, i: 0 }, { a: a.concMeanA, e: 0, i: 0 }).deltaV1;
    dv = leoDepartureDv(vInf, a.escapeDvKmS);
  } else if (sectionName === "planetary rings") {
    // Earth ring: escape with no excess; Mars ring: Hohmann injection. Weight by
    // the Eq-13 split N ∝ r: Mars share 1.524/(1+1.524).
    const vM = calculateHohmannDeltaV_km_s({ a: 1, e: 0, i: 0 }, { a: a.marsA, e: 0, i: 0 }).deltaV1;
    const wM = a.marsA / (1 + a.marsA);
    vInf = wM * vM;
    dv = (1 - wM) * a.escapeDvKmS + wM * leoDepartureDv(vM, a.escapeDvKmS);
  } else { // transfer + junction rings: ellipse injection at the Earth-orbit perihelion
    const h = calculateHohmannDeltaV_km_s({ a: 1, e: 0, i: 0 }, { a: a.transferA, e: a.transferE, i: 0 });
    vInf = Math.max(h.deltaV1, h.deltaV2);
    dv = leoDepartureDv(vInf, a.escapeDvKmS);
  }
  const ve = 9.81 * a.starshipIspS / 1000;          // km/s exhaust velocity
  const E = Math.exp(dv / ve);
  const base = a.starshipDryT + a.landingPropT;     // mass after payload release, incl. landing reserve
  const satT = satKg / 1000;
  const nPay = Math.floor(a.leoPayloadT / satT);
  const nProp = Math.floor(
    (a.starshipPropCapT - a.landingPropT - (E - 1) * base * (1 + E)) / ((E - 1) * satT));
  const n = Math.max(1, Math.min(nPay, nProp));
  const propTotal = a.landingPropT + base * (E - 1) + (base * E + n * satT) * (E - 1);
  const tankers = Math.ceil(propTotal / a.leoPayloadT);
  return { dv, vInf, n, tankers, propTotal, launchesPerSat: (1 + tankers) / n };
}

// Program cost with Wright's law, applied to each PRODUCT on its own count:
//   one satellite bus for the whole fleet           → learned on the satellites;
//   one laser terminal design for the whole fleet   → learned on the terminals;
//   one channel module (extra 100 Gbps transceiver) → learned on the modules;
//   solar + radiator kit per section (sizes differ) → learned on that section;
//   launches, pooled over mass-derived flights      → learned on the flights.
// (pooledLearning: false reproduces the earlier per-section, per-satellite
// accounting, in which a satellite with its k terminals was the learning unit:
// it overstated terminals by k^(1−w) and split the bus curve by section.)
export function programCostB(family, tGbps, f, term, a = DEFAULTS) {
  const w = 1 + Math.log2(a.wright); // ≈ 0.7655
  const run = (firstM, n) => (n > 0 ? (firstM * Math.pow(n, w)) / w / 1000 : 0); // $B for n units
  const secs = sectionsFor(family, tGbps, f, a);
  const S = secs.reduce((s, x) => s + x.S, 0);
  if (a.legacyTerminals) {
    // Paper Table 4 model: one lump first-unit per family, flat $0.2M terminals
    // (concentric = 5M bus + 5×0.2M terminals + 1.0M solar/radiator, per the
    // corrected 5-terminal budget; transfer = 5 + 3×0.2 + 1.65).
    const firstSatM = family === "concentric" ? 7.0 : 7.25;
    const hwB = (firstSatM * Math.pow(S, w)) / w / 1000;
    const launchB = a.includeLaunch
      ? (a.launchFirstM * Math.pow(S / a.satsPerFlight, w)) / w / 1000 : 0;
    return { S, totalB: hwB + launchB, hwB, launchB, sections: secs };
  }
  const termFirstM = term.hwM + term.busM;
  const modules = (x) => x.kTrunk * Math.max(0, x.channels - 1); // extra channel modules per satellite
  let busB, terminalsB, channelsB;
  const extrasB = secs.reduce((sum, x) => sum + run(x.extrasM, x.S), 0);
  const nTerminals = secs.reduce((sum, x) => sum + x.k * x.S, 0);
  const nModules = secs.reduce((sum, x) => sum + modules(x) * x.S, 0);
  if (a.pooledLearning) {
    busB = run(a.busFirstM, S);
    terminalsB = run(termFirstM, nTerminals);
    channelsB = run(term.channelFirstM, nModules);
  } else {
    busB = secs.reduce((sum, x) => sum + run(a.busFirstM, x.S), 0);
    terminalsB = secs.reduce((sum, x) => sum + run(x.k * termFirstM, x.S), 0);
    channelsB = secs.reduce((sum, x) => sum + run(modules(x) * term.channelFirstM, x.S), 0);
  }
  const launches = secs.reduce((sum, x) => {
    const satKg = a.satMassKg + x.k * Math.max(0, term.massKg - a.massKg) + modules(x) * term.channelKg;
    return sum + x.S * deployFor(x.name, satKg, a).launchesPerSat;
  }, 0);
  const launchB = a.includeLaunch ? run(a.launchFirstM, launches) : 0;
  const hwB = busB + extrasB + terminalsB + channelsB;
  return { S, totalB: hwB + launchB, hwB, launchB, sections: secs, nTerminals, nModules, launches,
    parts: { busB, extrasB, terminalsB, channelsB, launchB } };
}

/* ───────────────────────── notes ───────────────────────── */

// What a reader should know about a cell: where a law is used beyond the range
// it was measured on, where the link limit forces parallel layers, and where a
// fleet is too small for the layout to make sense. These are statements about
// the result, not assumption violations: the cost already includes the layers
// and the channel modules.
function cellFlags(family, tGbps, f, fleet, a) {
  const flags = [];
  const scale = f / 128;
  for (const x of fleet.sections) {
    if (x.layers > 1.0001) flags.push(`${x.name}: ${x.layers < 10 ? x.layers.toFixed(1) : Math.round(x.layers)} parallel layers (links at the ${fmt(a.lineRateGbps * a.maxChannels)} Gbps limit)`);
    else if (x.channels > 1.0001) flags.push(`${x.name}: ${x.channels < 10 ? x.channels.toFixed(1) : Math.round(x.channels)} channels per trunk link`);
  }
  if (family === "concentric") {
    if (fleet.relay < a.concFloorRelay) flags.push("below concentric structural floor");
    if (a.concPlacement !== "optimized" && tGbps / scale > a.concMeasuredMaxGbps) {
      flags.push(`concentric law extrapolated ${Math.round(tGbps / scale / a.concMeasuredMaxGbps)}× beyond its largest measured point`);
    }
  }
  return flags;
}

/* ─────────────────────── rendering ─────────────────────── */

export const fmt = (n) => {
  if (!isFinite(n)) return "—";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 3e6 ? 1 : 2) + "M";
  if (n >= 1e4) return Math.round(n / 1000) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(Math.round(n));
};
export const fmtB = (b) => (b >= 1000 ? "$" + (b / 1000).toFixed(1) + "T" : b >= 10 ? "$" + Math.round(b) + "B" : "$" + b.toFixed(1) + "B");
const fmtF = (f) => "×" + (f >= 1e4 ? f.toExponential(0).replace("e+", "e") : f.toLocaleString("en-US"));
const capLabel = (t) => (t >= 1e6 ? t / 1e6 + " Pbps" : t >= 1000 ? t / 1000 + " Tbps" : t + " Gbps");

function familyTable(family, a) {
  const rows = a.factors.map((f) => {
    const term = terminalForFactor(f, a);
    const cells = a.capsGbps.map((t) => {
      const fleet = fleetFor(family, t, f, a);
      const cost = programCostB(family, t, f, term, a);
      const flags = cellFlags(family, t, f, fleet, a);
      const mark = flags.length ? ` <span class="ftrade-flag" title="${flags.join("; ")}">⚑</span>` : "";
      return `<td>${fmt(cost.S)} sats<br>${fmtB(cost.totalB)}${mark}</td>`;
    }).join("");
    return `<tr><td>${fmtF(f)}</td>${cells}</tr>`;
  }).join("");
  const caps = a.capsGbps.map((t) => `<th>${capLabel(t)}</th>`).join("");
  const title = family === "concentric"
    ? "Concentric rings"
    : `Transfer rings — R&nbsp;=&nbsp;<input type="number" class="ftrade-inline" data-key="ringCount"
         value="${a.ringCount}" min="1" step="1" title="Transfer ring count (default 2)">`;
  return `<h3>${title}</h3>
    <table><thead><tr><th>Laser factor</th>${caps}</tr></thead><tbody>${rows}</tbody></table>`;
}

function ladderTable(a) {
  const rows = a.factors.map((f) => {
    const t = terminalForFactor(f, a);
    return `<tr><td>${fmtF(f)}</td>
      <td>${Math.round(t.apertureMm)} mm</td>
      <td>${t.optW < 10 ? t.optW.toFixed(1) : Math.round(t.optW)} W opt / ${Math.round(t.elecW)} W elec</td>
      <td>${t.pcEngaged ? "photon-counting" : "coherent"}</td>
      <td>${Math.round(t.massKg)} kg</td>
      <td>$${(t.hwM + t.busM).toFixed(2)}M</td></tr>`;
  }).join("");
  return `<h3>First-terminal cost ladder (component model)</h3>
    <table><thead><tr><th>Laser factor</th><th>Aperture</th><th>Laser power</th><th>Receive</th><th>Mass</th><th>First terminal</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

function deployTable(a, term) {
  const secs = [
    ["concentric relay", a.termsConc], ["transfer rings", a.termsTransfer],
    ["planetary rings", a.termsPlanet], ["junction rings", a.termsJunction],
  ];
  const rows = secs.map(([name, k]) => {
    const satKg = a.satMassKg + k * Math.max(0, term.massKg - a.massKg);
    const d = deployFor(name, satKg, a);
    return `<tr><td>${name}</td><td>${d.dv.toFixed(2)} km/s</td>
      <td>${Math.round(satKg)} kg</td><td>${d.n}</td><td>${d.tankers}</td>
      <td>${(100 * d.launchesPerSat).toFixed(1)}</td></tr>`;
  }).join("");
  return `<h3>Deployment model per section (terminals at the ×100 rung)</h3>
    <table><thead><tr><th>Section</th><th>Starship burn from LEO</th><th>Sat mass</th>
    <th>Sats / flight</th><th>Tankers / flight</th><th>Launches / 100 sats</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

const FIELDS = [
  ["maxChannels", "Channels per terminal, max", 1,
   "One channel carries 100 Gbps. Not physics — an electronics knob. Demonstrated beyond one channel: " +
   "TBIRD 200 Gbps from a CubeSat, NICT 2 Tbps with small flight-class terminals (2025), DLR 13.16 Tbps over " +
   "10.45 km by 54-channel WDM; ESA HydRON targets Tbps ISLs. Each extra channel is priced as one more " +
   "transceiver chain behind the same telescope. A link that would need more channels than this is built " +
   "as parallel rings instead."],
  ["launchFirstM", "First flight ($M)", 1,
   "Matches the economics panel's launch-cost slider default ($20M first Starship-class flight). " +
   "Kept at $20M for the larger V4 vehicle."],
  ["satMassKg", "Satellite mass class (kg)", 100],
  ["leoPayloadT", "Payload to LEO per launch (t)", 10,
   "Also a tanker's propellant delivery per launch. Default 200 t: the announced target of Starship V4, " +
   "fully reusable (not flown yet). Starship V3 is about 100 t."],
  ["starshipDryT", "Starship dry mass (t)", 10,
   "Not published for V4. Default 170 t: the 120 t of the shorter ship scaled with the 40% stretch."],
  ["starshipPropCapT", "Starship propellant capacity (t)", 100,
   "About 2,600 t announced for the V4 ship: more than 60% above the 1,600 t of V3. " +
   "It caps the satellites one flight can carry through its burn and return."],
  ["starshipIspS", "Starship Isp (s)", 5],
  ["landingPropT", "Landing propellant reserve (t)", 5,
   "Kept for deorbit and landing. Default 30 t: the 20 t of the shorter ship scaled with its dry mass."],
  ["junctionSats", "Junction-ring satellites (transfer)", 500,
   "No closed form in the paper; the plane-node pair needs none (0). Counted at 2 terminals per satellite."],
  ["termVolM", "Terminal volume cost ($M)", 0.01],
  ["starlinkN0", "Volume learned over (units)", 1],
  ["wright", "Wright progress ratio", 0.01],
  ["apertureMm", "Baseline aperture (mm)", 1],
  ["laserW", "Baseline laser (W optical)", 0.5],
  ["betaD", "Telescope cost exponent βD", 0.05,
   "Space telescope assemblies ≈ D^1.8–2.0 (Stahl 2010; van Belle, Meinel & Meinel 2004); " +
   "ground observatories D^2.5–2.8 (Meinel 1979). Default 2.25 adds the pointing burden — " +
   "beamwidth ∝ λ/D, so aiming tightens as the aperture grows."],
  ["betaP", "Laser cost exponent βP", 0.1],
  ["rhoGain", "Photon-efficiency headroom ×", 0.01,
   "Gain in bits per photon over the ×1 baseline. Default 6.74: from the 0.074 bit per photon of the baseline " +
   "terminal (75 mm, 2 W, 100 Gbps at 3,000 km, aperture efficiency 0.55, 5 dB of losses) to 0.5 bit per photon " +
   "after coding, the value of the paper's link budget. Losses are kept at 5 dB."],
];

export function renderFTradePanel(body) {
  if (body.dataset.rendered) { refresh(body); return; }
  body.dataset.rendered = "1";
  const a = (body._assumptions = { ...DEFAULTS, shares: { ...DEFAULTS.shares } });

  const inputs = FIELDS.map(([key, label, step, tip]) =>
    `<label class="ftrade-field"${tip ? ` title="${tip}"` : ""}>${label}${tip ? " ⓘ" : ""}
       <input type="number" data-key="${key}" value="${a[key]}" step="${step}" min="0">
     </label>`).join("");

  body.innerHTML = `
    <div class="report ftrade">
      <p class="muted">Analytic technology-factor trade — <strong>scaling laws only, no simulation</strong>.
      Each family's fleet is the sum of its network sections' scaling laws, anchored at f = ×128
      (concentric relay: measured fit of delivered capacity, uniform placement, 5 terminals/sat · transfer rings: S²/R, 3 · planetary rings: 3 ·
      junction rings: 2), and capacities rescale linearly in f. Program cost = hardware + mass-aware launch
      under Wright's law, each product learned on its own count (bus on satellites, terminals on terminals). The first-terminal cost is rebuilt per f from components
      (telescope · laser · modulation · receiver · converter), un-learning the Starlink-class volume
      price back to a first unit. ⚑ marks cells with a note: parallel rings forced by the link limit, or a
      law used beyond its measured range (hover for which).</p>
      <div class="ftrade-form">
        ${inputs}
        <label class="ftrade-field ftrade-check">
          <input type="checkbox" data-key="includeLaunch"${a.includeLaunch ? " checked" : ""}> Include launch cost
        </label>
        <label class="ftrade-field ftrade-check">
          <input type="checkbox" data-key="legacyTerminals"${a.legacyTerminals ? " checked" : ""}> Flat $0.2M terminals (baseline comparison)
        </label>
        <div class="ftrade-field ftrade-check">
          <button type="button" class="btn ftrade-reset" title="Restore every assumption to the Starlink-anchored defaults">Reset to Starlink baseline</button>
        </div>
      </div>
      <div class="ftrade-out"></div>
    </div>`;

  body.querySelectorAll("input[data-key]").forEach((el) => {
    el.addEventListener("input", () => {
      const key = el.dataset.key;
      if (el.type === "checkbox") a[key] = el.checked;
      else if (el.value !== "" && isFinite(+el.value)) a[key] = +el.value;
      refresh(body);
    });
  });
  // The ring-count input lives inside the re-rendered output — delegate, and
  // restore focus after the refresh replaces the element under the cursor.
  body.querySelector(".ftrade-out").addEventListener("input", (e) => {
    if (e.target.dataset.key !== "ringCount") return;
    const v = parseInt(e.target.value, 10);
    if (v >= 1) a.ringCount = v;
    refresh(body);
    body.querySelector('input[data-key="ringCount"]').focus(); // number inputs don't support selection ranges
  });
  body.querySelector(".ftrade-reset").addEventListener("click", () => {
    Object.assign(a, DEFAULTS, { shares: { ...DEFAULTS.shares } });
    body.querySelectorAll("input[data-key]").forEach((el) => {
      if (el.type === "checkbox") el.checked = a[el.dataset.key];
      else el.value = a[el.dataset.key];
    });
    refresh(body);
  });
  refresh(body);
}

function refresh(body) {
  const a = body._assumptions;
  const out = body.querySelector(".ftrade-out");
  out.innerHTML =
    ladderTable(a) +
    deployTable(a, terminalForFactor(100, a)) +
    familyTable("concentric", a) +
    familyTable("transfer", a) +
    `<p class="muted">Anchors: Starlink-class ×1 baseline (monostatic ${DEFAULTS.apertureMm} mm-class,
     100 Gbps; volume price un-learned over ${fmt(a.starlinkN0)} units →
     first unit $${(a.termVolM * Math.pow(a.starlinkN0, -Math.log2(a.wright))).toFixed(2)}M).
     DSOC flight transceiver (22 cm, 4 W, photon-counting; program $206M) bounds the flagship end.
     Telescope cost exponent βD: space assemblies ≈ D^1.8–2.0 (Stahl 2010; van Belle,
     Meinel &amp; Meinel 2004), ground D^2.5–2.8 (Meinel 1979); the default adds the λ/D pointing
     burden. Terminal budget per satellite — concentric relay 5: two radial (relay chain), two
     azimuthal (in-ring links: aggregate parallel routes for an in-transit spacecraft; later the
     feeders into V2 transfer rings), one dedicated to in-transit spacecraft; transfer 3: two
     in-ring, one opportunistic (by position: planetary-ring junction / cross-ring link / spacecraft
     service); planetary rings 3; junction rings 2. Satellite bus, launch, planetary-ring and relay
     laws as in the paper's cost model. Launch mirrors the website's deployment model analytically:
     per section, the Starship gives the satellites the velocity change of the first Hohmann burn
     (transfer-family: the ellipse injection), flown from low Earth orbit: the burn is
     √(v_esc² + Δv²) − v_circ, 3.2 km/s for the Earth ring (escape, no excess), about 3.3 km/s for
     concentric rings and 3.6 km/s for transfer rings; with a symmetric return and a ${DEFAULTS.landingPropT} t landing
     reserve; the satellites fly the second burn, inclination, station-keeping and end-of-life return
     on their own electric propulsion; tanker count = mission propellant ÷ the per-launch payload;
     every launch (deploy + tanker) is priced under Wright's law.</p>`;
}
