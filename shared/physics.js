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

// Check if standing capsule fits cleanly without hitting an overhead box
export function hasHeadroom(pos, boxes, radius = PLAYER.radius, height = PLAYER.height) {
  const r = radius * 0.85;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.solid === false) continue;
    const minX = b.x - b.w * 0.5, maxX = b.x + b.w * 0.5;
    const minY = b.y, maxY = b.y + b.h;
    const minZ = b.z - b.d * 0.5, maxZ = b.z + b.d * 0.5;
    if (pos.x + r <= minX || pos.x - r >= maxX) continue;
    if (pos.z + r <= minZ || pos.z - r >= maxZ) continue;
    if (pos.y + height > minY + 0.02 && pos.y + PLAYER.crouchHeight <= maxY - 0.02) {
      return false;
    }
  }
  return true;
}

// Resolve a capsule (treated as AABB) against world boxes.
// pos: {x,y,z} feet position. Optionally clips `vel` along collided normals.
// Returns grounded boolean.
export function collide(pos, boxes, radius = PLAYER.radius, height = PLAYER.height, vel = null) {
  let grounded = false;

  // 1) ground snap FIRST: landing on floor or box top
  if (pos.y <= 0.001) {
    pos.y = 0;
    if (vel && vel.y < 0) vel.y = 0;
    grounded = true;
  }

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.solid === false) continue;
    const minX = b.x - b.w * 0.5, maxX = b.x + b.w * 0.5;
    const minZ = b.z - b.d * 0.5, maxZ = b.z + b.d * 0.5;
    const minY = b.y, top = b.y + b.h;
    if (pos.x <= minX - radius * 0.6 || pos.x >= maxX + radius * 0.6) continue;
    if (pos.z <= minZ - radius * 0.6 || pos.z >= maxZ + radius * 0.6) continue;

    // Snap to top surface only when near top and not climbing up through an overhang's underside
    const minSnapY = minY + Math.min(b.h * 0.35, 0.3);
    if (pos.y <= top + 0.01 && pos.y >= top - 0.55 && pos.y >= minSnapY - 0.01 && (!vel || vel.y <= 1.2)) {
      pos.y = top;
      if (vel && vel.y < 0) vel.y = 0;
      grounded = true;
      continue;
    }

    // Ceiling push-down when jumping into the underside of an overpass/box
    const headPen = (pos.y + height) - minY;
    if (pos.y < minY && headPen > 0 && headPen < 0.55 && (!vel || vel.y > 0)) {
      pos.y = Math.max(0, minY - height);
      if (vel && vel.y > 0) vel.y = 0;
    }
  }

  // 2) horizontal push-out against overlapping boxes with tangential velocity clipping
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.solid === false) continue;
      const minX = b.x - b.w * 0.5, maxX = b.x + b.w * 0.5;
      const minY = b.y, maxY = b.y + b.h;
      const minZ = b.z - b.d * 0.5, maxZ = b.z + b.d * 0.5;
      if (pos.y >= maxY - 0.01 || pos.y + height <= minY + 0.03) continue;

      const cx = Math.max(minX, Math.min(pos.x, maxX));
      const cz = Math.max(minZ, Math.min(pos.z, maxZ));
      const dx = pos.x - cx, dz = pos.z - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radius * radius) continue;

      let nx = 0, nz = 0, push = 0;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        push = radius - dist;
        nx = dx / dist;
        nz = dz / dist;
      } else {
        const px1 = pos.x - minX, px2 = maxX - pos.x;
        const pz1 = pos.z - minZ, pz2 = maxZ - pos.z;
        const m = Math.min(px1, px2, pz1, pz2);
        if (m === px1) { nx = -1; push = px1 + radius; }
        else if (m === px2) { nx = 1; push = px2 + radius; }
        else if (m === pz1) { nz = -1; push = pz1 + radius; }
        else { nz = 1; push = pz2 + radius; }
      }
      pos.x += nx * push;
      pos.z += nz * push;
      if (vel) {
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          vel.x -= vn * nx;
          vel.z -= vn * nz;
        }
      }
    }
  }

  return grounded;
}

// Step-up assist: if blocked horizontally but a box top is within stepHeight
// above feet and has headroom above it, lift smoothly and return step height dy (> 0).
export function tryStepUp(pos, vel, boxes, stepHeight = 0.55, radius = PLAYER.radius, height = PLAYER.height) {
  const speed = Math.hypot(vel.x, vel.z);
  if (speed < 0.2 || vel.y > 2.0) return 0;

  const dirX = vel.x / speed, dirZ = vel.z / speed;
  const reach = radius * 0.85 + Math.min(speed * 0.04, 0.28);
  const px = pos.x + dirX * reach;
  const pz = pos.z + dirZ * reach;
  const pr = radius * 0.5;

  let bestTop = -1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.solid === false) continue;
    const minX = b.x - b.w * 0.5, maxX = b.x + b.w * 0.5;
    const minZ = b.z - b.d * 0.5, maxZ = b.z + b.d * 0.5;
    const top = b.y + b.h;
    if (px + pr <= minX || px - pr >= maxX) continue;
    if (pz + pr <= minZ || pz - pr >= maxZ) continue;
    if (top > pos.y + 0.01 && top - pos.y <= stepHeight) {
      if (bestTop < 0 || top < bestTop) bestTop = top;
    }
  }

  if (bestTop <= pos.y) return 0;

  // Confirm overhead clearance on top of the step
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.solid === false) continue;
    const minX = b.x - b.w * 0.5, maxX = b.x + b.w * 0.5;
    const minZ = b.z - b.d * 0.5, maxZ = b.z + b.d * 0.5;
    const minY = b.y, maxY = b.y + b.h;
    if (px + radius * 0.65 <= minX || px - radius * 0.65 >= maxX) continue;
    if (pz + radius * 0.65 <= minZ || pz - radius * 0.65 >= maxZ) continue;
    if (bestTop + height > minY + 0.02 && bestTop < maxY - 0.02) return 0;
  }

  const dy = bestTop - pos.y;
  pos.y = bestTop;
  if (vel.y < 0) vel.y = 0;
  return dy;
}

// Ray vs AABB list. Returns { dist, box } of nearest hit or null.
export function raycastWorld(origin, dir, boxes, maxDist = 300) {
  let best = null, bestDist = maxDist;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.solid === false) continue;
    const min = { x: b.x - b.w * 0.5, y: b.y, z: b.z - b.d * 0.5 };
    const max = { x: b.x + b.w * 0.5, y: b.y + b.h, z: b.z + b.d * 0.5 };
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

// Ray vs player capsule approximated with head, chest, torso and leg spheres.
// player: { pos:{x,y,z} feet, crouch:bool }
// Returns { dist, head:bool } or null.
export function raycastPlayer(origin, dir, player, maxDist = 300) {
  const h = player.crouch ? PLAYER.crouchHeight : PLAYER.height;
  const hitSpheres = [
    { c: { x: player.pos.x, y: player.pos.y + h - 0.12, z: player.pos.z }, r: 0.22, head: true },
    { c: { x: player.pos.x, y: player.pos.y + h * 0.72, z: player.pos.z }, r: 0.36, head: false },
    { c: { x: player.pos.x, y: player.pos.y + h * 0.45, z: player.pos.z }, r: 0.44, head: false },
    { c: { x: player.pos.x, y: player.pos.y + h * 0.20, z: player.pos.z }, r: 0.34, head: false },
  ];
  let best = null;
  for (let i = 0; i < hitSpheres.length; i++) {
    const s = hitSpheres[i];
    const t = raySphere(origin, dir, s.c, s.r);
    if (t !== null && t < maxDist && (!best || t < best.dist)) {
      best = { dist: t, head: s.head };
    }
  }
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
