import * as THREE from './three.module.min.js';
import { getKnitTexture, matteMat } from './textures.js';
import { getActiveCatalog, parseHexColor } from './catalog.js';
import { buildProceduralItemMesh } from './item_builder.js';

/**
 * Fallback appearance specs if buildVillagerRig is invoked before world_catalog.json loads.
 * At runtime, world_catalog.json (plus any Design Studio overrides) is the single source of truth!
 */
const FALLBACK_SPECS = {
  comp_yuzu: {
    species: 'capybara', fur: '#c58d5c', belly: '#dcb48b', snout: '#e6caa5',
    sweater: '#8eb17d', stripe: null, happyEyes: true, leafOnHead: true,
    earType: 'round_small', tailType: 'nub',
  },
  comp_luma: {
    species: 'otter', fur: '#946a4d', belly: '#e4ccb2', snout: '#e8d3bc',
    sweater: null, scarfColor: '#669994', darkPaws: '#5d4131', glowPebble: true,
    earType: 'round_small', tailType: 'otter',
  },
};

function createPearTorsoGeo() {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const y = t * 0.62;
    const r = Math.sin(t * Math.PI) * (0.28 + 0.08 * (1 - t));
    pts.push(new THREE.Vector2(Math.max(0.004, r), y));
  }
  return new THREE.LatheGeometry(pts, 24);
}

const _sharedPearGeo = createPearTorsoGeo();
const _sharedHeadGeo = new THREE.SphereGeometry(0.41, 22, 16);
const _sharedArmGeo = new THREE.CapsuleGeometry(0.088, 0.20, 6, 12);
const _sharedLegGeo = new THREE.CapsuleGeometry(0.095, 0.16, 6, 12);
const _sharedEyeGeo = new THREE.SphereGeometry(0.058, 12, 10);
const _sharedShineGeo = new THREE.SphereGeometry(0.019, 8, 6);
const _sharedBlushGeo = new THREE.SphereGeometry(0.072, 10, 8);

/** Resolves character appearance spec cleanly from centralized catalog or custom override. */
export function resolveCharacterSpec(companionId, customCharDef = null) {
  const catalog = getActiveCatalog();
  const charDef = customCharDef || catalog?.characters?.[companionId];
  const app = charDef?.appearance || FALLBACK_SPECS[companionId] || FALLBACK_SPECS.comp_yuzu;
  return {
    species: charDef?.species || app.species || 'capybara',
    fur: parseHexColor(app.fur, 0xc58d5c),
    belly: parseHexColor(app.belly, 0xdcb48b),
    snout: parseHexColor(app.snout, 0xe6caa5),
    sweater: app.sweater || null,
    stripe: app.stripe || null,
    scarfColor: app.scarfColor || null,
    darkPaws: app.darkPaws ? parseHexColor(app.darkPaws) : null,
    beak: app.beak ? parseHexColor(app.beak) : null,
    maskColor: app.maskColor ? parseHexColor(app.maskColor) : null,
    koiSpots: app.koiSpots ? parseHexColor(app.koiSpots) : null,
    earType: app.earType || 'round_small',
    tailType: app.tailType || 'nub',
    happyEyes: Boolean(app.happyEyes),
    frogEyes: Boolean(app.frogEyes),
    sleepyEyes: Boolean(app.sleepyEyes),
    pinkNose: Boolean(app.pinkNose),
    whiteBrows: Boolean(app.whiteBrows),
    bandanaOnly: Boolean(app.bandanaOnly),
    leafOnHead: Boolean(app.leafOnHead),
    lilyBeret: Boolean(app.lilyBeret),
    quills: Boolean(app.quills),
    shell: Boolean(app.shell),
    glowPebble: Boolean(app.glowPebble),
    owlFace: Boolean(app.owlFace),
    wings: Boolean(app.wings),
    axolotlGills: Boolean(app.axolotlGills),
    hoverFloat: Boolean(app.hoverFloat),
    fireflyHood: Boolean(app.fireflyHood),
    glowBelly: Boolean(app.glowBelly),
    heronPlume: Boolean(app.heronPlume),
  };
}

// ---- REUSABLE 3D ACCESSORY & ACTION PROP BUILDERS (shared by Rig + Design Studio!) ----

export function buildBeanieMesh() {
  const beanie = new THREE.Group();
  const beanieMat = matteMat(0xffffff, { map: getKnitTexture('#c9704b'), roughness: 0.92 });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    beanieMat,
  );
  dome.position.set(0, -0.06, 0);
  dome.castShadow = true;
  beanie.add(dome);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.062, 8, 22), beanieMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -0.04, 0);
  beanie.add(cuff);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), matteMat(0xf5ebd8, { roughness: 0.96 }));
  pom.position.set(0, 0.27, 0);
  beanie.add(pom);
  return beanie;
}

export function buildGlassesMesh() {
  const glasses = new THREE.Group();
  const frameMat = matteMat(0x9a6d3c, { roughness: 0.32, metalness: 0.65 });
  const lensMat = matteMat(0xe8f4ff, { roughness: 0.08, transparent: true, opacity: 0.24 });
  for (const s of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.015, 8, 20), frameMat);
    rim.position.set(s * 0.155, 0, 0);
    glasses.add(rim);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.098, 16), lensMat);
    lens.position.set(s * 0.155, 0, 0);
    glasses.add(lens);
  }
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.10, 8), frameMat);
  bridge.rotation.z = Math.PI / 2;
  glasses.add(bridge);
  return glasses;
}

export function buildScarfMesh() {
  const scarf = new THREE.Group();
  const scarfMat = matteMat(0xffffff, { map: getKnitTexture('#cf724d', '#f4e8d1'), roughness: 0.92 });
  const sRing = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.072, 10, 22), scarfMat);
  sRing.rotation.x = Math.PI / 2;
  sRing.castShadow = true;
  scarf.add(sRing);
  const sTail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.25, 0.048), scarfMat);
  sTail.position.set(0.15, -0.15, 0.23);
  sTail.rotation.z = -0.18;
  scarf.add(sTail);
  return scarf;
}

export function buildMatchaCupMesh() {
  const matchaCup = new THREE.Group();
  const cupBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.082, 0.14, 16),
    matteMat(0xf7efe0, { roughness: 0.22 }),
  );
  cupBody.castShadow = true;
  matchaCup.add(cupBody);
  const teaDisk = new THREE.Mesh(new THREE.CircleGeometry(0.095, 14), matteMat(0x8bb66c, { roughness: 0.28 }));
  teaDisk.rotation.x = -Math.PI / 2;
  teaDisk.position.y = 0.062;
  matchaCup.add(teaDisk);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.015, 8, 14), matteMat(0xf7efe0, { roughness: 0.25 }));
  handle.position.set(0.11, 0, 0);
  matchaCup.add(handle);
  return matchaCup;
}

export function buildMiniLanternMesh() {
  const miniLantern = new THREE.Group();
  const lBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.19, 14),
    matteMat(0xffd27d, { roughness: 0.4, emissive: 0xffa834, emissiveIntensity: 0.85 }),
  );
  miniLantern.add(lBody);
  for (const y of [-0.10, 0.10]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 12), matteMat(0x6e4a2e));
    cap.position.y = y;
    miniLantern.add(cap);
  }
  miniLantern.position.set(0, -0.06, 0.06);
  return miniLantern;
}

export function buildWateringCanMesh() {
  const waterCan = new THREE.Group();
  const canMat = matteMat(0xf0e4cf, { roughness: 0.32, metalness: 0.15 });
  const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.18, 16), canMat);
  canBody.castShadow = true;
  waterCan.add(canBody);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.24, 10), canMat);
  spout.position.set(0, 0.04, 0.17);
  spout.rotation.x = Math.PI * 0.34;
  waterCan.add(spout);
  const rose = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.022, 0.04, 12),
    matteMat(0xd4a450, { roughness: 0.3, metalness: 0.5 }),
  );
  rose.position.set(0, 0.11, 0.27);
  rose.rotation.x = Math.PI * 0.34;
  waterCan.add(rose);
  const canHandle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.016, 8, 14, Math.PI * 1.15), canMat);
  canHandle.position.set(0, 0.03, -0.10);
  canHandle.rotation.y = Math.PI / 2;
  waterCan.add(canHandle);
  return waterCan;
}

export function buildOpenBookMesh() {
  const book = new THREE.Group();
  const coverMat = matteMat(0xb85e43, { roughness: 0.72 });
  const pageMat = matteMat(0xfbf4e4, { roughness: 0.88 });
  const bookmarkMat = matteMat(0x88b07b, { roughness: 0.7 });

  for (const s of [-1, 1]) {
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.018, 0.23), coverMat);
    cover.position.set(s * 0.082, 0, 0);
    cover.rotation.z = s * 0.26;
    cover.castShadow = true;
    book.add(cover);

    const pages = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.024, 0.21), pageMat);
    pages.position.set(s * 0.078, 0.018, 0);
    pages.rotation.z = s * 0.26;
    book.add(pages);
  }
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.23, 8), coverMat);
  spine.rotation.x = Math.PI / 2;
  spine.position.set(0, -0.012, 0);
  book.add(spine);

  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.008, 0.10), bookmarkMat);
  ribbon.position.set(0.02, 0.03, 0.12);
  ribbon.rotation.x = 0.25;
  book.add(ribbon);
  return book;
}

/** Builds a standalone accessory/action prop for the Design Studio 3D turntable. */
export function buildAccessoryPreview(itemId) {
  switch (itemId) {
    case 'acc_knit_beanie': return buildBeanieMesh();
    case 'acc_round_glasses': return buildGlassesMesh();
    case 'acc_plaid_scarf': return buildScarfMesh();
    case 'acc_matcha_cup': return buildMatchaCupMesh();
    case 'acc_paper_lantern': return buildMiniLanternMesh();
    case 'prop_watering_can': return buildWateringCanMesh();
    case 'prop_open_book': return buildOpenBookMesh();
    default: return null;
  }
}

/**
 * Builds a complete, independently articulated 3D Animal Crossing villager rig
 * directly from centralized world_catalog.json (or a live Design Studio custom spec).
 */
export function buildVillagerRig(companionId, customCharDef = null) {
  const spec = resolveCharacterSpec(companionId, customCharDef);
  const furMat = matteMat(spec.fur, { roughness: 0.88 });
  const bellyMat = matteMat(spec.belly, { roughness: 0.88 });
  const snoutMat = matteMat(spec.snout, { roughness: 0.86 });
  const pawMat = spec.darkPaws ? matteMat(spec.darkPaws, { roughness: 0.85 }) : furMat;
  const darkEyeMat = matteMat(0x231914, { roughness: 0.10, metalness: 0.08 });
  const shineMat = matteMat(0xffffff, { roughness: 0.05, emissive: 0xffffff, emissiveIntensity: 0.35 });
  const blushMat = matteMat(0xe88b82, { roughness: 0.92, transparent: true, opacity: 0.62 });

  const root = new THREE.Group();
  root.name = `villager_${companionId}`;
  root.userData = { companionId, hitKind: 'companion' };

  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.27, 0);
  root.add(pelvis);

  // ---- LEGS (hip-pivoted for true 3D stride & sitting!) ----
  function makeLeg(sideSign) {
    const hip = new THREE.Group();
    hip.position.set(sideSign * 0.14, 0.04, 0);
    const mesh = new THREE.Mesh(_sharedLegGeo, spec.beak ? matteMat(spec.beak) : pawMat);
    mesh.position.set(0, -0.14, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hip.add(mesh);

    const foot = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 14, 10),
      spec.beak ? matteMat(spec.beak) : pawMat,
    );
    foot.scale.set(0.95, 0.56, 1.30);
    foot.position.set(0, -0.25, 0.045);
    foot.castShadow = true;
    hip.add(foot);
    return hip;
  }
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  if (spec.species === 'koi') {
    leftLeg.visible = false;
    rightLeg.visible = false;
  }
  pelvis.add(leftLeg, rightLeg);

  // ---- TORSO NODE ----
  const torso = new THREE.Group();
  pelvis.add(torso);

  const bodyMesh = new THREE.Mesh(_sharedPearGeo, furMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  torso.add(bodyMesh);

  // Soft cream tummy patch (only when not wearing a full knit sweater!)
  if (!spec.sweater || spec.glowBelly) {
    const tummy = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), bellyMat);
    tummy.scale.set(0.92, 1.00, 0.56);
    tummy.position.set(0, 0.28, 0.21);
    if (spec.glowBelly) {
      tummy.material = matteMat(0xffe69c, {
        roughness: 0.4,
        emissive: 0xffc857,
        emissiveIntensity: 0.72,
      });
    }
    torso.add(tummy);
  }

  // Cozy knitted outfit
  if (spec.sweater) {
    const knitTex = getKnitTexture(spec.sweater, spec.stripe);
    const knitMat = matteMat(0xffffff, { map: knitTex, roughness: 0.92 });
    const sweaterMesh = new THREE.Mesh(_sharedPearGeo, knitMat);
    sweaterMesh.scale.set(1.045, 0.80, 1.045);
    sweaterMesh.position.set(0, 0.11, 0);
    sweaterMesh.castShadow = true;
    sweaterMesh.receiveShadow = true;
    torso.add(sweaterMesh);

    const trimMat = matteMat(spec.sweater, { roughness: 0.92 });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.032, 8, 20), trimMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.55, 0);
    torso.add(collar);

    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.028, 8, 20), trimMat);
    hem.rotation.x = Math.PI / 2;
    hem.position.set(0, 0.15, 0);
    torso.add(hem);

    if (spec.species === 'cat' || spec.species === 'hedgehog' || spec.species === 'owl') {
      const btnMat = matteMat(0xb68955, { roughness: 0.55 });
      for (let b = 0; b < 3; b++) {
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.015, 10), btnMat);
        btn.rotation.x = Math.PI / 2;
        btn.position.set(0, 0.45 - b * 0.10, 0.31 + b * 0.014);
        torso.add(btn);
      }
    }
  }

  if (spec.scarfColor) {
    const sMat = matteMat(0xffffff, {
      map: getKnitTexture(spec.scarfColor, spec.species === 'tanuki' ? '#f3e3c9' : null),
      roughness: 0.92,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.068, 10, 22), sMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.56, 0);
    ring.castShadow = true;
    torso.add(ring);

    const drop = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.045), sMat);
    drop.position.set(0.13, 0.41, 0.25);
    drop.rotation.z = -0.14;
    torso.add(drop);
  }

  if (spec.shell) {
    const shellGroup = new THREE.Group();
    shellGroup.position.set(0, 0.32, -0.18);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
      matteMat(0x7c6041, { roughness: 0.72 }),
    );
    dome.rotation.x = -Math.PI * 0.48;
    dome.castShadow = true;
    shellGroup.add(dome);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.042, 8, 22), matteMat(0xc9b48a));
    rim.position.set(0, 0, 0.04);
    shellGroup.add(rim);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.14, 8), matteMat(0x6d9955));
    stem.position.set(0, 0.25, -0.12);
    stem.rotation.x = -0.4;
    shellGroup.add(stem);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), matteMat(0x88bc64));
    leaf.scale.set(1.3, 0.35, 0.8);
    leaf.position.set(0.04, 0.32, -0.16);
    shellGroup.add(leaf);
    torso.add(shellGroup);
  }

  if (spec.koiSpots) {
    const spotMat = matteMat(spec.koiSpots, { roughness: 0.45 });
    for (const [x, y, z, r] of [[0.14, 0.35, 0.16, 0.11], [-0.15, 0.22, -0.12, 0.12], [0.0, 0.85, 0.22, 0.15]]) {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), spotMat);
      sp.position.set(x, y, z);
      torso.add(sp);
    }
  }

  let fireflyWings = null;
  if (spec.species === 'firefly') {
    fireflyWings = new THREE.Group();
    fireflyWings.position.set(0, 0.44, -0.22);
    const wMat = matteMat(0xfef7e4, { roughness: 0.3, transparent: true, opacity: 0.82 });
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), wMat);
      w.scale.set(1.35, 0.65, 0.16);
      w.position.set(s * 0.22, 0.05, -0.05);
      w.rotation.z = s * 0.32;
      w.rotation.y = -s * 0.45;
      fireflyWings.add(w);
    }
    torso.add(fireflyWings);
  }

  if (spec.glowPebble) {
    const pebble = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 14, 10),
      matteMat(0xffd770, { roughness: 0.2, emissive: 0xffaa33, emissiveIntensity: 0.9 }),
    );
    pebble.scale.set(1.15, 0.95, 0.78);
    pebble.position.set(0, 0.39, 0.30);
    torso.add(pebble);
  }

  // ---- ARMS (shoulder-pivoted! Independent 3D swing, stretch, wave, read, sip!) ----
  function makeArm(sideSign) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * 0.31, 0.49, 0.02);
    const armMat = spec.wings ? furMat : pawMat;
    const armMesh = new THREE.Mesh(_sharedArmGeo, armMat);
    armMesh.position.set(0, -0.14, 0);
    if (spec.wings) armMesh.scale.set(0.85, 1.15, 1.35);
    armMesh.castShadow = true;
    shoulder.add(armMesh);

    if (spec.sweater && !spec.bandanaOnly && !spec.wings) {
      const sleeve = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.098, 0.09, 6, 12),
        matteMat(spec.sweater, { roughness: 0.92 }),
      );
      sleeve.position.set(0, -0.055, 0);
      shoulder.add(sleeve);
    }
    return shoulder;
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  leftArm.rotation.z = -0.26;
  rightArm.rotation.z = 0.26;
  torso.add(leftArm, rightArm);

  // Standardized `held_prop_socket` mounted on right paw
  const heldPropSocket = new THREE.Group();
  heldPropSocket.position.set(0.02, -0.26, 0.12);
  rightArm.add(heldPropSocket);

  // Chest-mounted open 3D book socket (held cleanly between both paws during `reading`!)
  const openBook = buildOpenBookMesh();
  openBook.position.set(0, 0.44, 0.42);
  openBook.rotation.x = 0.42;
  openBook.visible = false;
  torso.add(openBook);

  const neckSocket = new THREE.Group();
  neckSocket.position.set(0, 0.56, 0);
  torso.add(neckSocket);

  // ---- TAIL NODE ----
  const tail = new THREE.Group();
  tail.position.set(0, 0.18, -0.28);
  if (spec.tailType === 'cat' || spec.tailType === 'otter') {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.04, -0.18),
      new THREE.Vector3(0, 0.20, -0.26),
    ]);
    const tMesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 12, spec.tailType === 'otter' ? 0.08 : 0.055, 10, false),
      furMat,
    );
    tMesh.castShadow = true;
    tail.add(tMesh);
  } else if (spec.tailType === 'ringed') {
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(
        new THREE.SphereGeometry(0.11 + (i === 2 ? 0.02 : 0), 12, 10),
        i % 2 === 0 ? furMat : bellyMat,
      );
      seg.position.set(0, i * 0.06, -0.09 - i * 0.095);
      seg.castShadow = true;
      tail.add(seg);
    }
  } else if (spec.tailType === 'curled') {
    const curl = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.058, 10, 16, Math.PI * 1.45), furMat);
    curl.rotation.y = Math.PI / 2;
    curl.position.set(0, 0.10, -0.09);
    tail.add(curl);
  } else if (spec.tailType === 'puff') {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), bellyMat);
    puff.position.set(0, 0.02, -0.04);
    tail.add(puff);
  } else if (spec.tailType === 'glow_tail') {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 14, 12),
      matteMat(0xffe17d, { roughness: 0.3, emissive: 0xffbe3d, emissiveIntensity: 0.95 }),
    );
    bulb.position.set(0, 0.04, -0.08);
    tail.add(bulb);
  } else if (spec.tailType === 'koi') {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 10), matteMat(0xeb844c, { roughness: 0.5 }));
    fin.scale.set(0.35, 1, 1);
    fin.rotation.x = -Math.PI * 0.58;
    fin.position.set(0, -0.06, -0.14);
    tail.add(fin);
  } else if (spec.tailType === 'bird' || spec.tailType === 'nub') {
    const nub = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 8), furMat);
    nub.rotation.x = -Math.PI * 0.6;
    nub.position.set(0, 0.02, -0.04);
    tail.add(nub);
  }
  pelvis.add(tail);

  // ---- HEAD NODE ----
  const head = new THREE.Group();
  head.position.set(0, 0.60, 0);
  torso.add(head);

  const cranium = new THREE.Mesh(_sharedHeadGeo, furMat);
  cranium.position.set(0, 0.34, 0);
  cranium.scale.set(1.08, 0.96, 1.02);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  head.add(cranium);

  if (spec.fireflyHood) {
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.435, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.72),
      matteMat(0x3f4968, { roughness: 0.9 }),
    );
    hood.position.set(0, 0.35, -0.05);
    hood.rotation.x = -Math.PI * 0.42;
    hood.castShadow = true;
    head.add(hood);
  }

  if (spec.owlFace) {
    for (const s of [-1, 1]) {
      const disc = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), snoutMat);
      disc.scale.set(1.0, 1.06, 0.26);
      disc.position.set(s * 0.145, 0.35, 0.315);
      head.add(disc);
    }
  }

  if (spec.maskColor) {
    const maskMat = matteMat(spec.maskColor, { roughness: 0.88 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), maskMat);
      m.scale.set(1.15, 0.92, 0.42);
      m.position.set(s * 0.16, 0.34, 0.35);
      head.add(m);
    }
  }

  if (spec.beak) {
    const beakMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.095, spec.species === 'heron' ? 0.28 : 0.16, 14),
      matteMat(spec.beak, { roughness: 0.52 }),
    );
    beakMesh.rotation.x = Math.PI / 2;
    beakMesh.scale.set(spec.species === 'duckling' ? 1.55 : 0.95, 1.0, spec.species === 'duckling' ? 0.65 : 0.95);
    beakMesh.position.set(0, 0.27, 0.46);
    beakMesh.castShadow = true;
    head.add(beakMesh);
  } else if (spec.species !== 'frog' && spec.species !== 'axolotl' && spec.species !== 'firefly' && spec.species !== 'tortoise') {
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), snoutMat);
    muzzle.scale.set(spec.species === 'capybara' ? 1.25 : 1.12, spec.species === 'capybara' ? 1.02 : 0.84, 0.85);
    muzzle.position.set(0, 0.25, 0.36);
    head.add(muzzle);

    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(spec.species === 'capybara' ? 0.055 : 0.044, 12, 8),
      matteMat(spec.pinkNose ? 0xe88b92 : 0x3b2820, { roughness: 0.35 }),
    );
    nose.scale.set(1.25, 0.85, 0.85);
    nose.position.set(0, 0.295, 0.485);
    head.add(nose);
  }

  if (!spec.beak) {
    const smileGeo = new THREE.TorusGeometry(0.055, 0.011, 8, 14, Math.PI * 0.75);
    const smile = new THREE.Mesh(smileGeo, darkEyeMat);
    smile.position.set(0, 0.23, 0.47);
    smile.rotation.z = Math.PI * 1.12;
    head.add(smile);
  }

  // ---- EXPRESSIVE 3D EYES + BLINKING EYELIDS ----
  const eyesGroup = new THREE.Group();
  const eyelids = [];
  const eyeY = spec.frogEyes ? 0.66 : 0.37;
  const eyeZ = spec.frogEyes ? 0.16 : 0.375;
  const eyeSpread = spec.frogEyes ? 0.22 : 0.175;

  for (const s of [-1, 1]) {
    if (spec.frogEyes) {
      const bump = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), furMat);
      bump.position.set(s * eyeSpread, eyeY, 0.08);
      bump.castShadow = true;
      head.add(bump);
    }

    if (spec.happyEyes) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.014, 8, 14, Math.PI * 0.82), darkEyeMat);
      arc.position.set(s * eyeSpread, eyeY - 0.01, eyeZ + 0.03);
      arc.rotation.z = 0.28;
      arc.rotation.y = s * 0.26;
      eyesGroup.add(arc);
    } else {
      const eye = new THREE.Mesh(_sharedEyeGeo, darkEyeMat);
      eye.scale.set(0.92, 1.12, 0.72);
      eye.position.set(s * eyeSpread, eyeY, eyeZ);
      eyesGroup.add(eye);

      const shine = new THREE.Mesh(_sharedShineGeo, shineMat);
      shine.position.set(s * eyeSpread - 0.018, eyeY + 0.025, eyeZ + 0.036);
      eyesGroup.add(shine);

      const lid = new THREE.Mesh(
        new THREE.SphereGeometry(0.064, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        spec.owlFace ? snoutMat : furMat,
      );
      lid.position.set(s * eyeSpread, eyeY + 0.005, eyeZ + 0.004);
      lid.rotation.x = spec.sleepyEyes ? -0.55 : -1.55;
      eyesGroup.add(lid);
      eyelids.push({ mesh: lid, restAngle: spec.sleepyEyes ? -0.55 : -1.55 });
    }

    const blush = new THREE.Mesh(_sharedBlushGeo, blushMat);
    blush.scale.set(1.25, 0.78, 0.35);
    blush.position.set(s * 0.26, 0.27, 0.33);
    blush.rotation.y = s * 0.45;
    head.add(blush);

    if (spec.whiteBrows) {
      const brow = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), snoutMat);
      brow.scale.set(1.3, 0.8, 0.5);
      brow.position.set(s * 0.13, 0.49, 0.36);
      head.add(brow);
    }
  }
  head.add(eyesGroup);

  // ---- EARS / GILLS / QUILLS / CROWN DETAILS ----
  const leftEar = new THREE.Group();
  const rightEar = new THREE.Group();
  head.add(leftEar, rightEar);

  if (spec.earType === 'round_small') {
    for (const [grp, s] of [[leftEar, -1], [rightEar, 1]]) {
      grp.position.set(s * 0.28, 0.64, 0.0);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), furMat);
      e.scale.set(1.0, 1.0, 0.58);
      e.castShadow = true;
      grp.add(e);
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), matteMat(0x8a5e44));
      inner.scale.set(1, 1, 0.45);
      inner.position.set(0, -0.01, 0.045);
      grp.add(inner);
    }
  } else if (spec.earType === 'cat' || spec.earType === 'panda') {
    const innerColor = spec.earType === 'panda' ? 0x5c3a28 : 0xf0a6a6;
    for (const [grp, s] of [[leftEar, -1], [rightEar, 1]]) {
      grp.position.set(s * 0.24, 0.66, 0.0);
      const outer = new THREE.Mesh(
        new THREE.ConeGeometry(0.135, 0.28, 12),
        spec.earType === 'panda' ? snoutMat : furMat,
      );
      outer.position.set(0, 0.10, 0);
      outer.rotation.z = -s * 0.22;
      outer.scale.set(1, 1, 0.55);
      outer.castShadow = true;
      grp.add(outer);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.18, 10), matteMat(innerColor));
      inner.position.set(0, 0.08, 0.04);
      inner.rotation.z = -s * 0.22;
      inner.scale.set(1, 1, 0.4);
      grp.add(inner);
    }
  } else if (spec.earType === 'lop') {
    for (const [grp, s] of [[leftEar, -1], [rightEar, 1]]) {
      grp.position.set(s * 0.34, 0.56, 0.0);
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.32, 6, 12), furMat);
      ear.scale.set(1.0, 1.0, 0.55);
      ear.position.set(s * 0.09, -0.22, 0.02);
      ear.rotation.z = s * 0.26;
      ear.castShadow = true;
      grp.add(ear);
    }
  } else if (spec.earType === 'antennae') {
    const antMat = matteMat(0x3f4968);
    const tipMat = matteMat(0xffd268, { emissive: 0xffb833, emissiveIntensity: 0.7 });
    for (const [grp, s] of [[leftEar, -1], [rightEar, 1]]) {
      grp.position.set(s * 0.14, 0.72, 0.04);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 8), antMat);
      stem.position.set(s * 0.05, 0.10, 0);
      stem.rotation.z = -s * 0.32;
      grp.add(stem);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), tipMat);
      tip.position.set(s * 0.10, 0.21, 0);
      grp.add(tip);
    }
  }

  if (spec.axolotlGills) {
    const gillMat = matteMat(0xee859a, { roughness: 0.8 });
    for (const [grp, s] of [[leftEar, -1], [rightEar, 1]]) {
      grp.position.set(s * 0.39, 0.36, 0);
      for (let i = -1; i <= 1; i++) {
        const frond = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.18, 6, 10), gillMat);
        frond.position.set(s * 0.12, i * 0.12, -0.02);
        frond.rotation.z = -s * (Math.PI / 2 - i * 0.38);
        grp.add(frond);
      }
    }
  }

  if (spec.quills) {
    const quillMat = matteMat(0x7c5339, { roughness: 0.85 });
    for (let i = 0; i < 11; i++) {
      const a = (i / 10) * Math.PI - Math.PI / 2;
      const q = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.24, 10), quillMat);
      q.position.set(Math.sin(a) * 0.38, 0.38 + Math.cos(a) * 0.34, -0.14);
      q.rotation.z = -a;
      q.rotation.x = -0.35;
      q.castShadow = true;
      head.add(q);
    }
  }

  if (spec.heronPlume) {
    const p = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 8), furMat);
    p.position.set(0, 0.72, -0.18);
    p.rotation.x = -0.95;
    head.add(p);
  }

  let defaultCrownProp = null;
  if (spec.leafOnHead || spec.lilyBeret) {
    defaultCrownProp = new THREE.Group();
    defaultCrownProp.position.set(spec.lilyBeret ? -0.12 : 0, 0.74, 0.02);
    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(spec.lilyBeret ? 0.16 : 0.12, 12, 10),
      matteMat(0x7cb362, { roughness: 0.65 }),
    );
    leaf.scale.set(1.3, 0.30, 0.85);
    leaf.rotation.z = spec.lilyBeret ? 0.32 : 0.12;
    leaf.castShadow = true;
    defaultCrownProp.add(leaf);
    head.add(defaultCrownProp);
  }

  const headSocket = new THREE.Group();
  headSocket.position.set(0, 0.72, 0.0);
  head.add(headSocket);

  const eyesSocket = new THREE.Group();
  eyesSocket.position.set(0, eyeY, eyeZ + 0.07);
  head.add(eyesSocket);

  // ---- MOUNT UNIVERSAL 3D ACCESSORIES ON SOCKETS ----
  const accessories = {};
  const beanie = buildBeanieMesh();
  beanie.visible = false;
  headSocket.add(beanie);
  accessories.acc_knit_beanie = beanie;

  const glasses = buildGlassesMesh();
  glasses.visible = false;
  eyesSocket.add(glasses);
  accessories.acc_round_glasses = glasses;

  const scarf = buildScarfMesh();
  scarf.visible = false;
  neckSocket.add(scarf);
  accessories.acc_plaid_scarf = scarf;

  const matchaCup = buildMatchaCupMesh();
  matchaCup.visible = false;
  heldPropSocket.add(matchaCup);
  accessories.acc_matcha_cup = matchaCup;

  const miniLantern = buildMiniLanternMesh();
  miniLantern.visible = false;
  heldPropSocket.add(miniLantern);
  accessories.acc_paper_lantern = miniLantern;

  // Dynamically mount ANY custom LLM-generated 3D accessories added to world_catalog.json!
  const catalogItems = getActiveCatalog()?.items || [];
  for (const item of catalogItems) {
    if (!item?.id || accessories[item.id] || item.category !== 'accessory' || !item.model3d) continue;
    const customMesh = buildProceduralItemMesh(item.model3d);
    customMesh.visible = false;
    if (item.socket === 'head_socket') {
      headSocket.add(customMesh);
    } else if (item.socket === 'eyes_socket') {
      eyesSocket.add(customMesh);
    } else if (item.socket === 'neck_socket') {
      neckSocket.add(customMesh);
    } else {
      heldPropSocket.add(customMesh);
    }
    accessories[item.id] = customMesh;
  }

  const waterCan = buildWateringCanMesh();
  waterCan.visible = false;
  heldPropSocket.add(waterCan);

  const droplets = [];
  const dropMat = matteMat(0x7ec8e3, { roughness: 0.15, emissive: 0x4aa8d8, emissiveIntensity: 0.3 });
  for (let i = 0; i < 5; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), dropMat);
    d.visible = false;
    waterCan.add(d);
    droplets.push(d);
  }

  return {
    companionId,
    spec,
    root,
    pelvis,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    tail,
    leftEar,
    rightEar,
    eyelids,
    fireflyWings,
    defaultCrownProp,
    heldPropSocket,
    openBook,
    accessories,
    waterCan,
    droplets,
    action: 'idle',
    walkBlend: 0,
    stridePhase: 0,
    blinkTimer: 2.0 + Math.random() * 2.5,
    blinkProgress: 0,
    hopTimer: 0,
    clock: Math.random() * 6.0,
    equipped: {},
  };
}

/** Applies equipped cosmetic map cleanly onto the 3D rig's bone sockets (built-in + custom LLM items!). */
export function applyRigAccessories(rig, equipped = {}) {
  rig.equipped = equipped || {};
  const headId = rig.equipped.head_socket;
  const neckId = rig.equipped.neck_socket;

  const equippedSet = new Set([headId, neckId, rig.equipped.held_prop_socket].filter(Boolean));
  for (const [accId, mesh] of Object.entries(rig.accessories)) {
    if (accId === 'acc_matcha_cup' || accId === 'acc_paper_lantern') continue; // managed per-action in updateVillagerRig
    mesh.visible = equippedSet.has(accId);
  }
  if (rig.defaultCrownProp) {
    rig.defaultCrownProp.visible = !headId || headId === 'acc_round_glasses';
  }
}

function damp(cur, target, speed, dt) {
  return cur + (target - cur) * (1 - Math.exp(-speed * dt));
}

/**
 * Advances all 10 independently articulated 3D bone actions smoothly at 60fps:
 * idle, walking, sippingTea, wateringPlant, napping, stretching, reading,
 * waving, stargazing, happyDance.
 */
export function updateVillagerRig(rig, dt) {
  rig.clock += dt;
  const t = rig.clock;
  const act = rig.action;

  const isWalk = act === 'walking';
  const isSip = act === 'sippingTea';
  const isWater = act === 'wateringPlant';
  const isNap = act === 'napping';
  const isStretch = act === 'stretching';
  const isRead = act === 'reading';
  const isWave = act === 'waving';
  const isStar = act === 'stargazing';
  const isDance = act === 'happyDance';

  rig.walkBlend = damp(rig.walkBlend, isWalk ? 1 : 0, 10, dt);
  rig.stridePhase += dt * 10.5 * rig.walkBlend;

  const breath = 0.5 + 0.5 * Math.sin(t * 2.4);
  const stride = Math.sin(rig.stridePhase) * rig.walkBlend;
  const stepBounce = Math.abs(stride);
  const stretchWave = 0.5 + 0.5 * Math.sin(t * 2.1);
  const danceBeat = Math.sin(t * 7.8);
  const danceHop = Math.abs(danceBeat);

  let hopY = 0;
  let hopSquash = 1.0;
  if (rig.hopTimer > 0) {
    rig.hopTimer = Math.max(0, rig.hopTimer - dt);
    const p = 1.0 - rig.hopTimer / 0.65;
    hopY = Math.sin(p * Math.PI) * 0.42;
    hopSquash = 1.0 + Math.sin(p * Math.PI * 2) * 0.08;
  }

  // ---- 1. PELVIS & TORSO ----
  const floatY = rig.spec.hoverFloat ? 0.16 + Math.sin(t * 2.6) * 0.07 : 0;
  const targetPelvisY = isNap
    ? 0.19
    : isDance
      ? 0.27 + danceHop * 0.14 + floatY
      : isWave
        ? 0.27 + Math.abs(Math.sin(t * 4.8)) * 0.05 + floatY
        : isWalk
          ? 0.27 + stepBounce * 0.075 + floatY
          : 0.27 + floatY;
  rig.pelvis.position.y = damp(rig.pelvis.position.y, targetPelvisY + hopY, 12, dt);

  const baseScaleY = isStretch
    ? 1.04 + stretchWave * 0.07
    : isNap
      ? 0.94 + breath * 0.025
      : isDance
        ? 0.98 + danceHop * 0.06
        : 1.0 + breath * 0.022;
  const baseScaleXZ = isStretch
    ? 0.97 - stretchWave * 0.035
    : isNap
      ? 1.05 - breath * 0.015
      : 1.0 - breath * 0.012;

  rig.torso.scale.y = damp(rig.torso.scale.y, baseScaleY * hopSquash, 10, dt);
  rig.torso.scale.x = damp(rig.torso.scale.x, baseScaleXZ * (2.0 - hopSquash), 10, dt);
  rig.torso.scale.z = damp(rig.torso.scale.z, baseScaleXZ * (2.0 - hopSquash), 10, dt);

  const tTorsoZ = isWalk
    ? stride * 0.08
    : isDance
      ? danceBeat * 0.14
      : isStar
        ? Math.sin(t * 1.4) * 0.06
        : Math.sin(t * 1.5) * 0.02;
  const tTorsoX = isWater
    ? 0.14
    : isNap
      ? 0.08
      : isStretch
        ? -0.09 * stretchWave
        : isStar
          ? -0.08
          : isRead
            ? 0.06
            : 0.0;
  rig.torso.rotation.z = damp(rig.torso.rotation.z, tTorsoZ, 10, dt);
  rig.torso.rotation.x = damp(rig.torso.rotation.x, tTorsoX, 8, dt);

  // ---- 2. INDEPENDENT 3D LEGS ----
  let tLeftLegX = 0;
  let tRightLegX = 0;
  let tLegOutZ = 0;
  if (isWalk) {
    tLeftLegX = stride * 0.68;
    tRightLegX = -stride * 0.68;
  } else if (isNap) {
    tLeftLegX = -1.18;
    tRightLegX = -1.18;
    tLegOutZ = 0.22;
  } else if (isDance) {
    tLeftLegX = danceBeat * 0.44;
    tRightLegX = -danceBeat * 0.44;
    tLegOutZ = 0.08;
  }
  rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, tLeftLegX, 12, dt);
  rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, tRightLegX, 12, dt);
  rig.leftLeg.rotation.z = damp(rig.leftLeg.rotation.z, -tLegOutZ, 10, dt);
  rig.rightLeg.rotation.z = damp(rig.rightLeg.rotation.z, tLegOutZ, 10, dt);

  // ---- 3. INDEPENDENT 3D ARMS ----
  let tLeftArmX = isWalk ? -stride * 0.62 : isNap ? -0.35 : Math.sin(t * 1.8) * 0.06;
  let tRightArmX = isWalk ? stride * 0.62 : isNap ? -0.35 : -Math.sin(t * 1.8) * 0.06;
  let tLeftArmZ = isWalk ? -0.30 : isNap ? -0.18 : -0.26 - breath * 0.04;
  let tRightArmZ = isWalk ? 0.30 : isNap ? 0.18 : 0.26 + breath * 0.04;

  if (isSip) {
    tRightArmX = -1.18 + Math.sin(t * 3.6) * 0.18;
    tRightArmZ = -0.18;
    tLeftArmX = -0.22;
  } else if (isWater) {
    tRightArmX = -1.28 + Math.sin(t * 4.4) * 0.14;
    tRightArmZ = -0.14;
    tLeftArmX = -0.25;
  } else if (isStretch) {
    // Both arms reach joyfully overhead!
    tLeftArmX = -2.30 - stretchWave * 0.28;
    tRightArmX = -2.30 - stretchWave * 0.28;
    tLeftArmZ = -0.42 - stretchWave * 0.18;
    tRightArmZ = 0.42 + stretchWave * 0.18;
  } else if (isRead) {
    // Both arms cradle the open 3D hardcover book symmetrically in front!
    tLeftArmX = -1.04 + Math.sin(t * 2.0) * 0.04;
    tRightArmX = -1.04 + Math.sin(t * 2.0) * 0.04;
    tLeftArmZ = 0.26;
    tRightArmZ = -0.26;
  } else if (isWave) {
    // Friendly high Animal Crossing wave!
    tRightArmX = -2.28;
    tRightArmZ = 0.46 + Math.sin(t * 9.5) * 0.42;
    tLeftArmX = -0.15;
    tLeftArmZ = -0.32;
  } else if (isStar) {
    // Hands gently clasped near chest gazing skyward
    tLeftArmX = -0.58;
    tRightArmX = -0.58;
    tLeftArmZ = 0.20;
    tRightArmZ = -0.20;
  } else if (isDance) {
    // Cheerful alternating arm groove!
    tLeftArmX = -1.15 + danceBeat * 0.72;
    tRightArmX = -1.15 - danceBeat * 0.72;
    tLeftArmZ = -0.52;
    tRightArmZ = 0.52;
  } else if (rig.equipped.held_prop_socket) {
    tRightArmX = -0.68 + Math.sin(t * 2.2) * 0.05;
    tRightArmZ = 0.10;
  }

  rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, tLeftArmX, 11, dt);
  rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, tRightArmX, 11, dt);
  rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, tLeftArmZ, 10, dt);
  rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, tRightArmZ, 10, dt);

  rig.heldPropSocket.rotation.x = isWater
    ? 0.68 + Math.sin(t * 4.4) * 0.15
    : -rig.rightArm.rotation.x * 0.85;

  // Contextual held props vs equipped shop/custom held props
  const heldShopId = rig.equipped.held_prop_socket;
  const hideShopHeld = isWater || isSip || isRead || isStretch || isWave;
  rig.waterCan.visible = isWater;
  rig.openBook.visible = isRead;
  if (isRead) {
    rig.openBook.position.y = 0.43 + Math.sin(t * 2.0) * 0.014;
  }
  for (const [accId, mesh] of Object.entries(rig.accessories)) {
    if (mesh.parent !== rig.heldPropSocket) continue;
    if (accId === 'acc_matcha_cup') {
      mesh.visible = !isWater && !isRead && (isSip || (!hideShopHeld && heldShopId === 'acc_matcha_cup'));
    } else {
      mesh.visible = !hideShopHeld && heldShopId === accId;
    }
  }

  for (let i = 0; i < rig.droplets.length; i++) {
    const d = rig.droplets[i];
    d.visible = isWater;
    if (isWater) {
      const p = (t * 2.4 + i / rig.droplets.length) % 1.0;
      d.position.set((i % 2 - 0.5) * 0.05, 0.06 - p * 0.58, 0.30 + p * 0.34);
      const s = Math.sin(p * Math.PI);
      d.scale.setScalar(Math.max(0.01, s));
    }
  }

  // ---- 4. INDEPENDENT 3D HEAD ----
  const tHeadX = isNap
    ? 0.24 + Math.sin(t * 1.6) * 0.05
    : isRead
      ? 0.24 + Math.sin(t * 1.9) * 0.03
      : isStar
        ? -0.34 + Math.sin(t * 1.3) * 0.06
        : isStretch
          ? -0.22 * stretchWave
          : isSip
            ? 0.08 + Math.sin(t * 3.6 - 0.5) * 0.09
            : isWater
              ? 0.12
              : isWalk
                ? Math.sin(rig.stridePhase - 0.6) * 0.06
                : Math.sin(t * 1.3) * 0.05;

  const tHeadY = isNap
    ? 0.12
    : isRead
      ? Math.sin(t * 1.7) * 0.16
      : isStar
        ? Math.sin(t * 0.85) * 0.24
        : isDance
          ? danceBeat * 0.20
          : isWalk
            ? 0.0
            : Math.sin(t * 0.9) * 0.18;

  const tHeadZ = isNap
    ? 0.14
    : isWave
      ? -0.14 + Math.sin(t * 4.8) * 0.06
      : isDance
        ? -danceBeat * 0.16
        : Math.sin(t * 1.2) * 0.05;

  rig.head.rotation.x = damp(rig.head.rotation.x, tHeadX, 8, dt);
  rig.head.rotation.y = damp(rig.head.rotation.y, tHeadY, 6, dt);
  rig.head.rotation.z = damp(rig.head.rotation.z, tHeadZ, 8, dt);

  // ---- 5. SECONDARY SPRING MOTION: EARS, TAIL, WINGS & CROWN LEAF ----
  const earBounce = isDance
    ? danceHop * 0.24
    : isWalk
      ? stepBounce * 0.16
      : Math.sin(t * 2.8) * 0.05;
  rig.leftEar.rotation.z = damp(rig.leftEar.rotation.z, -earBounce, 10, dt);
  rig.rightEar.rotation.z = damp(rig.rightEar.rotation.z, earBounce, 10, dt);
  rig.tail.rotation.y = Math.sin(t * (isDance ? 13.0 : isWalk ? 9.0 : 3.2)) * (isDance ? 0.48 : isWalk ? 0.36 : 0.18);

  if (rig.defaultCrownProp) {
    rig.defaultCrownProp.rotation.z = Math.sin(t * 3.4) * 0.12 - rig.head.rotation.z * 0.6;
  }
  if (rig.fireflyWings) {
    const fl = Math.sin(t * (isDance ? 24.0 : 16.0)) * 0.22;
    rig.fireflyWings.children[0].rotation.y = 0.45 + fl;
    rig.fireflyWings.children[1].rotation.y = -0.45 - fl;
  }

  // ---- 6. PERIODIC 3D EYELID BLINKING & NAPPING CLOSED EYES ----
  rig.blinkTimer -= dt;
  if (rig.blinkTimer <= 0) {
    rig.blinkTimer = 2.8 + Math.random() * 3.0;
    rig.blinkProgress = 1.0;
  }
  if (rig.blinkProgress > 0) {
    rig.blinkProgress = Math.max(0, rig.blinkProgress - dt * 6.5);
  }
  const blinkWave = Math.sin(rig.blinkProgress * Math.PI);
  for (const lid of rig.eyelids) {
    const closeEyes = isNap || (isStretch && stretchWave > 0.72);
    const targetLid = closeEyes ? 0.08 : lid.restAngle + blinkWave * (0.08 - lid.restAngle);
    lid.mesh.rotation.x = damp(lid.mesh.rotation.x, targetLid, 22, dt);
  }
}
