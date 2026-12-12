// FRAGLINE unit tests: physics + animation state machine
import { collide, raycastWorld, raycastPlayer, PLAYER } from '../shared/physics.js';
import { getMap } from '../shared/maps.js';
import { getWeapon } from '../shared/weapons.js';
import { Animator } from '../client/src/animator.js';
import * as THREE from 'three';

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++; };

// --- collision: fall to ground ---
let pos = { x: 0, y: 5, z: 0 };
let grounded = false;
for (let i = 0; i < 120; i++) {
  pos.y -= 0.2;
  grounded = collide(pos, []);
}
check('falls to ground plane', pos.y === 0 && grounded);

// --- collision: wall push-out ---
const map = getMap('foundry');
pos = { x: 0, y: 0, z: 0 }; // inside central furnace block footprint
collide(pos, map.boxes);
check('pushed out of central block', Math.abs(pos.x) > 6 || Math.abs(pos.z) > 6);

// --- stand on box top (fall onto it) ---
pos = { x: 0, y: 9, z: 0 }; // above central block (top y=7)
grounded = false;
for (let i = 0; i < 40 && !grounded; i++) { pos.y -= 0.25; grounded = collide(pos, map.boxes); }
check("lands on box top", grounded && Math.abs(pos.y - 8.2) < 0.01);

// --- raycast world ---
const hit = raycastWorld({ x: 0, y: 1, z: 30 }, { x: 0, y: 0, z: -1 }, map.boxes, 100);
check('raycast hits central block', !!hit && hit.dist < 25);
const miss = raycastWorld({ x: 0, y: 1, z: 30 }, { x: 0, y: 1, z: 0 }, map.boxes, 100);
check('raycast up misses', !miss);

// --- raycast player ---
const target = { pos: { x: 0, y: 0, z: -10 }, crouch: false };
const phit = raycastPlayer({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, target, 100);
check('raycast hits player body', !!phit && !phit.head);
const headHit = raycastPlayer({ x: 0, y: 1.68, z: 0 }, { x: 0, y: 0, z: -1 }, target, 100);
check('raycast hits head sphere', !!headHit && headHit.head);
const pmiss = raycastPlayer({ x: 5, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, target, 100);
check('raycast misses offset player', !pmiss);

// --- animator state machine ---
const rig = new THREE.Group();
const events = [];
const anim = new Animator(rig, e => events.push(e));
anim.setWeapon(getWeapon('vk7'));
check('starts idle', anim.current() === 'idle');

// reload has priority over idle and blocks shoot
anim.play('reload');
check('reload plays', anim.current() === 'reload');
check('reload is busy', anim.isBusy());
const blocked = anim.play('shoot');
check('shoot blocked during reload', blocked === false);

// run frames: reload should auto-return to idle
const ctx = { speed: 0, grounded: true, ads: 0, sprinting: false, mouseDX: 0, mouseDY: 0 };
for (let i = 0; i < 200; i++) anim.update(0.016, ctx);
check('reload completes back to idle', anim.current() === 'idle');
check('reload events fired', events.includes('reloadStart') && events.includes('reloadEnd'));

// sprint overrides idle
anim.play('sprint', { force: true });
check('sprint plays', anim.current() === 'sprint');
anim.update(0.016, { ...ctx, sprinting: false });
check('sprint exits when not sprinting', anim.current() === 'idle');

// inspect plays and returns
anim.play('inspect');
for (let i = 0; i < 200; i++) anim.update(0.016, ctx);
check('inspect completes', anim.current() === 'idle' && events.includes('inspect'));

// recoil impulse decays
anim.addRecoil(1);
const r0 = anim.recoil;
for (let i = 0; i < 60; i++) anim.update(0.016, ctx);
check('recoil decays', anim.recoil < r0 && anim.recoil >= 0);

// pose stays finite during all states
let finite = true;
for (const st of ['idle', 'equip', 'unequip', 'shoot', 'melee', 'reload', 'inspect', 'sprint']) {
  anim.play(st, { force: true });
  for (let i = 0; i < 30; i++) {
    anim.update(0.016, ctx);
    if (!isFinite(rig.position.x + rig.position.y + rig.position.z + rig.rotation.x)) finite = false;
  }
}
check('poses finite across all states', finite);

// per-weapon personality differs
const a1 = new Animator(new THREE.Group()); a1.setWeapon(getWeapon('vk7'));
const a2 = new Animator(new THREE.Group()); a2.setWeapon(getWeapon('mule12'));
check('weapons have distinct reload times', a1.anim.reload !== a2.anim.reload);
check('weapons have distinct recoil', a1.anim.recoilKick !== a2.anim.recoilKick);

console.log(failures === 0 ? '\nALL UNIT TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
