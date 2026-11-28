// simFlightController.js
//
// Main-thread orchestrator for the spacecraft-flight overlay. Owns the fleet
// config + computed ledger (simFleet) and produces per-frame render data
// (ship positions + transfer arcs) for the display, plus an on-demand
// extension-link computation (simShipLinks) when the constellation backbone is
// available. The fleet sim is cheap and deterministic, so it is recomputed only
// when its config changes; per-frame work is just propagating in-transit ships.

import { simulateFleet } from "./simFleet.js?v=5.68";
import { shipPositionAt, findDepartureWindows } from "./simTransfer.js?v=5.68";
import { extractRootedBackbone, buildShipNodes, computeShipAccessStats, multipathRates } from "./simShipLinks.js?v=5.68";
import { allocateShipMesh } from "./simShipNetwork.js?v=5.68";

// Default manufacturing ramp (interplanetary Starships built per year). The UI
// (editable chart) will overwrite this; it just makes the overlay show something
// out of the box.
function defaultManufacturing() {
  const m = {};
  for (let y = 2026; y <= 2040; y++) m[y] = Math.min(40, 4 + (y - 2026) * 3);
  return m;
}

export class SimFlightController {
  constructor() {
    this.enabled = true;
    this.showShips = true;  // ship markers (+ extension links)
    this.showPaths = true;  // transfer arcs
    this.config = {
      manufacturingByYear: defaultManufacturing(),
      returnFraction: 0.5,
      flightCap: 1000,
      sigmaDays: 10,
      portsPerShip: 2,
      seed: 1,
      simStart: new Date(Date.UTC(2025, 0, 1)),
      simEnd: new Date(Date.UTC(2050, 0, 1)),
    };
    this.fleet = null;
    this._arcCache = new Map(); // legKey → polyline [{x,y,z}]
    this._lastInTransit = [];
  }

  setEnabled(on) { this.enabled = !!on; }

  /** Merge partial config; invalidates the fleet so it recomputes lazily. */
  setConfig(partial) {
    Object.assign(this.config, partial);
    this.fleet = null;
    this._arcCache.clear();
  }

  /** (Re)build the fleet ledger from elements + config. Cheap; called lazily. */
  ensureFleet(earthEle, marsEle) {
    if (this.fleet || !earthEle || !marsEle) return;
    const c = this.config;
    this.fleet = simulateFleet({
      earth: earthEle, mars: marsEle,
      manufacturingByYear: c.manufacturingByYear,
      returnFraction: c.returnFraction, flightCap: c.flightCap,
      simStart: c.simStart, simEnd: c.simEnd, sigmaDays: c.sigmaDays, seed: c.seed,
    });
  }

  _arc(s) {
    const key = `${s.shipId}:${s.leg.departureDate.getTime()}`;
    let poly = this._arcCache.get(key);
    if (poly) return poly;
    poly = [];
    const N = 48;
    const dep = s.transfer.departureDate.getTime();
    const arr = s.transfer.arrivalDate.getTime();
    for (let i = 0; i <= N; i++) {
      const p = shipPositionAt(s.transfer, new Date(dep + ((arr - dep) * i) / N));
      poly.push({ x: p.x, y: p.y, z: p.z });
    }
    if (this._arcCache.size > 600) this._arcCache.clear();
    this._arcCache.set(key, poly);
    return poly;
  }

  /**
   * Per-frame render data: in-transit ship markers + their transfer arcs.
   * @param {Date} simDate
   * @returns {{ships:Array, arcs:Array, links:Array, count:number}}
   */
  getRenderData(simDate) {
    if (!this.enabled || !this.fleet) return { ships: [], arcs: [], links: [], count: 0 };
    const inTransit = this.fleet.shipsInTransitAt(simDate);
    this._lastInTransit = inTransit;
    const ships = this.showShips ? inTransit.map((s) => {
      const p = shipPositionAt(s.transfer, simDate);
      return { id: s.shipId, x: p.x, y: p.y, z: p.z, direction: s.direction, fraction: s.fraction, connected: undefined };
    }) : [];
    const arcs = this.showPaths ? inTransit.map((s) => this._arc(s)) : [];
    return { ships, arcs, links: [], count: inTransit.length };
  }

  /**
   * Optional: compute the ship extension network against the current backbone.
   * Returns extension links (in AU endpoints) + per-ship access stats. Call this
   * when the constellation topology is available (not necessarily every frame).
   *
   * @param {Object} p { planets, satellites, possibleLinks, simLinkBudget, simDate }
   */
  computeExtension({ planets, satellites, possibleLinks, simLinkBudget, simDate }) {
    if (!this.enabled || !this.fleet || !possibleLinks || !possibleLinks.length) {
      return { links: [], perShip: [], summary: { connected: 0, unconnected: 0, total: 0 } };
    }
    const inTransit = this.fleet.shipsInTransitAt(simDate);
    if (!inTransit.length) return { links: [], perShip: [], summary: { connected: 0, unconnected: 0, total: 0 } };

    const rooted = extractRootedBackbone({ planets, satellites, possibleLinks, simLinkBudget, planetPortBudget: 1e6 });
    const shipNodes = buildShipNodes(inTransit, simDate, this.config.portsPerShip);
    const res = computeShipAccessStats({ rooted, shipNodes, simLinkBudget, maxRangeAU: simLinkBudget.maxDistanceAU, possibleLinks });

    // Resolve allocator links (ids → AU endpoints) for drawing, priced per hop
    // from the endpoint distance (same budget as the chain stats) so the 3D
    // M/L link labels can annotate them.
    const posById = new Map();
    for (const r of rooted) posById.set(r.id, r.position);
    for (const n of shipNodes) posById.set(n.id, n.position);
    const links = res.alloc.links
      .map((l) => {
        const from = posById.get(l.from), to = posById.get(l.to);
        if (!from || !to) return null;
        const km = simLinkBudget.convertAUtoKM(Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z));
        return { from, to, gbpsCapacity: simLinkBudget.calculateGbps(km), latencySeconds: simLinkBudget.calculateLatencySeconds(km) };
      })
      .filter(Boolean);

    return { links, perShip: res.perShip, summary: res.summary };
  }
  /**
   * One self-contained fleet measurement for the archive. A fleet of `ships`
   * spacecraft, all launched on the Earth→Mars window that is in flight at
   * `simDate` (real transfer orbits, departures spread by `sigmaDays`), is
   * attached to the given backbone once per entry of `terminals`, the number of
   * laser terminals per ship:
   *   1 — one terminal, pointed at the relay network;
   *   3 — one terminal pointed at the relay network and two at other ships.
   * In both cases every ship points its network terminal at the nearest relay
   * satellite that has a terminal the backbone left free, one ship per free
   * terminal, shortest links first. With three terminals the ships are also
   * chained to their neighbours, so traffic can leave through any ship's link.
   * Does not touch this controller's own fleet or settings.
   *
   * Ships are served first (the best case): the relay network carries no other
   * traffic. Reported per fleet: the combined rate when every ship transmits at
   * once (a maximum flow from all ships to the planet), and per ship the rate of
   * its own link and what that link reaches at the planet on one route and on
   * several. With three terminals, also the rate of one ship transmitting alone
   * through its neighbours' links, on a sample of ships.
   */
  measureFleet({ earthEle, marsEle, planets, satellites, possibleLinks, simLinkBudget, simDate, ships = 300, terminals = [1, 3], sigmaDays = 10, seed = 1, sample = 12 }) {
    if (!earthEle || !marsEle || !possibleLinks || !possibleLinks.length) return null;
    const DAY = 86400000;
    // The window in flight at simDate: the last Earth→Mars departure before it.
    const wins = findDepartureWindows(earthEle, marsEle, new Date(simDate.getTime() - 500 * DAY), simDate);
    if (!wins.length) return null;
    const win = wins[wins.length - 1];
    const year = win.getUTCFullYear();
    const fleet = simulateFleet({
      earth: earthEle, mars: marsEle,
      manufacturingByYear: { [year]: ships },   // built on 1 January of the window's year, all launch at that window
      returnFraction: 0, flightCap: 1000,
      simStart: new Date(Date.UTC(year, 0, 1)), simEnd: new Date(simDate.getTime() + 800 * DAY),
      sigmaDays, seed,
    });
    const inTransit = fleet.shipsInTransitAt(simDate);
    const range = simLinkBudget.maxDistanceAU;
    const out = { date: simDate.toISOString(), window: win.toISOString().slice(0, 10), shipsBuilt: ships, shipsInTransit: inTransit.length,
      sigmaDays, seed, maxRangeAU: Number.isFinite(range) ? range : null, satellites: satellites.length, byTerminals: {} };
    if (!inTransit.length) return out;
    // Ships attach to relay satellites only (planetPortBudget 0): the planets'
    // own gateways are not part of what is being measured.
    const rooted = extractRootedBackbone({ planets, satellites, possibleLinks, simLinkBudget, planetPortBudget: 0 });
    const r3 = (v, scale) => (Number.isFinite(v) ? Math.round(v * scale * 1000) / 1000 : null);
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const rate = (au) => simLinkBudget.calculateGbps(simLinkBudget.convertAUtoKM(au));
    const kindOf = (id) => (id === "Earth" || id === "Mars" ? "planet" : id.startsWith("ring_earth") ? "earthRing" : id.startsWith("ring_mars") ? "marsRing" : id.startsWith("ring_jct") ? "junction" : "relay");
    // Where a ship can attach: relay satellites with a terminal the backbone left free.
    out.accessNodes = {};
    for (const n of rooted) {
      if (!(n.freePorts > 0)) continue;
      const a = (out.accessNodes[kindOf(n.ringName || n.id)] ||= { nodes: 0, ports: 0 });
      a.nodes++; a.ports += n.freePorts;
    }
    // One ship on its own link never loads a planetary ring, so for that figure
    // the ring counts as the planet (and saves walking thousands of ring hops).
    // A whole fleet can load it: the fleet figures go all the way to the planet.
    const isEarth = (id) => id === "Earth" || id.startsWith("ring_earth");
    const isMars = (id) => id === "Mars" || id.startsWith("ring_mars");
    const atEarth = (id) => id === "Earth";
    const atMars = (id) => id === "Mars";
    // Every ship's network terminal: the same allocation for all terminal counts.
    const shipNodes = buildShipNodes(inTransit, simDate, 1);
    const res = computeShipAccessStats({ rooted, shipNodes, simLinkBudget, maxRangeAU: range, possibleLinks });
    const own = res.perShip.filter((q) => q.connected);
    const reqs = own.map((q) => ({ rootId: q.rootId, limitGbps: q.capacityGbps }));
    const toEarth = multipathRates(possibleLinks, reqs, isEarth);
    const toMars = multipathRates(possibleLinks, reqs, isMars);
    const relayLinks = res.alloc.links.map((l) => ({ fromId: l.from, toId: l.to, gbpsCapacity: rate(l.distanceAU) }));
    const ownCap = new Map(res.alloc.links.map((l) => [l.to, rate(l.distanceAU)]));
    for (const t of terminals) {
      const mesh = t > 1 ? allocateShipMesh({ shipNodes, ports: t - 1, maxRangeAU: range }) : [];
      const meshLinks = mesh.map((l) => ({ fromId: l.from, toId: l.to, gbpsCapacity: rate(l.distanceAU) }));
      // Ships that can reach the relay network: through their own link or a neighbour's.
      const nb = new Map(shipNodes.map((n) => [n.id, []]));
      for (const l of mesh) { nb.get(l.from).push(l.to); nb.get(l.to).push(l.from); }
      const hops = new Map();
      let frontier = shipNodes.filter((n) => ownCap.has(n.id)).map((n) => n.id);
      for (const id of frontier) hops.set(id, 1);
      while (frontier.length) {
        const next = [];
        for (const id of frontier) for (const m of nb.get(id)) if (!hops.has(m)) { hops.set(m, hops.get(id) + 1); next.push(m); }
        frontier = next;
      }
      const reached = shipNodes.filter((n) => hops.has(n.id));
      // The whole fleet at once: every ship sending as much as it can.
      const feed = reached.map((n) => ({ fromId: "__fleet", toId: n.id, gbpsCapacity: 1e9 }));
      const whole = possibleLinks.concat(relayLinks, meshLinks, feed);
      const all = [{ rootId: "__fleet", limitGbps: 1e9 }];
      const entry = {
        total: shipNodes.length, connected: reached.length, ownLink: own.length,
        fleetToEarthMbps: reached.length ? r3(multipathRates(whole, all, atEarth)[0], 1000) : 0,
        fleetToMarsMbps: reached.length ? r3(multipathRates(whole, all, atMars)[0], 1000) : 0,
        rootKinds: own.reduce((m, q) => { const k = kindOf(q.rootId); m[k] = (m[k] || 0) + 1; return m; }, {}),
        relayLinkAU: res.alloc.links.map((l) => r4(l.distanceAU)),
        hops: reached.map((n) => hops.get(n.id)),
        capNetMbps: own.map((q) => r3(q.capacityGbps, 1000)),
        capEarthMbps: own.map((q) => r3(q.capEarthGbps, 1000)),
        capMarsMbps: own.map((q) => r3(q.capMarsGbps, 1000)),
        capEarthMultiMbps: own.map((q, i) => r3(toEarth[i], 1000)),
        capMarsMultiMbps: own.map((q, i) => r3(toMars[i], 1000)),
        latEarthSec: own.map((q) => r3(q.latEarthSec, 1)),
        latMarsSec: own.map((q) => r3(q.latMarsSec, 1)),
      };
      if (mesh.length) {
        entry.shipLinks = mesh.length;
        entry.shipLinkAU = mesh.map((l) => r4(l.distanceAU));
        // One ship transmitting alone, the others silent but relaying: limited by
        // its own terminals (its network link plus its links to neighbours).
        const step = Math.max(1, Math.floor(reached.length / Math.max(1, sample)));
        const picks = reached.filter((n, i) => i % step === 0).slice(0, sample);
        const out3 = new Map(shipNodes.map((n) => [n.id, ownCap.get(n.id) || 0]));
        for (const l of meshLinks) { out3.set(l.fromId, out3.get(l.fromId) + l.gbpsCapacity); out3.set(l.toId, out3.get(l.toId) + l.gbpsCapacity); }
        const net = possibleLinks.concat(relayLinks, meshLinks);
        const one = picks.map((n) => ({ rootId: n.id, limitGbps: out3.get(n.id) }));
        entry.aloneEarthMbps = Array.from(multipathRates(net, one, atEarth), (v) => r3(v, 1000));
        entry.aloneMarsMbps = Array.from(multipathRates(net, one, atMars), (v) => r3(v, 1000));
      }
      out.byTerminals[t] = entry;
    }
    return out;
  }
}
