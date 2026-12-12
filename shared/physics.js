// ============================================================
// FRAGLINE — shared physics helpers (no rendering deps)
// AABB collision resolution, raycasts vs world + players.
// Used identically by client (movement) and server (validation).
// ============================================================

export const PLAYER = {
  radius: 0.45, height: 1.8, eye: 1.62,
  crouchHeight: 1.2, crouchEye: 1.05,
  walkSpeed: 6.2, sprintSpeed: 8.6, crouchSpeed: 3.2, adsSpeed: 3.6,
  jumpVel: 7.2, gravity: 22, slideSpeed: 9.5,
};

// Resolve a capsule (treated as AABB) against world boxes.
// pos: {x,y,z} feet position. Returns corrected pos + grounded.
export function collide(pos, boxes, radius = PLAYER.radius, height = PLAYER.height) {
  let grounded = false;
  // 1) ground snap FIRST: landing on a box top must not be treated as a
  //    side collision (otherwise falling players get ejected sideways).
  if (pos.y <= 0.001) { pos.y = 0; grounded = true; }
  for (const b of boxes) {
    const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
    const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
    const top = b.y + b.h;
    if (pos.x > minX - radius * 0.6 && pos.x < maxX + radius * 0.6 &&
        pos.z > minZ - radius * 0.6 && pos.z < maxZ + radius * 0.6 &&
        pos.y <= top && pos.y > top - 0.6) {
      pos.y = top; grounded = true;
    }
  }
  // 2) horizontal push-out against boxes the body actually overlaps.
  //    Skip boxes whose top is at/above the feet (standing on them).
  for (const b of boxes) {
    const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
    const minY = b.y, maxY = b.y + b.h;
    const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
    if (pos.y >= maxY - 0.01) continue; // standing on top
    const cx = Math.max(minX, Math.min(pos.x, maxX));
    const cz = Math.max(minZ, Math.min(pos.z, maxZ));
    const dx = pos.x - cx, dz = pos.z - cz;
    const distSq = dx * dx + dz * dz;
    const feetY = pos.y, headY = pos.y + height;
    if (headY <= minY || feetY >= maxY) continue; // vertical separation
    if (distSq < radius * radius) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        // center inside box footprint: push out along smallest penetration axis
        const px = Math.min(pos.x - minX, maxX - pos.x);
        const pz = Math.min(pos.z - minZ, maxZ - pos.z);
        if (px < pz) pos.x += (pos.x - (minX + maxX) / 2 > 0 ? px : -px);
        else pos.z += (pos.z - (minZ + maxZ) / 2 > 0 ? pz : -pz);
      }
    }
  }
  return grounded;
}

// Step-up assist: if blocked horizontally but a box top is within stepHeight
// above feet, lift onto it (ramps / low crates feel smooth).
export function tryStepUp(pos, vel, boxes, stepHeight = 0.55) {
  const probe = { x: pos.x + vel.x * 0.05, y: pos.y, z: pos.z + vel.z * 0.05 };
  for (const b of boxes) {
    const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
    const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
    const top = b.y + b.h;
    if (probe.x > minX && probe.x < maxX && probe.z > minZ && probe.z < maxZ &&
        top > pos.y && top - pos.y <= stepHeight) {
      pos.y = top;
      return true;
    }
  }
  return false;
}

// Ray vs AABB list. Returns { dist, box } of nearest hit or null.
export function raycastWorld(origin, dir, boxes, maxDist = 300) {
  let best = null, bestDist = maxDist;
  for (const b of boxes) {
    const min = { x: b.x - b.w / 2, y: b.y, z: b.z - b.d / 2 };
    const max = { x: b.x + b.w / 2, y: b.y + b.h, z: b.z + b.d / 2 };
    const t = rayAABB(origin, dir, min, max);
    if (t !== null && t < bestDist && t >= 0) { bestDist = t; best = b; }
  }
  return best ? { dist: bestDist, box: best } : null;
}

function rayAABB(o, d, min, max) {
  let tmin = 0, tmax = Infinity;
  for (const ax of ['x', 'y', 'z']) {
    if (Math.abs(d[ax]) < 1e-9) {
      if (o[ax] < min[ax] || o[ax] > max[ax]) return null;
    } else {
      let t1 = (min[ax] - o[ax]) / d[ax];
      let t2 = (max[ax] - o[ax]) / d[ax];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

// Ray vs player capsule approximated as two spheres (head + body).
// player: { pos:{x,y,z} feet, crouch:bool }
// Returns { dist, head:bool } or null.
export function raycastPlayer(origin, dir, player, maxDist = 300) {
  const h = player.crouch ? PLAYER.crouchHeight : PLAYER.height;
  const headC = { x: player.pos.x, y: player.pos.y + h - 0.12, z: player.pos.z };
  const bodyC = { x: player.pos.x, y: player.pos.y + h * 0.5, z: player.pos.z };
  const tHead = raySphere(origin, dir, headC, 0.22);
  const tBody = raySphere(origin, dir, bodyC, player.crouch ? 0.42 : 0.5);
  let best = null;
  if (tHead !== null && tHead < maxDist) best = { dist: tHead, head: true };
  if (tBody !== null && tBody < maxDist && (!best || tBody < best.dist)) best = { dist: tBody, head: false };
  return best;
}

function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
