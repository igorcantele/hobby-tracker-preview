import * as THREE from './three.module.min.js';
import {
  getWoodPlanksTexture,
  getBraidedRugTexture,
  getCushionTexture,
  matteMat,
} from './textures.js';
import {
  buildVillagerRig,
  applyRigAccessories,
  updateVillagerRig,
} from './villager_rig.js';
import {
  STUDIO_OVERRIDE_KEY,
  loadWorldCatalog,
  getActiveCatalog,
  parseHexColor,
  pickDialogue,
  getCharacterLoop,
} from './catalog.js';
import {
  buildProceduralItemMesh,
  animateProceduralItem,
} from './item_builder.js';
import {
  RoomPhysicsManager,
  getPlaceableItemCatalog,
} from './room_physics.js';

function damp(cur, target, speed, dt) {
  return cur + (target - cur) * (1 - Math.exp(-speed * dt));
}

function dampAngle(cur, target, speed, dt) {
  const diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
  return cur + diff * (1 - Math.exp(-speed * dt));
}

/** Fallback lighting presets if catalog hasn't finished loading yet. */
const FALLBACK_THEMES = {
  theme_greenhouse_day: {
    sky: '#cbe8e0', fog: '#d9eee5', hemiSky: '#fff8e6', hemiGround: '#8ea378', hemiInt: 1.05,
    sunColor: '#fff0cc', sunInt: 1.55, fillColor: '#dff2ff', fillInt: 0.45,
    sunbeamOpacity: 0.14, rain: false, exposure: 1.06,
  },
  theme_pond_night: {
    sky: '#16223d', fog: '#1a2845', hemiSky: '#6d8bc7', hemiGround: '#26324a', hemiInt: 0.78,
    sunColor: '#b8d4ff', sunInt: 0.85, fillColor: '#ffbe73', fillInt: 0.42,
    lanternInt: 3.4, exposure: 1.06,
  },
};

function createSoftBillboardTexture(drawFn, size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let _zzzTex = null;
let _heartTex = null;
let _sparkleTex = null;
let _glowTex = null;

function getZzzTex() {
  if (_zzzTex) return _zzzTex;
  _zzzTex = createSoftBillboardTexture((ctx, s) => {
    ctx.font = 'bold 74px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(58, 41, 31, 0.72)';
    ctx.strokeText('z', s / 2, s / 2 + 4);
    ctx.fillStyle = '#fffaf0';
    ctx.fillText('z', s / 2, s / 2 + 4);
  });
  return _zzzTex;
}

function getHeartTex() {
  if (_heartTex) return _heartTex;
  _heartTex = createSoftBillboardTexture((ctx, s) => {
    ctx.fillStyle = '#ff8c7a';
    ctx.strokeStyle = '#5c2c24';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.78);
    ctx.bezierCurveTo(s * 0.14, s * 0.54, s * 0.16, s * 0.22, s * 0.36, s * 0.22);
    ctx.bezierCurveTo(s * 0.45, s * 0.22, s * 0.5, s * 0.31, s * 0.5, s * 0.35);
    ctx.bezierCurveTo(s * 0.5, s * 0.31, s * 0.55, s * 0.22, s * 0.64, s * 0.22);
    ctx.bezierCurveTo(s * 0.84, s * 0.22, s * 0.86, s * 0.54, s * 0.5, s * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
  return _heartTex;
}

function getSparkleTex() {
  if (_sparkleTex) return _sparkleTex;
  _sparkleTex = createSoftBillboardTexture((ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#ffe994';
    ctx.strokeStyle = 'rgba(92, 62, 24, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(c, s * 0.12);
    ctx.quadraticCurveTo(c, c, s * 0.88, c);
    ctx.quadraticCurveTo(c, c, c, s * 0.88);
    ctx.quadraticCurveTo(c, c, s * 0.12, c);
    ctx.quadraticCurveTo(c, c, c, s * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
  return _sparkleTex;
}

function getGlowTex() {
  if (_glowTex) return _glowTex;
  _glowTex = createSoftBillboardTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255, 245, 200, 1.0)');
    g.addColorStop(0.35, 'rgba(255, 224, 130, 0.55)');
    g.addColorStop(1, 'rgba(255, 210, 100, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  return _glowTex;
}

/** Stylized fluffy Animal Crossing 3D tree. */
function makeAcTree(foliageColor = 0x76a862, trunkColor = 0x8f6240, scale = 1.0) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.20, 1.15, 10),
    matteMat(trunkColor, { roughness: 0.9 }),
  );
  trunk.position.y = 0.55;
  g.add(trunk);

  const leafMat = matteMat(foliageColor, { roughness: 0.86 });
  for (const [x, y, z, r] of [
    [0, 1.55, 0, 0.78],
    [-0.45, 1.25, 0.15, 0.54],
    [0.45, 1.25, -0.1, 0.56],
    [0.05, 1.25, 0.42, 0.52],
  ]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), leafMat);
    puff.position.set(x, y, z);
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}

// ---- REUSABLE SMART PROP BUILDERS (shared by Live Diorama + Design Studio Turntable!) ----

export function createTeaTableProp() {
  const teaTable = new THREE.Group();
  teaTable.userData = { propId: 'prop_tea_table', hitKind: 'prop' };

  const tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.54, 0.085, 24),
    matteMat(0xd6a168, { roughness: 0.68 }),
  );
  tableTop.position.y = 0.56;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  teaTable.add(tableTop);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.036, 0.56, 10),
      matteMat(0xb9824f, { roughness: 0.72 }),
    );
    leg.position.set(Math.cos(a) * 0.34, 0.28, Math.sin(a) * 0.34);
    leg.castShadow = true;
    teaTable.add(leg);
  }

  const ceramicMat = matteMat(0xfbf3e3, { roughness: 0.24 });
  const teapot = new THREE.Group();
  teapot.position.set(-0.14, 0.60, -0.05);
  const tpBody = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), ceramicMat);
  tpBody.scale.set(1.06, 0.88, 1.06);
  tpBody.position.y = 0.14;
  tpBody.castShadow = true;
  teapot.add(tpBody);
  const tpLid = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), matteMat(0x93b57d, { roughness: 0.3 }));
  tpLid.position.y = 0.30;
  teapot.add(tpLid);
  const tpSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.042, 0.18, 10), ceramicMat);
  tpSpout.position.set(0.19, 0.17, 0);
  tpSpout.rotation.z = -0.82;
  teapot.add(tpSpout);
  const tpHandle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 14), ceramicMat);
  tpHandle.position.set(-0.18, 0.16, 0);
  teapot.add(tpHandle);
  teaTable.add(teapot);

  const tableCup = new THREE.Group();
  tableCup.position.set(0.22, 0.60, 0.12);
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.10, 0.022, 16), ceramicMat);
  saucer.position.y = 0.011;
  tableCup.add(saucer);
  const cupObj = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.072, 0.12, 16), ceramicMat);
  cupObj.position.y = 0.075;
  cupObj.castShadow = true;
  tableCup.add(cupObj);
  const cupTea = new THREE.Mesh(new THREE.CircleGeometry(0.082, 12), matteMat(0x8bb66c, { roughness: 0.25 }));
  cupTea.rotation.x = -Math.PI / 2;
  cupTea.position.y = 0.128;
  tableCup.add(cupTea);
  teaTable.add(tableCup);

  const steamPuffs = [];
  const steamMat = matteMat(0xffffff, { roughness: 0.9, transparent: true, opacity: 0.45 });
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), steamMat.clone());
    teaTable.add(p);
    steamPuffs.push({ mesh: p, base: new THREE.Vector3(-0.14, 0.94, -0.05), offset: i / 4 });
  }
  return { group: teaTable, tableCup, steamPuffs };
}

export function createMonsteraProp() {
  const monstera = new THREE.Group();
  monstera.userData = { propId: 'prop_monstera', hitKind: 'prop' };

  const mPot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.27, 0.52, 18),
    matteMat(0xc96e4b, { roughness: 0.78 }),
  );
  mPot.position.y = 0.26;
  mPot.castShadow = true;
  mPot.receiveShadow = true;
  monstera.add(mPot);

  const mRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.052, 10, 20),
    matteMat(0xd47a57, { roughness: 0.76 }),
  );
  mRim.rotation.x = Math.PI / 2;
  mRim.position.y = 0.51;
  monstera.add(mRim);

  const mSoil = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), matteMat(0x523b2c, { roughness: 0.95 }));
  mSoil.rotation.x = -Math.PI / 2;
  mSoil.position.y = 0.505;
  monstera.add(mSoil);

  const monsteraLeaves = [];
  const leafColors = [0x4c8d4a, 0x5aa054, 0x3f7d40, 0x67ad5e];
  for (let i = 0; i < 7; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.50, 0);
    const angle = (i / 7) * Math.PI * 2 + 0.3;
    const height = 0.52 + (i % 3) * 0.22;
    const tilt = 0.35 + (i % 2) * 0.22;

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.030, height, 8),
      matteMat(0x4b8747, { roughness: 0.72 }),
    );
    stem.position.y = height / 2;
    pivot.add(stem);

    const leafMat = matteMat(leafColors[i % leafColors.length], { roughness: 0.42 });
    const leafBlade = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), leafMat);
    leafBlade.scale.set(1.12, 0.16, 1.32);
    leafBlade.position.set(0, height + 0.04, 0.16);
    leafBlade.rotation.x = 0.42;
    leafBlade.castShadow = true;
    pivot.add(leafBlade);

    pivot.rotation.y = angle;
    pivot.rotation.x = tilt;
    monstera.add(pivot);
    monsteraLeaves.push({ pivot, baseTilt: tilt, phase: i * 1.1 });
  }
  return { group: monstera, monsteraLeaves };
}

export function createCushionProp(variant = 'greenhouse') {
  const isPond = variant === 'pond';
  const cushion = new THREE.Group();
  cushion.userData = { propId: isPond ? 'prop_pond_cushion' : 'prop_cushion', hitKind: 'prop' };

  const body = new THREE.Group();
  const pillow = new THREE.Mesh(
    new THREE.SphereGeometry(isPond ? 0.54 : 0.56, 22, 14),
    matteMat(0xffffff, { map: getCushionTexture(variant), roughness: 0.94 }),
  );
  pillow.scale.set(1.06, 0.36, 1.02);
  pillow.position.y = 0.16;
  pillow.castShadow = true;
  pillow.receiveShadow = true;
  body.add(pillow);

  const btn = new THREE.Mesh(
    new THREE.CylinderGeometry(isPond ? 0.07 : 0.06, isPond ? 0.07 : 0.06, 0.04, 12),
    matteMat(isPond ? 0xf2dfa8 : 0xcf8363),
  );
  btn.position.y = 0.34;
  body.add(btn);

  if (!isPond) {
    const tasselMat = matteMat(0xe7d4b5, { roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const tas = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), tasselMat);
      tas.position.set(Math.cos(a) * 0.58, 0.08, Math.sin(a) * 0.56);
      body.add(tas);
    }
  }
  cushion.add(body);
  return { group: cushion, body };
}

export function createPondTeaTrayProp() {
  const teaTray = new THREE.Group();
  teaTray.userData = { propId: 'prop_pond_tea_tray', hitKind: 'prop' };

  const trayMat = matteMat(0x6e4f3a, { roughness: 0.74 });
  const trayBase = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.62), trayMat);
  trayBase.position.y = 0.24;
  trayBase.castShadow = true;
  trayBase.receiveShadow = true;
  teaTray.add(trayBase);

  for (const lx of [-0.34, 0.34]) {
    for (const lz of [-0.24, 0.24]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.07), trayMat);
      f.position.set(lx, 0.11, lz);
      teaTray.add(f);
    }
  }

  const miniLan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.085, 0.18, 14),
    matteMat(0xffd888, { roughness: 0.35, emissive: 0xffa638, emissiveIntensity: 1.1 }),
  );
  miniLan.position.set(-0.22, 0.37, -0.10);
  teaTray.add(miniLan);

  const trayCup = new THREE.Group();
  trayCup.position.set(0.18, 0.28, 0.06);
  const tCupMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.074, 0.12, 14),
    matteMat(0xf5ead6, { roughness: 0.25 }),
  );
  tCupMesh.position.y = 0.06;
  tCupMesh.castShadow = true;
  trayCup.add(tCupMesh);
  const tMatcha = new THREE.Mesh(new THREE.CircleGeometry(0.082, 12), matteMat(0x88b36a));
  tMatcha.rotation.x = -Math.PI / 2;
  tMatcha.position.y = 0.115;
  trayCup.add(tMatcha);
  teaTray.add(trayCup);

  const steamPuffs = [];
  const steamMat = matteMat(0xf4f8ff, { roughness: 0.9, transparent: true, opacity: 0.42 });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), steamMat.clone());
    teaTray.add(p);
    steamPuffs.push({ mesh: p, base: new THREE.Vector3(0.18, 0.46, 0.06), offset: i / 3 });
  }
  return { group: teaTray, trayCup, steamPuffs };
}

/** Builds any built-in Smart Prop standalone for the Design Studio 3D turntable. */
export function buildSmartPropPreview(propId) {
  switch (propId) {
    case 'prop_tea_table': {
      const p = createTeaTableProp();
      return {
        group: p.group,
        animate: (t) => {
          for (const s of p.steamPuffs) {
            const u = (t * 0.42 + s.offset) % 1.0;
            s.mesh.position.set(s.base.x + Math.sin(t * 2.2 + s.offset * 6) * 0.05, s.base.y + u * 0.46, s.base.z);
            s.mesh.scale.setScalar(0.5 + u * 1.1);
            s.mesh.material.opacity = Math.sin(u * Math.PI) * 0.42;
          }
        },
      };
    }
    case 'prop_monstera': {
      const p = createMonsteraProp();
      return {
        group: p.group,
        animate: (t) => {
          for (const lf of p.monsteraLeaves) {
            lf.pivot.rotation.x = lf.baseTilt + Math.sin(t * 3.0 + lf.phase) * 0.06;
          }
        },
      };
    }
    case 'prop_cushion': {
      const p = createCushionProp('greenhouse');
      return { group: p.group, animate: () => {} };
    }
    case 'prop_pond_tea_tray': {
      const p = createPondTeaTrayProp();
      return {
        group: p.group,
        animate: (t) => {
          for (const s of p.steamPuffs) {
            const u = (t * 0.40 + s.offset) % 1.0;
            s.mesh.position.set(s.base.x + Math.sin(t * 2 + s.offset * 5) * 0.04, s.base.y + u * 0.42, s.base.z);
            s.mesh.scale.setScalar(0.45 + u * 1.0);
            s.mesh.material.opacity = Math.sin(u * Math.PI) * 0.38;
          }
        },
      };
    }
    case 'prop_pond_cushion': {
      const p = createCushionProp('pond');
      return { group: p.group, animate: () => {} };
    }
    default:
      return null;
  }
}

/**
 * Builds the complete 3D Sunlit Greenhouse diorama + interactive Smart Props.
 */
export function buildGreenhouseDiorama({ includeDefaultProps = true } = {}) {
  const root = new THREE.Group();
  root.name = 'diorama_greenhouse';

  const woodTex = getWoodPlanksTexture('oak');
  woodTex.repeat.set(3.2, 2.8);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 9.5),
    matteMat(0xffffff, { map: woodTex, roughness: 0.78 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const rug = new THREE.Mesh(
    new THREE.CylinderGeometry(1.78, 1.82, 0.032, 36),
    matteMat(0xffffff, { map: getBraidedRugTexture(), roughness: 0.96 }),
  );
  rug.position.set(0, 0.016, 0.22);
  rug.receiveShadow = true;
  root.add(rug);

  const wallWoodMat = matteMat(0xefe4d0, { roughness: 0.88 });
  const frameWoodMat = matteMat(0xb07c4f, { roughness: 0.76 });
  const glassMat = new THREE.MeshBasicMaterial({
    color: 0xe6f7f2,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });

  const backWallGroup = new THREE.Group();
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.18, 0.22), wallWoodMat);
  backWall.position.set(0, 0.59, -2.35);
  backWall.receiveShadow = true;
  backWallGroup.add(backWall);

  const backSill = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.12, 0.36), frameWoodMat);
  backSill.position.set(0, 1.22, -2.28);
  backSill.castShadow = true;
  backSill.receiveShadow = true;
  backWallGroup.add(backSill);

  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 4.2), glassMat);
  backGlass.position.set(0, 3.3, -2.38);
  backWallGroup.add(backGlass);

  for (let x = -3.6; x <= 3.6; x += 1.2) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 4.5, 0.14), frameWoodMat);
    post.position.set(x, 3.4, -2.32);
    post.castShadow = true;
    backWallGroup.add(post);
  }
  for (const y of [2.55, 3.95, 5.15]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.10, 0.14), frameWoodMat);
    bar.position.set(0, y, -2.32);
    backWallGroup.add(bar);
  }
  root.add(backWallGroup);

  let leftSideWall = null;
  let rightSideWall = null;
  for (const side of [-1, 1]) {
    const sGroup = new THREE.Group();
    sGroup.position.set(side * 3.15, 0, -0.35);
    sGroup.rotation.y = -side * 0.35;

    const wain = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.18, 5.4), wallWoodMat);
    wain.position.set(0, 0.59, 0);
    wain.receiveShadow = true;
    sGroup.add(wain);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 5.5), frameWoodMat);
    sill.position.set(-side * 0.05, 1.22, 0);
    sGroup.add(sill);

    for (let z = -2.0; z <= 2.0; z += 1.35) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.4, 0.12), frameWoodMat);
      m.position.set(0, 3.35, z);
      sGroup.add(m);
    }
    const sGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 4.0), glassMat);
    sGlass.rotation.y = -side * (Math.PI / 2);
    sGlass.position.set(0, 3.25, 0);
    sGroup.add(sGlass);
    if (side === -1) leftSideWall = sGroup;
    if (side === 1) rightSideWall = sGroup;
    root.add(sGroup);
  }

  const meadow = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 14),
    matteMat(0x9bc77e, { roughness: 0.94 }),
  );
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(0, -0.06, -9.2);
  root.add(meadow);

  for (const [tx, tz, col, sc] of [
    [-2.4, -4.6, 0x72a85f, 1.08],
    [0.2, -5.6, 0x85b86a, 1.28],
    [2.5, -4.4, 0x6ea05a, 1.05],
    [-4.2, -6.2, 0x8bbf72, 1.35],
    [4.4, -6.0, 0x7cb066, 1.25],
  ]) {
    const tree = makeAcTree(col, 0x8a5f3c, sc);
    tree.position.set(tx, -0.05, tz);
    root.add(tree);
  }

  const roofGroup = new THREE.Group();
  const hangingPots = [];
  for (const [hx, hz, dropLen] of [[-1.35, -1.25, 0.85], [0.18, -1.55, 0.72], [1.45, -1.15, 0.92]]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 5.2), frameWoodMat);
    beam.position.set(hx, 4.95, -0.4);
    roofGroup.add(beam);

    const hanger = new THREE.Group();
    hanger.position.set(hx, 4.88, hz);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, dropLen, 8), matteMat(0xc5a87e));
    cord.position.y = -dropLen / 2;
    hanger.add(cord);

    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.16, 0.24, 14),
      matteMat(0xc87451, { roughness: 0.82 }),
    );
    pot.position.y = -dropLen - 0.10;
    pot.castShadow = true;
    hanger.add(pot);

    const fernMat = matteMat(0x6da658, { roughness: 0.78 });
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), fernMat);
      frond.scale.set(1.35, 0.52, 0.78);
      frond.position.set(Math.cos(a) * 0.22, -dropLen - 0.02, Math.sin(a) * 0.22);
      frond.rotation.y = -a;
      frond.rotation.z = -0.35;
      hanger.add(frond);
    }
    roofGroup.add(hanger);
    hangingPots.push(hanger);
  }
  root.add(roofGroup);

  const bench = new THREE.Group();
  bench.position.set(-1.55, 0, -1.85);
  const bTop = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.10, 0.62), frameWoodMat);
  bTop.position.y = 0.86;
  bTop.castShadow = true;
  bTop.receiveShadow = true;
  bench.add(bTop);
  for (const lx of [-0.62, 0.62]) {
    for (const lz of [-0.22, 0.22]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.86, 0.09), frameWoodMat);
      leg.position.set(lx, 0.43, lz);
      leg.castShadow = true;
      bench.add(leg);
    }
  }
  const terraMat = matteMat(0xc97452, { roughness: 0.8 });
  const herbMat = matteMat(0x7cb565, { roughness: 0.75 });
  for (const [px, py, pz, s] of [
    [-0.38, 0.91, 0.04, 1.0],
    [0.05, 0.91, -0.06, 0.85],
    [0.42, 0.91, 0.06, 1.1],
  ]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.09 * s, 0.16 * s, 12), terraMat);
    p.position.set(px, py + 0.08 * s, pz);
    p.castShadow = true;
    bench.add(p);
    const bush = new THREE.Mesh(new THREE.SphereGeometry(0.14 * s, 10, 8), herbMat);
    bush.position.set(px, py + 0.21 * s, pz);
    bench.add(bush);
  }
  root.add(bench);

  for (const [sx, col] of [[0.35, 0xf7d86c], [1.15, 0xf2a0a0], [1.85, 0xfff5dc]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.10, 0.18, 12), terraMat);
    pot.position.set(sx, 1.37, -2.24);
    pot.castShadow = true;
    backWallGroup.add(pot);
    const foliage = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), herbMat);
    foliage.position.set(sx, 1.52, -2.24);
    backWallGroup.add(foliage);
    const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), matteMat(col, { roughness: 0.6 }));
    bloom.position.set(sx + 0.05, 1.64, -2.16);
    backWallGroup.add(bloom);
  }

  // Smart Props (included by default for Design Studio; managed by RoomPhysicsManager in live app!)
  const teaObj = includeDefaultProps ? createTeaTableProp() : null;
  if (teaObj) {
    teaObj.group.position.set(-1.18, 0, 0.22);
    root.add(teaObj.group);
  }

  const monObj = includeDefaultProps ? createMonsteraProp() : null;
  if (monObj) {
    monObj.group.position.set(1.28, 0, -0.18);
    root.add(monObj.group);
  }

  const cushObj = includeDefaultProps ? createCushionProp('greenhouse') : null;
  if (cushObj) {
    cushObj.group.position.set(0.06, 0, 1.08);
    root.add(cushObj.group);
  }

  // Volumetric sunbeams, motes & rain
  const sunbeamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3cc,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const sunbeams = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 6.4), sunbeamMat);
    beam.position.set(-0.6 + i * 1.15, 2.55, -0.8 + i * 0.25);
    beam.rotation.z = 0.36;
    beam.rotation.y = -0.18;
    sunbeams.add(beam);
  }
  root.add(sunbeams);

  const motes = [];
  const moteMat = new THREE.SpriteMaterial({
    map: getGlowTex(),
    color: 0xfff0be,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 16; i++) {
    const sp = new THREE.Sprite(moteMat);
    const sz = 0.09 + (i % 3) * 0.04;
    sp.scale.set(sz, sz, 1);
    const bx = (Math.random() - 0.5) * 4.2;
    const by = 0.6 + Math.random() * 3.4;
    const bz = -1.6 + Math.random() * 2.8;
    sp.position.set(bx, by, bz);
    root.add(sp);
    motes.push({ sprite: sp, bx, by, bz, phase: Math.random() * 6.28, speed: 0.5 + Math.random() * 0.6 });
  }

  const rainGroup = new THREE.Group();
  const rainMat = new THREE.MeshBasicMaterial({ color: 0xd9eef8, transparent: true, opacity: 0.55 });
  const rainDrops = [];
  for (let i = 0; i < 34; i++) {
    const drop = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.36, 0.018), rainMat);
    drop.position.set((Math.random() - 0.5) * 6.5, Math.random() * 5.2, -2.75 - Math.random() * 1.4);
    drop.rotation.z = 0.14;
    rainGroup.add(drop);
    rainDrops.push(drop);
  }
  rainGroup.visible = false;
  root.add(rainGroup);

  const customPropsGroup = new THREE.Group();
  root.add(customPropsGroup);

  return {
    root,
    customPropsGroup,
    props: includeDefaultProps ? {
      prop_tea_table: {
        group: teaObj.group,
        standPos: new THREE.Vector3(-0.32, 0, 0.36),
        faceTarget: new THREE.Vector3(-1.18, 0, 0.22),
        action: 'sippingTea',
        sentencePool: 'sippingTea',
      },
      prop_monstera: {
        group: monObj.group,
        standPos: new THREE.Vector3(0.32, 0, -0.34),
        faceTarget: new THREE.Vector3(1.28, 0, -0.18),
        action: 'wateringPlant',
        sentencePool: 'wateringPlant',
      },
      prop_cushion: {
        group: cushObj.group,
        standPos: new THREE.Vector3(0.06, 0.16, 1.08),
        faceTarget: new THREE.Vector3(0.18, 0, 3.2),
        action: 'napping',
        sentencePool: 'napping',
      },
    } : {},
    homePos: new THREE.Vector3(0.0, 0, 0.24),
    ambientAnchors: [
      { pos: new THREE.Vector3(-1.35, 0, -1.08), yaw: 0.45 },
      { pos: new THREE.Vector3(0.84, 0, -1.32), yaw: -0.38 },
    ],
    scenicSpots: [
      { pos: new THREE.Vector3(0.22, 0, -0.78), faceTarget: new THREE.Vector3(0.4, 0, -3.0) },
      { pos: new THREE.Vector3(-0.48, 0, -0.58), faceTarget: new THREE.Vector3(-0.2, 0, 3.0) },
    ],
    refs: {
      backWallGroup,
      roofGroup,
      leftSideWall,
      rightSideWall,
      tableCup: teaObj?.tableCup || null,
      steamPuffs: teaObj?.steamPuffs || [],
      monsteraLeaves: monObj?.monsteraLeaves || [],
      cushionBody: cushObj?.body || null,
      hangingPots,
      sunbeamMat,
      motes,
      rainGroup,
      rainDrops,
    },
    animate(dt, t, state) {
      if (teaObj) {
        teaObj.tableCup.visible = state.activePropId !== 'prop_tea_table' || state.primaryAction !== 'sippingTea';
        for (const s of teaObj.steamPuffs) {
          const p = (t * 0.42 + s.offset) % 1.0;
          s.mesh.position.set(s.base.x + Math.sin(t * 2.2 + s.offset * 6) * 0.05, s.base.y + p * 0.52, s.base.z);
          s.mesh.scale.setScalar(0.5 + p * 1.15);
          s.mesh.material.opacity = Math.sin(p * Math.PI) * 0.42;
        }
      }

      if (monObj) {
        const isWatering = state.activePropId === 'prop_monstera' && state.primaryAction === 'wateringPlant';
        for (const lf of monObj.monsteraLeaves) {
          const wig = isWatering
            ? Math.sin(t * 9.5 + lf.phase) * 0.14
            : Math.sin(t * 1.8 + lf.phase) * 0.035;
          lf.pivot.rotation.x = lf.baseTilt + wig;
        }
      }

      if (cushObj) {
        const isNapping = state.activePropId === 'prop_cushion' && state.primaryAction === 'napping';
        cushObj.body.scale.y = damp(cushObj.body.scale.y, isNapping ? 0.72 : 1.0, 9, dt);
        const xz = damp(cushObj.body.scale.x, isNapping ? 1.10 : 1.0, 9, dt);
        cushObj.body.scale.x = xz;
        cushObj.body.scale.z = xz;
      }

      for (let i = 0; i < hangingPots.length; i++) {
        hangingPots[i].rotation.z = Math.sin(t * 1.1 + i * 1.7) * 0.045;
      }

      for (const m of motes) {
        m.sprite.position.x = m.bx + Math.sin(t * m.speed + m.phase) * 0.25;
        m.sprite.position.y = m.by + Math.cos(t * m.speed * 0.8 + m.phase) * 0.18;
      }

      if (rainGroup.visible) {
        for (const d of rainDrops) {
          d.position.y -= dt * 7.2;
          d.position.x -= dt * 0.9;
          if (d.position.y < 0.2) {
            d.position.y = 5.4;
            d.position.x = (Math.random() - 0.5) * 6.5;
          }
        }
      }

      for (const child of customPropsGroup.children) {
        animateProceduralItem(child, t);
      }
    },
  };
}

/**
 * Builds the complete 3D Moonlit Pond diorama + interactive dock Smart Props.
 */
export function buildPondDiorama({ includeDefaultProps = true } = {}) {
  const root = new THREE.Group();
  root.name = 'diorama_pond';

  const waterMat = new THREE.MeshPhongMaterial({
    color: 0x1d3b66,
    shininess: 68,
    specular: 0x6f98cc,
    emissive: 0x0b1a36,
    emissiveIntensity: 0.45,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(26, 20), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.36, -3.5);
  water.receiveShadow = true;
  root.add(water);

  const reflectionStrips = [];
  const refMat = new THREE.MeshBasicMaterial({ color: 0xd8ebff, transparent: true, opacity: 0.34 });
  for (let i = 0; i < 6; i++) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.75 - i * 0.08, 0.07), refMat.clone());
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(1.05, -0.345, -2.1 - i * 0.65);
    root.add(strip);
    reflectionStrips.push({ mesh: strip, baseX: 1.05, phase: i * 1.1 });
  }

  const moonGroup = new THREE.Group();
  moonGroup.position.set(1.85, 4.18, -7.8);
  const moonGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTex(),
      color: 0xffefc2,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    }),
  );
  moonGlow.scale.set(2.4, 2.4, 1);
  moonGroup.add(moonGlow);

  const moonSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 18, 14),
    matteMat(0xfff5d1, { roughness: 0.4, emissive: 0xffe49e, emissiveIntensity: 0.95 }),
  );
  moonGroup.add(moonSphere);
  root.add(moonGroup);

  const stars = [];
  for (let i = 0; i < 22; i++) {
    const st = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTex(),
        color: 0xe6f0ff,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
      }),
    );
    const sz = 0.08 + (i % 3) * 0.05;
    st.scale.set(sz, sz, 1);
    st.position.set((Math.random() - 0.5) * 9.5, 2.4 + Math.random() * 3.0, -7.6 - Math.random() * 2.0);
    root.add(st);
    stars.push({ sprite: st, phase: Math.random() * 6.28, baseSz: sz });
  }

  const bankMat = matteMat(0x23384a, { roughness: 0.94 });
  for (const [bx, bz, rx, rz] of [[-3.2, -5.8, 3.4, 1.8], [3.0, -6.2, 3.6, 1.8], [0, -7.8, 5.2, 1.6]]) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1.0, 16, 10), bankMat);
    hill.scale.set(rx, 0.72, rz);
    hill.position.set(bx, -0.28, bz);
    root.add(hill);
  }
  for (const [tx, tz, col, sc] of [
    [-2.8, -5.0, 0x2f545c, 1.15],
    [-1.4, -6.4, 0x385e68, 1.25],
    [2.6, -5.2, 0x2b4d59, 1.18],
    [4.0, -6.0, 0x345866, 1.32],
  ]) {
    const tr = makeAcTree(col, 0x3b2f2a, sc);
    tr.position.set(tx, -0.25, tz);
    root.add(tr);
  }

  const lilyPads = [];
  const padMat = matteMat(0x47805e, { roughness: 0.72 });
  const petalMat = matteMat(0xf4b2c4, { roughness: 0.55, emissive: 0x6b3042, emissiveIntensity: 0.15 });
  for (const [lx, lz, r, hasFlower] of [
    [-1.95, -2.15, 0.34, true],
    [-0.45, -2.65, 0.28, false],
    [1.65, -2.05, 0.36, true],
    [2.25, -1.15, 0.26, false],
    [-2.30, -0.55, 0.30, true],
  ]) {
    const padGrp = new THREE.Group();
    padGrp.position.set(lx, -0.33, lz);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03, 18, 1, false, 0, Math.PI * 1.86), padMat);
    pad.rotation.y = lx * 2.1;
    padGrp.add(pad);
    if (hasFlower) {
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        const pet = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), petalMat);
        pet.scale.set(0.75, 0.45, 1.35);
        pet.position.set(Math.cos(a) * 0.08, 0.05, Math.sin(a) * 0.08);
        pet.rotation.y = -a;
        padGrp.add(pet);
      }
      const center = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 6),
        matteMat(0xffd86e, { emissive: 0xffb833, emissiveIntensity: 0.45 }),
      );
      center.position.y = 0.07;
      padGrp.add(center);
    }
    root.add(padGrp);
    lilyPads.push({ group: padGrp, phase: lx + lz });
  }

  const dockTex = getWoodPlanksTexture('dock');
  dockTex.repeat.set(2.2, 2.0);
  const dock = new THREE.Mesh(
    new THREE.BoxGeometry(3.85, 0.26, 3.65),
    matteMat(0xffffff, { map: dockTex, roughness: 0.84 }),
  );
  dock.position.set(0, -0.13, 0.32);
  dock.receiveShadow = true;
  dock.castShadow = true;
  root.add(dock);

  const postMat = matteMat(0x5e4838, { roughness: 0.88 });
  const ropeMat = matteMat(0xc5a77c, { roughness: 0.94 });
  for (const [px, pz, h] of [[-1.78, -1.35, 0.95], [1.78, -1.35, 0.90], [1.78, 1.85, 0.72]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, h, 12), postMat);
    post.position.set(px, h / 2 - 0.35, pz);
    post.castShadow = true;
    root.add(post);
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 14), ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.set(px, h - 0.56, pz);
    root.add(rope);
  }

  const lanternPost = new THREE.Group();
  lanternPost.position.set(-1.68, 0, -0.88);
  const lpPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 2.75, 12), postMat);
  lpPole.position.y = 1.25;
  lpPole.castShadow = true;
  lanternPost.add(lpPole);

  const lpArm = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.08), postMat);
  lpArm.position.set(0.32, 2.48, 0.08);
  lpArm.castShadow = true;
  lanternPost.add(lpArm);

  const lanternSwing = new THREE.Group();
  lanternSwing.position.set(0.58, 2.45, 0.08);
  const lCord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 8), ropeMat);
  lCord.position.y = -0.12;
  lanternSwing.add(lCord);

  const lPaper = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 16, 12),
    matteMat(0xffdf99, { roughness: 0.35, emissive: 0xffa838, emissiveIntensity: 1.4 }),
  );
  lPaper.scale.set(0.92, 1.22, 0.92);
  lPaper.position.y = -0.44;
  lanternSwing.add(lPaper);

  for (const cy of [-0.20, -0.68]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12), matteMat(0x4b3525));
    cap.position.y = cy;
    lanternSwing.add(cap);
  }
  const lanternHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTex(),
      color: 0xffbe59,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    }),
  );
  lanternHalo.scale.set(1.45, 1.45, 1);
  lanternHalo.position.y = -0.44;
  lanternSwing.add(lanternHalo);

  const lanternLight = new THREE.PointLight(0xffb554, 3.4, 8.5, 1.4);
  lanternLight.position.set(0, -0.44, 0.12);
  lanternSwing.add(lanternLight);

  lanternPost.add(lanternSwing);
  root.add(lanternPost);

  // Smart Props
  const trayObj = includeDefaultProps ? createPondTeaTrayProp() : null;
  if (trayObj) {
    trayObj.group.position.set(-1.02, 0, 0.44);
    root.add(trayObj.group);
  }

  const pCushObj = includeDefaultProps ? createCushionProp('pond') : null;
  if (pCushObj) {
    pCushObj.group.position.set(0.86, 0, 0.88);
    root.add(pCushObj.group);
  }

  const fireflies = [];
  for (let i = 0; i < 18; i++) {
    const ff = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTex(),
        color: 0xffe078,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      }),
    );
    const sz = 0.14 + (i % 3) * 0.06;
    ff.scale.set(sz, sz, 1);
    const bx = (Math.random() - 0.5) * 4.8;
    const by = 0.35 + Math.random() * 2.5;
    const bz = -2.8 + Math.random() * 3.8;
    ff.position.set(bx, by, bz);
    root.add(ff);
    fireflies.push({ sprite: ff, bx, by, bz, phase: Math.random() * 6.28, speed: 0.7 + Math.random() * 0.8, sz });
  }

  const customPropsGroup = new THREE.Group();
  root.add(customPropsGroup);

  return {
    root,
    customPropsGroup,
    props: includeDefaultProps ? {
      prop_pond_tea_tray: {
        group: trayObj.group,
        standPos: new THREE.Vector3(-0.22, 0, 0.56),
        faceTarget: new THREE.Vector3(-1.02, 0, 0.44),
        action: 'sippingTea',
        sentencePool: 'sippingTea',
      },
      prop_pond_cushion: {
        group: pCushObj.group,
        standPos: new THREE.Vector3(0.86, 0.16, 0.88),
        faceTarget: new THREE.Vector3(0.35, 0, 3.2),
        action: 'napping',
        sentencePool: 'napping',
      },
    } : {},
    homePos: new THREE.Vector3(-0.04, 0, 0.36),
    ambientAnchors: [
      { pos: new THREE.Vector3(-1.08, 0, -0.78), yaw: 0.42 },
      { pos: new THREE.Vector3(1.12, 0, -0.72), yaw: -0.46 },
    ],
    scenicSpots: [
      { pos: new THREE.Vector3(-0.56, 0, -0.18), faceTarget: new THREE.Vector3(-1.4, 0, -0.9) },
      { pos: new THREE.Vector3(0.62, 0, -0.48), faceTarget: new THREE.Vector3(1.2, 0, -3.0) },
    ],
    refs: {
      lanternLight,
      lanternSwing,
      trayCup: trayObj?.trayCup || null,
      steamPuffs: trayObj?.steamPuffs || [],
      pCushBody: pCushObj?.body || null,
      fireflies,
      lilyPads,
      reflectionStrips,
      stars,
    },
    animate(dt, t, state) {
      lanternSwing.rotation.z = Math.sin(t * 1.25) * 0.065;
      const baseInt = state.lanternBaseInt ?? 3.4;
      lanternLight.intensity = baseInt + Math.sin(t * 5.2) * 0.16 + Math.sin(t * 2.1) * 0.12;

      if (trayObj) {
        trayObj.trayCup.visible = state.activePropId !== 'prop_pond_tea_tray' || state.primaryAction !== 'sippingTea';
        for (const s of trayObj.steamPuffs) {
          const p = (t * 0.40 + s.offset) % 1.0;
          s.mesh.position.set(s.base.x + Math.sin(t * 2 + s.offset * 5) * 0.04, s.base.y + p * 0.44, s.base.z);
          s.mesh.scale.setScalar(0.45 + p * 1.0);
          s.mesh.material.opacity = Math.sin(p * Math.PI) * 0.38;
        }
      }

      if (pCushObj) {
        const isNapping = state.activePropId === 'prop_pond_cushion' && state.primaryAction === 'napping';
        pCushObj.body.scale.y = damp(pCushObj.body.scale.y, isNapping ? 0.72 : 1.0, 9, dt);
        const xz = damp(pCushObj.body.scale.x, isNapping ? 1.10 : 1.0, 9, dt);
        pCushObj.body.scale.x = xz;
        pCushObj.body.scale.z = xz;
      }

      for (const lp of lilyPads) {
        lp.group.position.y = -0.33 + Math.sin(t * 1.4 + lp.phase) * 0.018;
      }

      for (const rs of reflectionStrips) {
        rs.mesh.position.x = rs.baseX + Math.sin(t * 1.9 + rs.phase) * 0.08;
        rs.mesh.material.opacity = 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(t * 2.3 + rs.phase));
      }

      for (const st of stars) {
        const tw = 0.65 + 0.35 * Math.sin(t * 2.4 + st.phase);
        st.sprite.scale.set(st.baseSz * tw, st.baseSz * tw, 1);
      }

      for (const ff of fireflies) {
        ff.sprite.position.x = ff.bx + Math.sin(t * ff.speed + ff.phase) * 0.34;
        ff.sprite.position.y = ff.by + Math.sin(t * ff.speed * 1.3 + ff.phase) * 0.22;
        const pulse = 0.55 + 0.45 * Math.sin(t * 3.1 + ff.phase);
        ff.sprite.material.opacity = pulse;
        ff.sprite.scale.set(ff.sz * (0.8 + 0.3 * pulse), ff.sz * (0.8 + 0.3 * pulse), 1);
      }

      for (const child of customPropsGroup.children) {
        animateProceduralItem(child, t);
      }
    },
  };
}

/** Shared theme lighting applier used by BOTH Live Habitat Engine & Design Studio! */
export function applyThemeConfig(scene, renderer, lights, dioramas, habitatId, themeCfg) {
  if (!themeCfg) return 3.4;
  scene.background.setHex(parseHexColor(themeCfg.sky, 0xcbe8e0));
  if (scene.fog) scene.fog.color.setHex(parseHexColor(themeCfg.fog, 0xd9eee5));
  lights.hemi.color.setHex(parseHexColor(themeCfg.hemiSky, 0xfff8e6));
  lights.hemi.groundColor.setHex(parseHexColor(themeCfg.hemiGround, 0x8ea378));
  lights.hemi.intensity = Number(themeCfg.hemiInt) || 1.0;
  lights.sun.color.setHex(parseHexColor(themeCfg.sunColor, 0xfff0cc));
  lights.sun.intensity = Number(themeCfg.sunInt) || 1.4;
  lights.fill.color.setHex(parseHexColor(themeCfg.fillColor, 0xdff2ff));
  lights.fill.intensity = Number(themeCfg.fillInt) || 0.45;
  renderer.toneMappingExposure = Number(themeCfg.exposure) || 1.06;

  if (habitatId === 'sunlit_greenhouse' && dioramas.sunlit_greenhouse) {
    const gh = dioramas.sunlit_greenhouse.refs;
    gh.sunbeamMat.opacity = themeCfg.sunbeamOpacity ?? 0.14;
    gh.rainGroup.visible = Boolean(themeCfg.rain);
  }
  return Number(themeCfg.lanternInt) || 3.4;
}

const AMBIENT_MICRO_ACTIONS = ['idle', 'idle', 'waving', 'stretching', 'reading', 'stargazing'];

function ensureSpeechBubbleStyles() {
  if (document.getElementById('h3d-speech-css')) return;
  const style = document.createElement('style');
  style.id = 'h3d-speech-css';
  style.textContent = `
    .h3d-bubble {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 6;
      max-width: 248px;
      min-width: 126px;
      pointer-events: auto;
      user-select: none;
      cursor: pointer;
      display: none;
      will-change: transform;
    }
    .h3d-bubble-card {
      position: relative;
      background: #FDF7EC;
      color: #3A291F;
      border: 2px solid #3A291F;
      border-radius: 18px;
      padding: 8px 13px 10px;
      box-shadow: 0 4px 0 rgba(58, 41, 31, 0.24);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      text-align: center;
      transform: scale(0.76) translateY(8px);
      opacity: 0;
      transition: transform 0.22s cubic-bezier(0.22, 1.34, 0.36, 1), opacity 0.18s ease;
    }
    .h3d-bubble.open .h3d-bubble-card {
      transform: scale(1) translateY(0);
      opacity: 1;
    }
    .h3d-bubble.level-event .h3d-bubble-card {
      background: #FFF9EB;
      border-color: #3A291F;
      box-shadow: 0 4px 0 rgba(168, 94, 64, 0.34);
    }
    .h3d-bubble-head {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      margin-bottom: 3px;
    }
    .h3d-bubble-badge {
      display: none;
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.03em;
      padding: 1.5px 7px;
      border-radius: 999px;
      background: #C67B5C;
      color: #fff;
      border: 1px solid #3A291F;
    }
    .h3d-bubble.level-event .h3d-bubble-badge {
      display: inline-block;
    }
    .h3d-bubble-name {
      font-size: 11px;
      font-weight: 800;
      color: #7B6556;
      letter-spacing: 0.02em;
    }
    .h3d-bubble-msg {
      font-size: 13px;
      line-height: 1.34;
      font-weight: 600;
      color: #3A291F;
      word-wrap: break-word;
    }
    .h3d-bubble-action {
      display: none;
      margin-top: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      background: #8EB17D;
      color: #fff;
      border: 1.5px solid #3A291F;
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 2px 0 rgba(58, 41, 31, 0.22);
    }
    .h3d-bubble-action.visible {
      display: inline-block;
    }
    .h3d-bubble-tail {
      position: absolute;
      left: 50%;
      bottom: -7px;
      width: 11px;
      height: 11px;
      margin-left: -5.5px;
      background: #FDF7EC;
      border-right: 2px solid #3A291F;
      border-bottom: 2px solid #3A291F;
      transform: rotate(45deg);
    }
    .h3d-bubble.level-event .h3d-bubble-tail {
      background: #FFF9EB;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Self-contained Three.js 3D Habitat Engine backed by centralized `world_catalog.json`.
 */
class Habitat3DEngine {
  constructor(containerEl, initialState, callbacks) {
    this.container = containerEl;
    this.callbacks = callbacks || {};
    this.paused = false;
    this.disposed = false;
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.catalog = getActiveCatalog();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    let isSoftwareGpu = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const ren = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      isSoftwareGpu = /swiftshader|llvmpipe|software/i.test(ren);
    } catch {}
    const maxDpr = isSoftwareGpu ? 1.0 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = isSoftwareGpu ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this._initSpeechBubble();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcbe8e0);
    this.scene.fog = new THREE.Fog(0xd9eee5, 9.5, 22.0);

    this.camera = new THREE.PerspectiveCamera(44, 0.54, 0.1, 45);
    this.orbitYaw = 0;
    this.targetOrbitYaw = 0;
    this.orbitPitch = 0;
    this.targetOrbitPitch = 0;
    this.lastDragTime = 0;
    this.uiSafeTop = 70;
    this.uiSafeBottom = 82;
    this.uiActionCooldownUntil = 0;

    this.hemiLight = new THREE.HemisphereLight(0xfff8e6, 0x8ea378, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 1.55);
    this.sunLight.position.set(4.5, 7.8, 5.2);
    this.sunLight.castShadow = true;
    const shadowRes = isSoftwareGpu ? 512 : 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 1.0;
    this.sunLight.shadow.camera.far = 22.0;
    this.sunLight.shadow.camera.left = -4.2;
    this.sunLight.shadow.camera.right = 4.2;
    this.sunLight.shadow.camera.top = 4.5;
    this.sunLight.shadow.camera.bottom = -3.2;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0xdff2ff, 0.45);
    this.fillLight.position.set(-4.5, 4.2, 4.0);
    this.scene.add(this.fillLight);

    this.dioramas = {
      sunlit_greenhouse: buildGreenhouseDiorama({ includeDefaultProps: false }),
      moonlit_pond: buildPondDiorama({ includeDefaultProps: false }),
    };
    this.scene.add(this.dioramas.sunlit_greenhouse.root);
    this.scene.add(this.dioramas.moonlit_pond.root);

    // Interactive, personalizable, physics-simulated room items!
    this.roomPhysics = new RoomPhysicsManager({
      builders: {
        createTeaTableProp,
        createMonsteraProp,
        createCushionProp,
        createPondTeaTrayProp,
      },
      getCatalog: () => this.catalog,
      onSplash: () => {
        this.showSpeechBubble({
          speakerId: this.primaryId,
          characterName: this.catalog?.characters?.[this.primaryId]?.name || 'Buddy',
          text: 'Splash!! Right into the moonlit pond!',
          level: 'random',
          badge: '💦 Splash',
          durationMs: 3600,
          force: true,
        });
      },
    });
    this.dioramas.sunlit_greenhouse.root.add(this.roomPhysics.groupsByHabitat.sunlit_greenhouse);
    this.dioramas.moonlit_pond.root.add(this.roomPhysics.groupsByHabitat.moonlit_pond);
    this.scene.add(this.roomPhysics.selectionRing);
    this.scene.add(this.roomPhysics.dropTargetRing);
    this.scene.add(this.roomPhysics.splashGroup);

    this.villagerGroup = new THREE.Group();
    this.scene.add(this.villagerGroup);
    this.primaryRig = null;
    this.ambientRigs = [];
    this.ambientTimers = [];

    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this.particles = [];
    this.fxCooldown = 0;

    this.habitatId = '';
    this.themeId = '';
    this.primaryId = '';
    this.ambientIds = [];
    this.equipped = {};
    this.activePropId = null;
    this.loopStepIndex = 0;
    this.lanternBaseInt = 3.4;

    this.walk = {
      active: false,
      elapsed: 0,
      duration: 1.5,
      start: new THREE.Vector3(),
      control: new THREE.Vector3(),
      target: new THREE.Vector3(),
      endYaw: 0,
      endAction: 'idle',
      endPropId: null,
      endSentencePool: null,
      pauseTimer: 1.4,
    };
    this.desiredYaw = 0;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._bindEvents();

    // Hot-sync live overrides if edited in Design Studio tab!
    this._onStorage = (ev) => {
      if (ev.key === STUDIO_OVERRIDE_KEY) {
        loadWorldCatalog(true).then((cat) => {
          if (this.disposed) return;
          this.catalog = cat;
          this._syncCustomRoomProps();
          this._applyThemeLighting(this.habitatId, this.themeId);
          this._rebuildPrimary(this.primaryId, false);
          this._rebuildAmbient(this.ambientIds);
        }).catch(() => {});
      }
    };
    window.addEventListener('storage', this._onStorage);

    this.resizeObserver = new ResizeObserver(() => this._handleResize());
    this.resizeObserver.observe(this.container);
    this._handleResize();

    this.updateState(initialState || {});

    // Ensure centralized world_catalog.json is loaded and applied cleanly
    loadWorldCatalog().then((cat) => {
      if (this.disposed) return;
      this.catalog = cat;
      this._syncCustomRoomProps();
      this._applyThemeLighting(this.habitatId, this.themeId);
      this._rebuildPrimary(this.primaryId, false);
      this._rebuildAmbient(this.ambientIds);
      if (this._pendingEventSpeech) {
        const p = this._pendingEventSpeech;
        this._pendingEventSpeech = null;
        this.speakEvent(p.poolKey, p.vars, p.actionLabel, p.actionId);
      }
    }).catch((err) => {
      console.warn('world_catalog.json load warning:', err);
    });

    this._rafId = requestAnimationFrame(() => this._loop());
  }

  _initSpeechBubble() {
    ensureSpeechBubbleStyles();
    this.activeSpeech = null;
    this.nextRandomSpeechAt = 6.5; // Quiet start — lets the cozy room breathe before first random thought!
    this._bubbleHideTimer = null;
    this._pendingEventSpeech = null;

    const wrap = document.createElement('div');
    wrap.className = 'h3d-bubble level-random';
    wrap.innerHTML = `
      <div class="h3d-bubble-card">
        <div class="h3d-bubble-head">
          <span class="h3d-bubble-badge"></span>
          <span class="h3d-bubble-name"></span>
        </div>
        <div class="h3d-bubble-msg"></div>
        <button type="button" class="h3d-bubble-action"></button>
        <div class="h3d-bubble-tail"></div>
      </div>`;
    wrap.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    wrap.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismissSpeech();
    });

    const actBtn = wrap.querySelector('.h3d-bubble-action');
    actBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    actBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const actionId = this.activeSpeech?.actionId;
      this.dismissSpeech();
      if (actionId) this.callbacks.onSpeechAction?.(actionId);
    });

    this.container.appendChild(wrap);
    this.bubbleEl = wrap;
    this.bubbleBadgeEl = wrap.querySelector('.h3d-bubble-badge');
    this.bubbleNameEl = wrap.querySelector('.h3d-bubble-name');
    this.bubbleMsgEl = wrap.querySelector('.h3d-bubble-msg');
    this.bubbleActionEl = actBtn;
    this.bubbleTailEl = wrap.querySelector('.h3d-bubble-tail');
  }

  /** Pops up an animated character-anchored floating speech bubble above any 3D villager! */
  showSpeechBubble({
    speakerId,
    characterName,
    text,
    level = 'random',
    badge = '',
    durationMs = 4200,
    actionLabel = null,
    actionId = null,
    force = false,
  }) {
    if (!text || this.disposed) return false;
    if (this.roomPhysics?.isMoveActive()) return false;
    // Event-driven bubbles ALWAYS take priority; random bubbles never interrupt an active bubble!
    if (this.activeSpeech && !force) {
      if (level !== 'event') return false;
    }

    clearTimeout(this._bubbleHideTimer);
    this.activeSpeech = {
      speakerId: speakerId || this.primaryId,
      characterName: characterName || this.catalog?.characters?.[speakerId || this.primaryId]?.name || 'Buddy',
      text,
      level,
      badge,
      remaining: Math.max(2.0, durationMs / 1000),
      actionLabel: actionLabel || null,
      actionId: actionId || null,
    };

    this.bubbleEl.classList.remove('level-event', 'level-random', 'open');
    this.bubbleEl.classList.add(level === 'event' ? 'level-event' : 'level-random');
    this.bubbleBadgeEl.textContent = badge || (level === 'event' ? '⚡ Event' : '');
    this.bubbleNameEl.textContent = this.activeSpeech.characterName;
    this.bubbleMsgEl.textContent = text;
    if (actionLabel) {
      this.bubbleActionEl.textContent = actionLabel;
      this.bubbleActionEl.classList.add('visible');
    } else {
      this.bubbleActionEl.classList.remove('visible');
    }

    this.bubbleEl.style.display = 'block';
    this._positionSpeechBubble();
    requestAnimationFrame(() => {
      if (this.activeSpeech && !this.disposed) {
        this.bubbleEl.classList.add('open');
      }
    });

    // Leave peaceful quiet breathing room after every bubble fades out
    const gap = level === 'event' ? 10.0 : (8.5 + Math.random() * 5.0);
    this.nextRandomSpeechAt = this.elapsed + this.activeSpeech.remaining + gap;
    return true;
  }

  dismissSpeech() {
    if (!this.bubbleEl) return;
    this.activeSpeech = null;
    this.bubbleEl.classList.remove('open');
    clearTimeout(this._bubbleHideTimer);
    this._bubbleHideTimer = setTimeout(() => {
      if (!this.activeSpeech && this.bubbleEl) {
        this.bubbleEl.style.display = 'none';
      }
    }, 210);
  }

  /** High-priority Event-Driven dialogue (streak, reminder, activity logged, recap ready, milestone). */
  speakEvent(poolKey, vars = {}, actionLabel = null, actionId = null) {
    if (!this.catalog) {
      this._pendingEventSpeech = { poolKey, vars, actionLabel, actionId };
      return false;
    }
    const dlg = pickDialogue(this.catalog, this.primaryId, poolKey, vars);
    if (!dlg) return false;
    if (this.primaryRig) {
      this.primaryRig.hopTimer = 0.65;
      const fxTex = poolKey === 'event_streak' || poolKey === 'event_milestone' ? getSparkleTex() : getHeartTex();
      this._spawnFx(fxTex, this.primaryRig.root.position.clone().add(new THREE.Vector3(0, 1.88, 0.2)), 0.34);
    }
    return this.showSpeechBubble({
      speakerId: this.primaryId,
      characterName: dlg.characterName,
      text: dlg.text,
      level: 'event',
      badge: dlg.badge,
      durationMs: dlg.durationMs,
      actionLabel,
      actionId,
      force: true,
    });
  }

  /** Low-priority Random / Cute / Action chatter popped organically above a character's head. */
  speakRandom(poolKey = 'random_cute', speakerId = null, force = false) {
    if (!this.catalog) return false;
    const targetId = speakerId || this.primaryId;
    const dlg = pickDialogue(this.catalog, targetId, poolKey);
    if (!dlg) return false;
    return this.showSpeechBubble({
      speakerId: targetId,
      characterName: dlg.characterName,
      text: dlg.text,
      level: dlg.level,
      badge: dlg.badge,
      durationMs: dlg.durationMs,
      force,
    });
  }

  _findSpeakerRig(speakerId) {
    if (!speakerId || speakerId === this.primaryId) return this.primaryRig;
    for (const r of this.ambientRigs) {
      if (r.root?.userData?.companionId === speakerId) return r;
    }
    return this.primaryRig;
  }

  _positionSpeechBubble() {
    if (!this.activeSpeech || !this.bubbleEl) return;
    const rig = this._findSpeakerRig(this.activeSpeech.speakerId);
    if (!rig) return;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    // Project exact 3D position just above the speaking villager's head!
    const headPos = rig.root.position.clone();
    headPos.y += 2.02 * (rig.root.scale.y || 1.0);
    headPos.project(this.camera);

    const headX = (headPos.x * 0.5 + 0.5) * w;
    const headY = (-headPos.y * 0.5 + 0.5) * h;

    const bw = this.bubbleEl.offsetWidth || 200;
    const bh = this.bubbleEl.offsetHeight || 64;
    const halfW = bw * 0.5;

    const minCenterX = halfW + 12;
    const maxCenterX = Math.max(minCenterX, w - halfW - 12);
    const centerX = THREE.MathUtils.clamp(headX, minCenterX, maxCenterX);

    const minBottomY = this.uiSafeTop + bh + 12;
    const maxBottomY = Math.max(minBottomY, h - this.uiSafeBottom - 16);
    const bottomY = THREE.MathUtils.clamp(headY - 12, minBottomY, maxBottomY);

    const leftPx = Math.round(centerX - halfW);
    const topPx = Math.round(bottomY - bh);
    this.bubbleEl.style.transform = `translate3d(${leftPx}px, ${topPx}px, 0)`;

    // Keep the little tail pointing accurately toward the character's head even near screen edges!
    const tailOffset = THREE.MathUtils.clamp(headX - centerX, -(halfW - 22), halfW - 22);
    this.bubbleTailEl.style.left = `calc(50% + ${Math.round(tailOffset)}px)`;
  }

  _syncCustomRoomProps() {
    // Custom catalog smart props are available immediately inside the Change / Add Item menus!
    // If a newly created Studio smart_prop isn't placed yet, keep room clean and let user spawn/swap freely.
  }

  _updatePointerFromEvent(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return true;
  }

  _raycastRoomItem() {
    const grp = this.roomPhysics.groupsByHabitat[this.habitatId];
    if (!grp) return null;
    const hits = this.raycaster.intersectObjects(grp.children, true);
    if (hits.length === 0) return null;
    let obj = hits[0].object;
    while (obj && !obj.userData?.roomItemId) obj = obj.parent;
    return obj?.userData?.roomItemId || null;
  }

  setUiSafeZones(topPx, bottomPx) {
    if (typeof topPx === 'number' && Number.isFinite(topPx)) {
      this.uiSafeTop = Math.max(0, topPx);
    }
    if (typeof bottomPx === 'number' && Number.isFinite(bottomPx)) {
      this.uiSafeBottom = Math.max(0, bottomPx);
    }
  }

  _isInUiSafeZone(clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.height <= 0) return false;
    const localY = clientY - rect.top;
    return localY < this.uiSafeTop || localY > rect.height - this.uiSafeBottom;
  }

  _findGrabItem(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();

    // Rearrange Mode: grab ANY item in the room directly without selecting it first!
    if (this.roomPhysics.rearrangeAll) {
      const directHit = this._raycastRoomItem();
      if (directHit) return directHit;

      // Forgiving nearest-item fallback within 48px for small props
      let bestId = null;
      let bestDist = 48;
      for (const item of this.roomPhysics.getItems(this.habitatId)) {
        const center = item.pos.clone();
        center.y += (item.meta.height || 0.5) * item.scale * 0.45;
        center.project(this.camera);
        if (center.z > 1) continue;
        const sx = rect.left + (center.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (-center.y * 0.5 + 0.5) * rect.height;
        const dist = Math.hypot(clientX - sx, clientY - sy);
        if (dist < bestDist) {
          bestDist = dist;
          bestId = item.id;
        }
      }
      return bestId;
    }

    // Single-item Move Mode: raycast ONLY the active moving item so foreground props don't steal it.
    if (!this.roomPhysics.movingId) return null;
    const item = this.roomPhysics.getItem(this.habitatId, this.roomPhysics.movingId);
    if (!item) return null;

    if (this.raycaster.intersectObject(item.root, true).length > 0) {
      return item.id;
    }

    const center = item.pos.clone();
    center.y += (item.meta.height || 0.5) * item.scale * 0.45;
    center.project(this.camera);
    const sx = rect.left + (center.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-center.y * 0.5 + 0.5) * rect.height;
    return Math.hypot(clientX - sx, clientY - sy) <= 56 ? item.id : null;
  }

  _bindEvents() {
    const el = this.renderer.domElement;
    this._drag = { down: false, moved: false, sx: 0, sy: 0, startYaw: 0, startPitch: 0, lastTs: 0 };

    this._onPointerDown = (e) => {
      // Ignore ALL clicks/touches inside Flutter overlay button bars (top HUD, Move/Rearrange bar, Item dropdown, CTA)!
      if (this._isInUiSafeZone(e.clientY)) return;
      if (performance.now() < this.uiActionCooldownUntil) return;

      this._drag.down = true;
      this._drag.moved = false;
      this._drag.sx = e.clientX;
      this._drag.sy = e.clientY;
      this._drag.startYaw = this.targetOrbitYaw;
      this._drag.startPitch = this.targetOrbitPitch;
      this._drag.lastTs = performance.now();
      el.setPointerCapture?.(e.pointerId);

      // Move Mode OR Rearrange Mode:
      // Grab an item -> drag on camera-facing view plane. Drag empty room -> orbit 360° + pitch!
      if (this.roomPhysics.isMoveActive() && this._updatePointerFromEvent(e)) {
        const grabId = this._findGrabItem(e.clientX, e.clientY);
        if (grabId) {
          this.roomPhysics.beginDrag(this.habitatId, grabId, this.raycaster, this.camera);
          el.style.cursor = 'grabbing';
          if (this.roomPhysics.rearrangeAll) {
            const info = this.roomPhysics.serializeItem(this.roomPhysics.getItem(this.habitatId, grabId));
            if (info) this.callbacks.onSelectProp?.(JSON.stringify(info));
          }
        }
      }
    };

    this._onPointerMove = (e) => {
      if (!this._drag.down) {
        // Subtle desktop hover cursor cue in Move/Rearrange Mode!
        if (this.roomPhysics.isMoveActive() && !this._isInUiSafeZone(e.clientY) && this._updatePointerFromEvent(e)) {
          el.style.cursor = this._findGrabItem(e.clientX, e.clientY) ? 'grab' : 'default';
        } else if (el.style.cursor !== 'default') {
          el.style.cursor = 'default';
        }
        return;
      }
      const now = performance.now();
      const dt = Math.max(0.008, Math.min(0.05, (now - this._drag.lastTs) / 1000));
      this._drag.lastTs = now;

      if (this.roomPhysics.dragging) {
        if (this._updatePointerFromEvent(e)) {
          this.roomPhysics.updateDrag(this.habitatId, this.raycaster, this.camera, dt);
        }
        return;
      }

      const dx = e.clientX - this._drag.sx;
      const dy = e.clientY - this._drag.sy;
      if (Math.hypot(dx, dy) > 7) this._drag.moved = true;
      if (this._drag.moved) {
        if (this.roomPhysics.isMoveActive()) {
          // Full free 360° horizontal orbit + vertical elevation up to bird's-eye view!
          this.targetOrbitYaw = this._drag.startYaw - dx * 0.0085;
          this.targetOrbitPitch = THREE.MathUtils.clamp(this._drag.startPitch + dy * 0.0055, -0.16, 0.82);
        } else {
          this.targetOrbitYaw = THREE.MathUtils.clamp(this._drag.startYaw - dx * 0.0072, -Math.PI * 0.54, Math.PI * 0.54);
          this.targetOrbitPitch = THREE.MathUtils.clamp(this._drag.startPitch + dy * 0.0030, -0.14, 0.28);
        }
        this.lastDragTime = this.elapsed;
      }
    };

    this._onPointerUp = (e) => {
      if (!this._drag.down) return;
      this._drag.down = false;
      el.style.cursor = 'default';
      if (this.roomPhysics.dragging) {
        this.roomPhysics.endDrag(this.habitatId);
        return;
      }
      if (this._isInUiSafeZone(e.clientY)) return;
      if (performance.now() < this.uiActionCooldownUntil) return;
      const wasTap = !this._drag.moved;
      if (wasTap && !this.roomPhysics.isMoveActive()) {
        this._handleTap(e.clientX, e.clientY);
      }
    };

    this._onWheel = (e) => {
      if (!this.roomPhysics.dragging) return;
      e.preventDefault();
      // Standard 3D grab wheel push/pull along view ray!
      this.roomPhysics.nudgeDragDepth(this.habitatId, -Math.sign(e.deltaY) * 0.24);
    };

    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointercancel', this._onPointerUp);
    el.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _handleTap(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const dio = this.dioramas[this.habitatId];
    if (!dio) return;

    // 1. Check interactive room items first so touching an item pops up its Move/Personalize/Change/Delete menu!
    const hitItemId = this._raycastRoomItem();
    if (hitItemId) {
      const info = this.roomPhysics.selectItem(this.habitatId, hitItemId);
      if (info) this.callbacks.onSelectProp?.(JSON.stringify(info));
      return;
    }

    // 2. Check companions (tap primary to pet, tap ambient to switch)
    const compHits = this.raycaster.intersectObjects(this.villagerGroup.children, true);
    if (compHits.length > 0) {
      this.roomPhysics.clearSelection();
      this.callbacks.onClearSelection?.();
      let obj = compHits[0].object;
      while (obj && !obj.userData?.companionId) obj = obj.parent;
      if (obj?.userData?.companionId) {
        const hitId = obj.userData.companionId;
        if (hitId === this.primaryId && this.primaryRig) {
          this.primaryRig.hopTimer = 0.65;
          this._spawnFx(getHeartTex(), this.primaryRig.root.position.clone().add(new THREE.Vector3(0, 1.85, 0.2)), 0.36);
          const spoke = this.speakRandom('tap', this.primaryId, true);
          if (!spoke) this.callbacks.onTapPrimary?.();
        } else {
          this.callbacks.onSelectCompanion?.(hitId);
        }
        return;
      }
    }

    // 3. Tapped empty room area — defer clear slightly so taps on Flutter overlay buttons
    // (Move / Personalize / Change / Delete) win cleanly without race conditions!
    if (this.roomPhysics.selectedId && !this.roomPhysics.movingId) {
      const prevId = this.roomPhysics.selectedId;
      setTimeout(() => {
        if (this.disposed) return;
        if (this.roomPhysics.movingId) return;
        if (this.container.style.pointerEvents === 'none') return;
        if (this.roomPhysics.selectedId === prevId) {
          this.roomPhysics.clearSelection();
          this.callbacks.onClearSelection?.();
        }
      }, 60);
    }
  }

  _spawnFx(tex, pos, size = 0.30) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 1.0, depthWrite: false }),
    );
    sp.position.copy(pos);
    sp.scale.set(size, size, 1);
    this.fxGroup.add(sp);
    this.particles.push({ sprite: sp, age: 0, maxAge: 1.65, vx: (Math.random() - 0.5) * 0.16, vy: 0.52 });
  }

  _handleResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.62 ? 44 : aspect < 0.9 ? 40 : 36;
    this.camera.updateProjectionMatrix();
  }

  updateState(next) {
    const nextHabitat = next.habitatId || 'sunlit_greenhouse';
    const nextTheme = next.themeId || (nextHabitat === 'moonlit_pond' ? 'theme_pond_night' : 'theme_greenhouse_day');
    const nextPrimary = next.primaryCompanionId || (nextHabitat === 'moonlit_pond' ? 'comp_luma' : 'comp_yuzu');
    const nextAmbient = Array.isArray(next.ambientCompanionIds) ? next.ambientCompanionIds.slice(0, 2) : [];
    const nextEquipped = next.equippedAccessories || {};

    if (typeof next.uiSafeTop === 'number' || typeof next.uiSafeBottom === 'number') {
      this.setUiSafeZones(next.uiSafeTop, next.uiSafeBottom);
    }

    const habitatChanged = nextHabitat !== this.habitatId;
    const themeChanged = nextTheme !== this.themeId || habitatChanged;
    const primaryChanged = nextPrimary !== this.primaryId || habitatChanged;
    const ambientChanged = nextAmbient.join(',') !== this.ambientIds.join(',') || habitatChanged;

    this.habitatId = nextHabitat;
    this.themeId = nextTheme;
    this.primaryId = nextPrimary;
    this.ambientIds = nextAmbient;
    this.equipped = nextEquipped;

    if (habitatChanged) {
      this.dioramas.sunlit_greenhouse.root.visible = nextHabitat === 'sunlit_greenhouse';
      this.dioramas.moonlit_pond.root.visible = nextHabitat === 'moonlit_pond';
      this.roomPhysics.clearSelection();
      this.callbacks.onClearSelection?.();
      this.activePropId = null;
      this.loopStepIndex = 0;
      this.walk.active = false;
      this.walk.pauseTimer = 1.2;
    }

    if (themeChanged) {
      this._applyThemeLighting(nextHabitat, nextTheme);
    }

    if (primaryChanged) {
      this.loopStepIndex = 0;
      this._rebuildPrimary(nextPrimary, habitatChanged);
      if (!habitatChanged) {
        this.speakRandom('greeting', nextPrimary, true);
      }
    } else if (this.primaryRig) {
      applyRigAccessories(this.primaryRig, this.equipped);
    }

    if (ambientChanged) {
      this._rebuildAmbient(nextAmbient);
    }
  }

  _applyThemeLighting(habitatId, themeId) {
    const fallback = habitatId === 'moonlit_pond' ? FALLBACK_THEMES.theme_pond_night : FALLBACK_THEMES.theme_greenhouse_day;
    const cfg = this.catalog?.themes?.[themeId] || fallback;
    this.lanternBaseInt = applyThemeConfig(
      this.scene,
      this.renderer,
      { hemi: this.hemiLight, sun: this.sunLight, fill: this.fillLight },
      this.dioramas,
      habitatId,
      cfg,
    );
  }

  _rebuildPrimary(companionId, resetPos) {
    const prevPos = this.primaryRig ? this.primaryRig.root.position.clone() : null;
    const prevYaw = this.primaryRig ? this.primaryRig.root.rotation.y : 0;
    const prevAction = this.primaryRig ? this.primaryRig.action : 'idle';
    if (this.primaryRig) {
      this.villagerGroup.remove(this.primaryRig.root);
    }
    const dio = this.dioramas[this.habitatId];
    const rig = buildVillagerRig(companionId, this.catalog?.characters?.[companionId]);
    const customScale = this.catalog?.characters?.[companionId]?.scale || 1.16;
    rig.root.scale.setScalar(customScale);
    if (!resetPos && prevPos) {
      rig.root.position.copy(prevPos);
      rig.root.rotation.y = prevYaw;
      rig.action = prevAction;
    } else {
      rig.root.position.copy(dio.homePos);
      rig.root.rotation.y = 0.12;
      this.desiredYaw = 0.12;
    }
    applyRigAccessories(rig, this.equipped);
    this.villagerGroup.add(rig.root);
    this.primaryRig = rig;
  }

  _rebuildAmbient(ids) {
    for (const r of this.ambientRigs) {
      this.villagerGroup.remove(r.root);
    }
    this.ambientRigs = [];
    this.ambientTimers = [];
    const dio = this.dioramas[this.habitatId];
    for (let i = 0; i < ids.length && i < dio.ambientAnchors.length; i++) {
      const rig = buildVillagerRig(ids[i], this.catalog?.characters?.[ids[i]]);
      rig.root.scale.setScalar(0.86);
      rig.root.position.copy(dio.ambientAnchors[i].pos);
      rig.root.rotation.y = dio.ambientAnchors[i].yaw;
      this.villagerGroup.add(rig.root);
      this.ambientRigs.push(rig);
      this.ambientTimers.push(4.0 + i * 3.5 + Math.random() * 4.0);
    }
  }

  inviteToProp(propId) {
    if (!this.primaryRig) return;
    const item = this.roomPhysics.findCompanionTarget(this.habitatId, propId);
    if (!item) return;
    const pose = this.roomPhysics.computeCompanionPoseForItem(item);
    const endYaw = Math.atan2(
      pose.faceTarget.x - pose.standPos.x,
      pose.faceTarget.z - pose.standPos.z,
    );
    this._startWalkTo({
      target: pose.standPos,
      endYaw,
      endAction: item.meta.action || 'stargazing',
      endPropId: item.id,
      endSentencePool: item.meta.sentencePool || item.meta.action || 'daydreaming',
      pauseSec: 5.0,
    });
  }

  /** Resolves a centralized loop pattern step target dynamically against live physics item positions! */
  _resolveLoopStep(step) {
    const dio = this.dioramas[this.habitatId];
    if (!dio || !this.primaryRig) return null;

    let targetPos = dio.homePos.clone();
    let faceTarget = new THREE.Vector3(0, 0, 3.2);
    let propId = null;
    let action = step.action || 'idle';
    let sentencePool = step.sentencePool || action;

    const rawTarget = step.target || 'spot:home';
    if (rawTarget === 'here') {
      targetPos = this.primaryRig.root.position.clone();
      faceTarget = new THREE.Vector3(targetPos.x, 0, targetPos.z + 3.0);
    } else if (rawTarget === 'spot:scenic') {
      const sp = dio.scenicSpots[Math.floor(Math.random() * dio.scenicSpots.length)];
      targetPos = sp.pos.clone();
      faceTarget = sp.faceTarget.clone();
    } else if (rawTarget.startsWith('prop:')) {
      const query = rawTarget.slice(5);
      const item = this.roomPhysics.findCompanionTarget(this.habitatId, query);
      if (item) {
        const pose = this.roomPhysics.computeCompanionPoseForItem(item);
        propId = item.id;
        targetPos = pose.standPos;
        faceTarget = pose.faceTarget;
      } else {
        // Item was deleted or not in this habitat — gracefully fall back to scenic stargazing/reading!
        const sp = dio.scenicSpots[Math.floor(Math.random() * dio.scenicSpots.length)];
        targetPos = sp.pos.clone();
        faceTarget = sp.faceTarget.clone();
        if (action === 'sippingTea' || action === 'wateringPlant' || action === 'napping') {
          action = 'stargazing';
          sentencePool = 'stargazing';
        }
      }
    }

    const endYaw = Math.atan2(faceTarget.x - targetPos.x, faceTarget.z - targetPos.z);
    const minSec = Number(step.minSec) || 3.8;
    const maxSec = Number(step.maxSec) || 5.5;
    const pauseSec = minSec + Math.random() * Math.max(0.5, maxSec - minSec);

    return {
      target: targetPos,
      endYaw,
      endAction: action,
      endPropId: propId,
      endSentencePool: sentencePool,
      pauseSec,
    };
  }

  _runNextLoopStep() {
    if (!this.primaryRig) return;
    const loop = getCharacterLoop(this.catalog, this.primaryId);
    const steps = loop?.steps;
    if (Array.isArray(steps) && steps.length > 0) {
      const step = steps[this.loopStepIndex % steps.length];
      this.loopStepIndex = (this.loopStepIndex + 1) % steps.length;
      const resolved = this._resolveLoopStep(step);
      if (resolved) {
        this._startWalkTo(resolved);
        return;
      }
    }
    // Safe fallback if catalog not ready yet
    const fallbackProp = this.habitatId === 'moonlit_pond' ? 'prop_pond_tea_tray' : 'prop_tea_table';
    this.inviteToProp(fallbackProp);
  }

  _startWalkTo(beat) {
    if (!this.primaryRig) return;
    const start = this.primaryRig.root.position.clone();
    const target = beat.target.clone();
    const dist = start.distanceTo(target);

    const mid = start.clone().lerp(target, 0.5);
    const perpX = -(target.z - start.z);
    const perpZ = target.x - start.x;
    const len = Math.hypot(perpX, perpZ) || 1;
    const curveSign = Math.random() > 0.5 ? 1 : -1;
    mid.x += (perpX / len) * Math.min(0.42, dist * 0.22) * curveSign;
    mid.z += (perpZ / len) * Math.min(0.42, dist * 0.22) * curveSign;
    mid.y = 0;

    this.walk.active = dist > 0.08;
    this.walk.elapsed = 0;
    this.walk.duration = Math.max(0.85, Math.min(2.3, dist * 1.05));
    this.walk.start.copy(start);
    this.walk.control.copy(mid);
    this.walk.target.copy(target);
    this.walk.endYaw = beat.endYaw;
    this.walk.endAction = beat.endAction;
    this.walk.endPropId = beat.endPropId;
    this.walk.endSentencePool = beat.endSentencePool;
    this.walk.pauseTimer = beat.pauseSec;

    if (this.walk.active) {
      this.activePropId = null;
      this.primaryRig.action = 'walking';
    } else {
      this._finishBeat();
    }
  }

  _finishBeat() {
    if (!this.primaryRig) return;
    this.walk.active = false;
    this.primaryRig.root.position.copy(this.walk.target);
    this.desiredYaw = this.walk.endYaw;
    this.primaryRig.action = this.walk.endAction;
    this.activePropId = this.walk.endPropId;

    // Organically pop up a random/cute or action bubble only after peaceful quiet cooldown!
    if (this.elapsed >= this.nextRandomSpeechAt && !this.activeSpeech && !this.roomPhysics.isMoveActive()) {
      const useCute = Math.random() < 0.45;
      const pool = useCute ? 'random_cute' : (this.walk.endSentencePool || 'random_cute');
      this.speakRandom(pool, this.primaryId, false);
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (!this.paused) this.clock.getDelta();
  }

  _loop() {
    if (this.disposed) return;
    this._rafId = requestAnimationFrame(() => this._loop());
    if (this.paused) return;

    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    if (this.primaryRig) {
      if (this.walk.active) {
        this.walk.elapsed += dt;
        const u = Math.min(1, this.walk.elapsed / this.walk.duration);
        const t = u * u * (3 - 2 * u);
        const inv = 1 - t;
        const nextX = inv * inv * this.walk.start.x + 2 * inv * t * this.walk.control.x + t * t * this.walk.target.x;
        const nextZ = inv * inv * this.walk.start.z + 2 * inv * t * this.walk.control.z + t * t * this.walk.target.z;
        const nextY = THREE.MathUtils.lerp(this.walk.start.y, this.walk.target.y, t);

        const dx = nextX - this.primaryRig.root.position.x;
        const dz = nextZ - this.primaryRig.root.position.z;
        if (Math.hypot(dx, dz) > 0.002) {
          this.desiredYaw = Math.atan2(dx, dz);
        }
        this.primaryRig.root.position.set(nextX, nextY, nextZ);

        if (u >= 1) this._finishBeat();
      } else {
        this.walk.pauseTimer -= dt;
        if (this.walk.pauseTimer <= 0) {
          this._runNextLoopStep();
        }
      }

      this.primaryRig.root.rotation.y = dampAngle(
        this.primaryRig.root.rotation.y,
        this.desiredYaw,
        9.5,
        dt,
      );

      updateVillagerRig(this.primaryRig, dt);

      // Action-specific floating 3D FX (zZz on nap, golden sparkles on stargaze / happyDance!)
      const act = this.primaryRig.action;
      if (act === 'napping' || act === 'stargazing' || act === 'happyDance') {
        this.fxCooldown -= dt;
        if (this.fxCooldown <= 0) {
          this.fxCooldown = act === 'happyDance' ? 0.65 : 1.05;
          const tex = act === 'napping' ? getZzzTex() : getSparkleTex();
          const off = new THREE.Vector3((Math.random() - 0.5) * 0.45 + 0.22, 1.58, 0.16);
          this._spawnFx(tex, this.primaryRig.root.position.clone().add(off), act === 'napping' ? 0.28 : 0.24);
        }
      }
    }

    // Lively ambient background companions with gentle periodic micro-actions & occasional cute pop-ups!
    for (let i = 0; i < this.ambientRigs.length; i++) {
      this.ambientTimers[i] -= dt;
      if (this.ambientTimers[i] <= 0) {
        const nextAct = AMBIENT_MICRO_ACTIONS[Math.floor(Math.random() * AMBIENT_MICRO_ACTIONS.length)];
        this.ambientRigs[i].action = nextAct;
        this.ambientTimers[i] = nextAct === 'idle' ? 5.0 + Math.random() * 5.0 : 3.4 + Math.random() * 2.2;
        if (
          nextAct !== 'idle'
          && !this.activeSpeech
          && !this.roomPhysics.isMoveActive()
          && this.elapsed >= this.nextRandomSpeechAt
          && Math.random() < 0.35
        ) {
          const ambId = this.ambientRigs[i].root?.userData?.companionId;
          if (ambId) {
            const pool = Math.random() < 0.55 ? 'random_cute' : nextAct;
            this.speakRandom(pool, ambId, false);
          }
        }
      }
      updateVillagerRig(this.ambientRigs[i], dt);
    }

    const dio = this.dioramas[this.habitatId];
    if (dio) {
      dio.animate(dt, this.elapsed, {
        activePropId: this.activePropId,
        primaryAction: this.primaryRig?.action || 'idle',
        lanternBaseInt: this.lanternBaseInt,
      });
    }

    // Step 3D rigid-body physics, stacking, water splash & selection rings for all room items!
    this.roomPhysics.step(
      dt,
      this.elapsed,
      this.habitatId,
      this.activePropId,
      this.primaryRig?.action || 'idle',
    );

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.fxGroup.remove(pt.sprite);
        pt.sprite.material.dispose();
        this.particles.splice(i, 1);
      } else {
        const u = pt.age / pt.maxAge;
        pt.sprite.position.x += pt.vx * dt;
        pt.sprite.position.y += pt.vy * dt;
        pt.sprite.material.opacity = Math.sin(u * Math.PI);
      }
    }

    if (!this._drag.down && !this.roomPhysics.isMoveActive() && this.elapsed - this.lastDragTime > 5.5) {
      this.targetOrbitYaw = damp(this.targetOrbitYaw, 0, 0.9, dt);
      this.targetOrbitPitch = damp(this.targetOrbitPitch, 0, 0.9, dt);
    }
    this.orbitYaw = damp(this.orbitYaw, this.targetOrbitYaw, 8.0, dt);
    this.orbitPitch = damp(this.orbitPitch, this.targetOrbitPitch, 8.0, dt);

    const idleSway = this.roomPhysics.isMoveActive() ? 0 : Math.sin(this.elapsed * 0.45) * 0.032;
    const yaw = this.orbitYaw + idleSway;

    // Standard spherical OrbitControls camera positioning (default framing matches hero view!)
    const elev = THREE.MathUtils.clamp(0.255 + this.orbitPitch, 0.08, 1.15);

    // 360° + Roof Dollhouse cutaway in Greenhouse so any camera angle sees cleanly into the room!
    const ghRefs = this.dioramas.sunlit_greenhouse?.refs;
    if (ghRefs?.leftSideWall && ghRefs?.rightSideWall) {
      const camDirX = Math.sin(yaw);
      const camDirZ = Math.cos(yaw);
      ghRefs.rightSideWall.visible = camDirX < 0.45;
      ghRefs.leftSideWall.visible = camDirX > -0.45;
      if (ghRefs.backWallGroup) ghRefs.backWallGroup.visible = camDirZ > -0.35;
      if (ghRefs.roofGroup) ghRefs.roofGroup.visible = elev < 0.62;
    }

    const radius = 8.95;
    const lookY = 1.48;
    this.camera.position.set(
      Math.sin(yaw) * Math.cos(elev) * radius,
      lookY + Math.sin(elev) * radius,
      Math.cos(yaw) * Math.cos(elev) * radius,
    );
    this.camera.lookAt(0, lookY, 0.05);

    this.renderer.render(this.scene, this.camera);

    // Update character-anchored pop-up speech bubble timer & live 3D head tracking!
    if (this.activeSpeech) {
      if (this.roomPhysics.isMoveActive()) {
        this.dismissSpeech();
      } else {
        this.activeSpeech.remaining -= dt;
        if (this.activeSpeech.remaining <= 0) {
          this.dismissSpeech();
        } else {
          this._positionSpeechBubble();
        }
      }
    }
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this._bubbleHideTimer);
    cancelAnimationFrame(this._rafId);
    window.removeEventListener('storage', this._onStorage);
    this.resizeObserver?.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this._onPointerDown);
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerup', this._onPointerUp);
    el.removeEventListener('pointercancel', this._onPointerUp);
    el.removeEventListener('wheel', this._onWheel);
    this.renderer.dispose();
  }
}

const _instances = new Map();

window.__habitat3d = {
  mount(instanceId, containerEl, initialState, callbacks) {
    if (_instances.has(instanceId)) _instances.get(instanceId).dispose();
    const eng = new Habitat3DEngine(containerEl, initialState, callbacks);
    _instances.set(instanceId, eng);
    window.__habitat3dActive = eng;
    return true;
  },
  update(instanceId, state) {
    _instances.get(instanceId)?.updateState(state);
  },
  setPaused(instanceId, paused) {
    _instances.get(instanceId)?.setPaused(paused);
  },
  dispose(instanceId) {
    const eng = _instances.get(instanceId);
    if (eng) {
      eng.dispose();
      _instances.delete(instanceId);
      if (window.__habitat3dActive === eng) window.__habitat3dActive = null;
    }
  },
  // ---- Interactive Room Item Physics & Customization Bridge ----
  setUiSafeZones(instanceId, topPx, bottomPx) {
    _instances.get(instanceId)?.setUiSafeZones(topPx, bottomPx);
  },
  startRearrange(instanceId) {
    const eng = _instances.get(instanceId);
    if (!eng) return false;
    eng.uiActionCooldownUntil = performance.now() + 220;
    eng._drag.down = false;
    eng.dismissSpeech();
    return eng.roomPhysics.startRearrangeMode(eng.habitatId);
  },
  startMove(instanceId, propId) {
    const eng = _instances.get(instanceId);
    if (!eng) return null;
    eng.uiActionCooldownUntil = performance.now() + 200;
    eng.dismissSpeech();
    const info = eng.roomPhysics.startMove(eng.habitatId, propId);
    return info ? JSON.stringify(info) : null;
  },
  speakEvent(instanceId, poolKey, varsJson, actionLabel, actionId) {
    const eng = _instances.get(instanceId);
    if (!eng) return false;
    const vars = varsJson ? JSON.parse(varsJson) : {};
    return eng.speakEvent(poolKey, vars, actionLabel || null, actionId || null);
  },
  speakRandom(instanceId, poolKey, speakerId) {
    const eng = _instances.get(instanceId);
    if (!eng) return false;
    return eng.speakRandom(poolKey || 'random_cute', speakerId || null, true);
  },
  dismissSpeech(instanceId) {
    _instances.get(instanceId)?.dismissSpeech();
  },
  stopMove(instanceId) {
    const eng = _instances.get(instanceId);
    if (!eng) return;
    eng.uiActionCooldownUntil = performance.now() + 220;
    eng._drag.down = false;
    eng.roomPhysics.stopMove();
    // Normalize current yaw to [-pi, pi] so camera returns smoothly along the shortest arc!
    eng.orbitYaw = Math.atan2(Math.sin(eng.orbitYaw), Math.cos(eng.orbitYaw));
    eng.targetOrbitYaw = 0;
    eng.targetOrbitPitch = 0;
  },
  clearSelection(instanceId) {
    const eng = _instances.get(instanceId);
    if (!eng) return;
    eng.uiActionCooldownUntil = performance.now() + 200;
    eng._drag.down = false;
    eng.roomPhysics.clearSelection();
  },
  personalizeProp(instanceId, propId, optsJson) {
    const eng = _instances.get(instanceId);
    if (!eng) return null;
    eng.uiActionCooldownUntil = performance.now() + 200;
    const opts = typeof optsJson === 'string' ? JSON.parse(optsJson) : (optsJson || {});
    const info = eng.roomPhysics.personalizeItem(eng.habitatId, propId, opts);
    return info ? JSON.stringify(info) : null;
  },
  changeProp(instanceId, propId, newItemType) {
    const eng = _instances.get(instanceId);
    if (!eng) return null;
    eng.uiActionCooldownUntil = performance.now() + 200;
    const info = eng.roomPhysics.changeItemType(eng.habitatId, propId, newItemType);
    return info ? JSON.stringify(info) : null;
  },
  deleteProp(instanceId, propId) {
    const eng = _instances.get(instanceId);
    if (!eng) return false;
    eng.uiActionCooldownUntil = performance.now() + 200;
    return eng.roomPhysics.deleteItem(eng.habitatId, propId);
  },
  spawnProp(instanceId, itemType) {
    const eng = _instances.get(instanceId);
    if (!eng) return null;
    eng.uiActionCooldownUntil = performance.now() + 200;
    const info = eng.roomPhysics.spawnItem(eng.habitatId, itemType);
    return info ? JSON.stringify(info) : null;
  },
  resetRoomProps(instanceId) {
    const eng = _instances.get(instanceId);
    if (!eng) return;
    eng.uiActionCooldownUntil = performance.now() + 200;
    eng.roomPhysics.resetHabitat(eng.habitatId);
  },
  inviteProp(instanceId, propId) {
    const eng = _instances.get(instanceId);
    if (eng) {
      eng.uiActionCooldownUntil = performance.now() + 200;
      eng.roomPhysics.clearSelection();
      eng.inviteToProp(propId);
    }
  },
  getPlaceableItems(instanceId) {
    const eng = _instances.get(instanceId);
    const list = getPlaceableItemCatalog(eng?.catalog || getActiveCatalog());
    return JSON.stringify(list);
  },
  debug() {
    const eng = window.__habitat3dActive;
    if (!eng) return null;
    return {
      habitatId: eng.habitatId,
      themeId: eng.themeId,
      primaryId: eng.primaryId,
      action: eng.primaryRig?.action,
      yaw: eng.primaryRig?.root.rotation.y,
      leftLegX: eng.primaryRig?.leftLeg.rotation.x,
      rightArmX: eng.primaryRig?.rightArm.rotation.x,
      orbitYaw: +eng.orbitYaw.toFixed(3),
      orbitPitch: +eng.orbitPitch.toFixed(3),
      movingId: eng.roomPhysics.movingId,
      rearrangeAll: eng.roomPhysics.rearrangeAll,
      activeSpeech: eng.activeSpeech ? {
        speakerId: eng.activeSpeech.speakerId,
        level: eng.activeSpeech.level,
        badge: eng.activeSpeech.badge,
        text: eng.activeSpeech.text,
        remaining: +eng.activeSpeech.remaining.toFixed(2),
      } : null,
      speakEvent: (poolKey, vars, actionLabel, actionId) => eng.speakEvent(poolKey, vars || {}, actionLabel || null, actionId || null),
      speakRandom: (poolKey, speakerId) => eng.speakRandom(poolKey || 'random_cute', speakerId || null, true),
      dismissSpeech: () => eng.dismissSpeech(),
      uiSafeTop: eng.uiSafeTop,
      uiSafeBottom: eng.uiSafeBottom,
      catalogLoaded: Boolean(eng.catalog),
      projectItem: (id) => {
        const it = eng.roomPhysics.getItem(eng.habitatId, id);
        if (!it) return null;
        const rect = eng.renderer.domElement.getBoundingClientRect();
        const c = it.pos.clone();
        c.y += (it.meta.height || 0.4) * it.scale * 0.45;
        c.project(eng.camera);
        return {
          x: +(rect.left + (c.x * 0.5 + 0.5) * rect.width).toFixed(1),
          y: +(rect.top + (-c.y * 0.5 + 0.5) * rect.height).toFixed(1),
        };
      },
      items: eng.roomPhysics.getItems(eng.habitatId).map((i) => ({
        id: i.id,
        itemType: i.itemType,
        name: i.name,
        x: +i.pos.x.toFixed(2),
        y: +i.pos.y.toFixed(2),
        z: +i.pos.z.toFixed(2),
        tint: i.tint,
        scale: i.scale,
      })),
      selectItem: (id) => {
        const info = eng.roomPhysics.selectItem(eng.habitatId, id);
        if (info) eng.callbacks.onSelectProp?.(JSON.stringify(info));
        return info;
      },
      dropHigh: (id) => eng.roomPhysics.dropFromHigh(eng.habitatId, id),
      inviteToProp: (propId) => eng.inviteToProp(propId),
      setOrbit: (yaw, pitch = 0) => {
        eng.targetOrbitYaw = yaw;
        eng.orbitYaw = yaw;
        eng.targetOrbitPitch = pitch;
        eng.orbitPitch = pitch;
        eng.lastDragTime = eng.elapsed + 30;
      },
      poseForCheck: (action, yawRad) => {
        if (!eng.primaryRig) return;
        eng.walk.active = false;
        eng.walk.pauseTimer = 30;
        eng.primaryRig.action = action;
        eng.desiredYaw = yawRad;
        eng.primaryRig.root.rotation.y = yawRad;
        if (action === 'walking') {
          eng.primaryRig.walkBlend = 1.0;
          eng.primaryRig.stridePhase = Math.PI * 0.5;
        }
        const targetItem = action === 'sippingTea'
          ? eng.roomPhysics.findCompanionTarget(eng.habitatId, 'any_tea')
          : action === 'wateringPlant'
            ? eng.roomPhysics.findCompanionTarget(eng.habitatId, 'any_plant')
            : action === 'napping'
              ? eng.roomPhysics.findCompanionTarget(eng.habitatId, 'any_cushion')
              : null;
        if (targetItem) {
          eng.activePropId = targetItem.id;
          const pose = eng.roomPhysics.computeCompanionPoseForItem(targetItem);
          eng.primaryRig.root.position.copy(pose.standPos);
        } else {
          eng.activePropId = null;
          eng.primaryRig.root.position.copy(eng.dioramas[eng.habitatId].homePos);
        }
      },
    };
  },
};

window.dispatchEvent(new Event('habitat3d-ready'));
