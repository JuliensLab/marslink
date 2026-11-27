// simShipNetwork.js
//
// Network extension at the constellation edge by in-transit ships.
//
// Ships extend the relay network only by attaching to something already
// connected to the Earth↔Mars backbone — either a backbone node with a spare
// laser port, or a ship that is itself already rooted. They never attach to a
// not-yet-rooted ship, so no isolated ship-to-ship islands can form. A link
// costs one laser port on each endpoint; a ship with N ports spends one to
// connect upstream and can then serve (N-1) further ships:
//   1 port → leaf, 2 ports → relays one more, 3 ports → junction to two.
//
// Allocation is a Prim-like frontier growth: repeatedly take the shortest
// feasible link from the rooted frontier (any rooted node with a free port) to
// an unrooted ship (with a free port), allocate it, and move that ship into the
// frontier. Ships that can never reach the frontier are left unconnected — a
// measured "no link this snapshot" outcome, not an island.
//
// Pure geometry/graph logic; feasibility (max range, solar blinding) is injected
// so this stays decoupled from the link-budget / topology layers.

const AU = 1; // positions are already in AU; kept for readability

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * @param {Object} params
 * @param {Array<{id:*, position:{x,y,z}, freePorts:number}>} params.rootedNodes
 *   Backbone anchors already connected to BOTH Earth and Mars (Earth, Mars, and
 *   backbone sats in the connected component) that have a spare port. `freePorts`
 *   is how many of their ports are still available after the backbone is built.
 * @param {Array<{id:*, position:{x,y,z}, ports:number}>} params.shipNodes
 *   In-transit ships to attach. `ports` is the global per-ship terminal count (1–3).
 * @param {number} [params.maxRangeAU=Infinity]  Laser max link distance (AU).
 * @param {(aPos,bPos)=>boolean} [params.feasible]  Extra feasibility test
 *   (e.g. not solar-blinded). Defaults to range-only.
 * @returns {{
 *   links: Array<{from:*, to:*, distanceAU:number}>,   // to = the attached ship
 *   attachment: Map<*, {parent:*, distanceAU:number, depth:number}>, // shipId → uplink
 *   connected: Array<*>,    // ship ids that reached the backbone
 *   unconnected: Array<*>,  // ship ids left with no path (no island formed)
 * }}
 */
export function allocateShipNetwork({ rootedNodes, shipNodes, maxRangeAU = Infinity, feasible }) {
  // Same rule as before — repeatedly take the globally shortest feasible link
  // from a rooted node with a free port to an unrooted ship — computed as
  // Prim's algorithm with lazy keys instead of re-scanning every (rooted node,
  // ship) pair at every step. The pair scan cost steps × nodes × ships: fine
  // for the few dozen ships it was written for, minutes for a fleet of 1,000
  // against 10⁴–10⁵ relay satellites.
  //   key[ship] = distance to its nearest rooted node that still has a port.
  //   A key can go stale only upward (its node ran out of ports), so it stays
  //   a lower bound: the ship with the smallest key is re-scanned if stale and
  //   attached if not, which is exactly the globally shortest link.
  // Backbone nodes sit in a 2-D grid (the fleet and the relays are nearly
  // coplanar; z still enters every distance) so a re-scan looks only nearby.
  const R = rootedNodes.length, S = shipNodes.length;
  const range2 = maxRangeAU * maxRangeAU;
  const bx = new Float64Array(R), by = new Float64Array(R), bz = new Float64Array(R);
  const bPorts = new Int32Array(R);
  for (let i = 0; i < R; i++) {
    const n = rootedNodes[i];
    bx[i] = n.position.x; by[i] = n.position.y; bz[i] = n.position.z; bPorts[i] = n.freePorts;
  }
  const G = 0.02; // grid cell, AU
  const grid = new Map();
  const cellKey = (cx, cy) => cx * 100003 + cy;
  for (let i = 0; i < R; i++) {
    if (bPorts[i] <= 0) continue;
    const k = cellKey(Math.floor(bx[i] / G), Math.floor(by[i] / G));
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push(i);
  }
  const maxShell = Number.isFinite(maxRangeAU) ? Math.ceil(maxRangeAU / G) + 1 : 400;

  const sx = new Float64Array(S), sy = new Float64Array(S), sz = new Float64Array(S);
  const sLeft = new Int32Array(S);          // ports left on an ATTACHED ship
  const sDepth = new Int32Array(S);
  const attached = new Uint8Array(S);
  for (let j = 0; j < S; j++) { const p = shipNodes[j].position; sx[j] = p.x; sy[j] = p.y; sz[j] = p.z; }
  const withPorts = [];                     // attached ships that still have a free port
  // best[j]: nearest rooted node with a port. kind 0 = backbone node, 1 = ship.
  const bestD2 = new Float64Array(S).fill(Infinity), bestIdx = new Int32Array(S).fill(-1), bestKind = new Uint8Array(S);
  const ok = (ax, ay, az, j) => !feasible || feasible({ x: ax, y: ay, z: az }, shipNodes[j].position);

  const scan = (j) => {
    let d2 = Infinity, idx = -1, kind = 0;
    const cx = Math.floor(sx[j] / G), cy = Math.floor(sy[j] / G);
    for (let shell = 0; shell <= maxShell; shell++) {
      // Nothing in this shell or beyond can beat a hit closer than the shell's inner edge.
      const inner = (shell - 1) * G;
      if (idx >= 0 && inner > 0 && d2 <= inner * inner) break;
      if (inner > 0 && inner * inner > range2) break;
      for (let dx = -shell; dx <= shell; dx++) {
        const edge = Math.abs(dx) === shell;
        for (let dy = -shell; dy <= shell; dy += edge ? 1 : 2 * shell || 1) {
          const a = grid.get(cellKey(cx + dx, cy + dy));
          if (!a) continue;
          for (let q = 0; q < a.length; q++) {
            const i = a[q];
            if (bPorts[i] <= 0) continue;
            const ex = bx[i] - sx[j], ey = by[i] - sy[j], ez = bz[i] - sz[j];
            const e2 = ex * ex + ey * ey + ez * ez;
            if (e2 < d2 && e2 <= range2 && ok(bx[i], by[i], bz[i], j)) { d2 = e2; idx = i; kind = 0; }
          }
        }
      }
    }
    for (let q = 0; q < withPorts.length; q++) {
      const s = withPorts[q];
      if (sLeft[s] <= 0) continue;
      const ex = sx[s] - sx[j], ey = sy[s] - sy[j], ez = sz[s] - sz[j];
      const e2 = ex * ex + ey * ey + ez * ez;
      if (e2 < d2 && e2 <= range2 && ok(sx[s], sy[s], sz[s], j)) { d2 = e2; idx = s; kind = 1; }
    }
    bestD2[j] = d2; bestIdx[j] = idx; bestKind[j] = kind;
  };
  for (let j = 0; j < S; j++) scan(j);

  const links = [];
  const attachment = new Map();
  const connected = [];
  let pendingCount = S;
  while (pendingCount > 0) {
    let j = -1, d2 = Infinity;
    for (let q = 0; q < S; q++) if (!attached[q] && bestIdx[q] >= 0 && bestD2[q] < d2) { d2 = bestD2[q]; j = q; }
    if (j < 0) break; // remaining ships cannot reach the frontier → unconnected
    const idx = bestIdx[j], kind = bestKind[j];
    const portsLeft = kind === 0 ? bPorts[idx] : sLeft[idx];
    if (portsLeft <= 0) { scan(j); continue; } // stale key: its node has no port left
    // Spend a port on each endpoint.
    let parentId, parentDepth;
    if (kind === 0) { bPorts[idx] -= 1; parentId = rootedNodes[idx].id; parentDepth = 0; }
    else { sLeft[idx] -= 1; parentId = shipNodes[idx].id; parentDepth = sDepth[idx]; }
    const d = Math.sqrt(d2);
    const ship = shipNodes[j];
    links.push({ from: parentId, to: ship.id, distanceAU: d });
    attachment.set(ship.id, { parent: parentId, distanceAU: d, depth: parentDepth + 1 });
    connected.push(ship.id);
    attached[j] = 1; pendingCount--;
    sDepth[j] = parentDepth + 1;
    sLeft[j] = ship.ports - 1;
    if (sLeft[j] > 0) {
      // The ship joins the frontier: it may now be the nearest rooted node of others.
      withPorts.push(j);
      for (let q = 0; q < S; q++) {
        if (attached[q]) continue;
        const ex = sx[j] - sx[q], ey = sy[j] - sy[q], ez = sz[j] - sz[q];
        const e2 = ex * ex + ey * ey + ez * ez;
        if (e2 < bestD2[q] && e2 <= range2 && ok(sx[j], sy[j], sz[j], q)) { bestD2[q] = e2; bestIdx[q] = j; bestKind[q] = 1; }
      }
    }
  }
  const unconnected = [];
  for (let q = 0; q < S; q++) if (!attached[q]) unconnected.push(shipNodes[q].id);
  return { links, attachment, connected, unconnected };
}

/**
 * Trace a connected ship's access chain up to its backbone root, returning the
 * ordered hop distances (AU). Lets the link layer compute the access-path
 * latency (Σ light-time) and the bottleneck capacity (min over hops), so a
 * relay ship correctly shares its uplink with everything behind it.
 *
 * @param {*} shipId
 * @param {Map} attachment  from allocateShipNetwork
 * @returns {{ hops: number[], rootId:* }|null}  null if the ship is unconnected
 */
export function accessChain(shipId, attachment) {
  if (!attachment.has(shipId)) return null;
  const hops = [];
  let cur = shipId;
  let guard = 0;
  while (attachment.has(cur) && guard++ < 10000) {
    const a = attachment.get(cur);
    hops.push(a.distanceAU);
    cur = a.parent;
  }
  return { hops, rootId: cur }; // cur is the first non-ship (backbone) ancestor
}

/**
 * Ship-to-ship links for a fleet whose ships each keep `ports` terminals for
 * other ships (a ship's remaining terminal points at the relay network and is
 * allocated separately).
 *
 * Shortest pairs first; a ship takes at most `ports` links, and a link that
 * would only close a loop among ships already joined is skipped, so that every
 * link extends the network. With two terminals per ship the result is a chain
 * running along the convoy (several chains if the fleet is split beyond range).
 *
 * @returns {Array<{from:string, to:string, distanceAU:number}>}
 */
export function allocateShipMesh({ shipNodes, ports = 2, maxRangeAU = Infinity, feasible }) {
  const S = shipNodes.length;
  if (S < 2 || ports < 1) return [];
  const range2 = maxRangeAU * maxRangeAU;
  const x = new Float64Array(S), y = new Float64Array(S), z = new Float64Array(S);
  for (let i = 0; i < S; i++) { const q = shipNodes[i].position; x[i] = q.x; y[i] = q.y; z[i] = q.z; }
  // All pairs within range (half a million for 1,000 ships), shortest first.
  const P = (S * (S - 1)) / 2;
  const d2 = new Float64Array(P), pi = new Int32Array(P), pj = new Int32Array(P);
  let n = 0;
  for (let i = 0; i < S; i++) {
    for (let j = i + 1; j < S; j++) {
      const dx = x[i] - x[j], dy = y[i] - y[j], dz = z[i] - z[j], e = dx * dx + dy * dy + dz * dz;
      if (e <= range2) { d2[n] = e; pi[n] = i; pj[n] = j; n++; }
    }
  }
  const order = new Uint32Array(n);
  for (let k = 0; k < n; k++) order[k] = k;
  order.sort((a, b) => d2[a] - d2[b] || a - b);
  const left = new Int32Array(S).fill(ports);
  const parent = new Int32Array(S);
  for (let i = 0; i < S; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const links = [];
  for (let q = 0; q < n && links.length < S - 1; q++) {
    const k = order[q], i = pi[k], j = pj[k];
    if (left[i] <= 0 || left[j] <= 0) continue;
    const ri = find(i), rj = find(j);
    if (ri === rj) continue;
    if (feasible && !feasible(shipNodes[i].position, shipNodes[j].position)) continue;
    parent[ri] = rj; left[i]--; left[j]--;
    links.push({ from: shipNodes[i].id, to: shipNodes[j].id, distanceAU: Math.sqrt(d2[k]) });
  }
  return links;
}
