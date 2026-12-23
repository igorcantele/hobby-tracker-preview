import * as THREE from './three.module.min.js';
import {
  buildProceduralItemMesh,
  animateProceduralItem,
  EXAMPLE_BLUEPRINTS,
} from './item_builder.js';
import { parseHexColor } from './catalog.js';

export const ROOM_LAYOUT_KEY = 'hobby_tracker_room_layout_v1';

const PHYSICS_PROFILES = {
  plush: { restitution: 0.48, squash: 0.34, gravity: -13.5, friction: 0.84, label: 'Plush & Soft' },
  wood: { restitution: 0.25, squash: 0.14, gravity: -16.5, friction: 0.78, label: 'Wood & Sturdy' },
  bouncy: { restitution: 0.72, squash: 0.42, gravity: -14.2, friction: 0.90, label: 'Bouncy Toy' },
};

function damp(cur, target, speed, dt) {
  return cur + (target - cur) * (1 - Math.exp(-speed * dt));
}

/** Default starter room items for each habitat (restored on Reset Layout). */
export const DEFAULT_HABITAT_ITEMS = {
  sunlit_greenhouse: [
    { id: 'item_gh_tea_table', itemType: 'prop_tea_table', x: -1.18, y: 0, z: 0.22, rotationY: 0, scale: 1.0, tint: null, physicsFeel: 'wood', name: 'Oak Tea Table' },
    { id: 'item_gh_monstera', itemType: 'prop_monstera', x: 1.28, y: 0, z: -0.18, rotationY: 0, scale: 1.0, tint: null, physicsFeel: 'wood', name: 'Terracotta Monstera' },
    { id: 'item_gh_cushion', itemType: 'prop_cushion', x: 0.06, y: 0, z: 1.08, rotationY: 0, scale: 1.0, tint: null, physicsFeel: 'plush', name: 'Striped Floor Cushion' },
  ],
  moonlit_pond: [
    { id: 'item_pond_tea_tray', itemType: 'prop_pond_tea_tray', x: -1.02, y: 0, z: 0.44, rotationY: 0, scale: 1.0, tint: null, physicsFeel: 'wood', name: 'Dock Tea Tray' },
    { id: 'item_pond_cushion', itemType: 'prop_pond_cushion', x: 0.86, y: 0, z: 0.88, rotationY: 0, scale: 1.0, tint: null, physicsFeel: 'plush', name: 'Twilight Pond Cushion' },
  ],
};

/** Metadata & bounding cylinder specs for built-in placeable 3D room items. */
export const BUILTIN_ROOM_CATALOG = [
  { id: 'prop_cushion', name: 'Striped Floor Cushion', emoji: '🛋️', defaultFeel: 'plush', radius: 0.56, height: 0.34, surfaceHeight: 0.30, action: 'napping', sentencePool: 'napping', kind: 'cushion' },
  { id: 'prop_tea_table', name: 'Oak Tea Table', emoji: '🫖', defaultFeel: 'wood', radius: 0.56, height: 0.90, surfaceHeight: 0.60, action: 'sippingTea', sentencePool: 'sippingTea', kind: 'tea' },
  { id: 'prop_monstera', name: 'Terracotta Monstera', emoji: '🪴', defaultFeel: 'wood', radius: 0.44, height: 1.15, surfaceHeight: 0.96, action: 'wateringPlant', sentencePool: 'wateringPlant', kind: 'plant' },
  { id: 'prop_pond_tea_tray', name: 'Dock Tea Tray', emoji: '🍵', defaultFeel: 'wood', radius: 0.48, height: 0.50, surfaceHeight: 0.30, action: 'sippingTea', sentencePool: 'sippingTea', kind: 'tea' },
  { id: 'prop_pond_cushion', name: 'Twilight Pond Cushion', emoji: '🌙', defaultFeel: 'plush', radius: 0.54, height: 0.34, surfaceHeight: 0.30, action: 'napping', sentencePool: 'napping', kind: 'cushion' },
  { id: 'prop_mushroom_lamp', name: 'Glowing Mushroom Lamp', emoji: '🍄', defaultFeel: 'bouncy', radius: 0.36, height: 0.72, surfaceHeight: 0.66, action: 'stargazing', sentencePool: 'daydreaming', kind: 'decor' },
];

export function getPlaceableItemCatalog(worldCatalog) {
  const list = BUILTIN_ROOM_CATALOG.map((x) => ({ ...x }));
  const existingIds = new Set(list.map((x) => x.id));
  for (const it of worldCatalog?.items || []) {
    if (!it?.id || existingIds.has(it.id) || !it.model3d) continue;
    list.push({
      id: it.id,
      name: it.name || it.id,
      emoji: it.category === 'accessory' ? '🎀' : '✨',
      defaultFeel: 'bouncy',
      radius: 0.42,
      height: 0.65,
      surfaceHeight: 0.52,
      action: it.action || 'stargazing',
      sentencePool: it.sentencePool || 'daydreaming',
      kind: 'custom',
    });
  }
  return list;
}

/**
 * Manages all interactive, personalizable, physics-simulated 3D items across habitats.
 */
export class RoomPhysicsManager {
  constructor({ builders, getCatalog, onSplash }) {
    this.builders = builders; // { createTeaTableProp, createMonsteraProp, createCushionProp, createPondTeaTrayProp }
    this.getCatalog = getCatalog;
    this.onSplash = onSplash;

    this.itemsByHabitat = {
      sunlit_greenhouse: [],
      moonlit_pond: [],
    };
    this.groupsByHabitat = {
      sunlit_greenhouse: new THREE.Group(),
      moonlit_pond: new THREE.Group(),
    };

    // Selection glow ring + ground drop-target ring
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.68, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd573, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;

    this.dropTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.48, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.dropTargetRing.rotation.x = -Math.PI / 2;
    this.dropTargetRing.visible = false;

    // Expanding 3D water splash rings when dropping an item off the Moonlit Pond dock!
    this.splashGroup = new THREE.Group();
    this.splashes = [];

    this.selectedId = null;
    this.movingId = null;
    this.rearrangeAll = false;
    this.dragging = false;
    // Standard 3D game DragControls plane (always faces camera view direction, no axis split!)
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.dragCamDir = new THREE.Vector3(0, 0, -1);
    this.dragOffset = new THREE.Vector3();
    this.dragTarget = new THREE.Vector3();
    this.dragVelSmooth = new THREE.Vector3();
    this.lastDragPos = new THREE.Vector3();

    this._loadPersistedOrDefaults();
  }

  _loadPersistedOrDefaults() {
    let saved = null;
    try {
      const raw = window.localStorage?.getItem(ROOM_LAYOUT_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {}

    for (const habId of ['sunlit_greenhouse', 'moonlit_pond']) {
      const entries = Array.isArray(saved?.[habId]) ? saved[habId] : DEFAULT_HABITAT_ITEMS[habId];
      this.groupsByHabitat[habId].clear();
      this.itemsByHabitat[habId] = [];
      for (const entry of entries) {
        this._instantiateItem(habId, entry, false);
      }
    }
  }

  saveLayout() {
    try {
      const payload = {};
      for (const habId of ['sunlit_greenhouse', 'moonlit_pond']) {
        payload[habId] = this.itemsByHabitat[habId].map((it) => ({
          id: it.id,
          itemType: it.itemType,
          name: it.name,
          x: +it.pos.x.toFixed(3),
          y: +Math.max(habId === 'moonlit_pond' ? -0.34 : 0, it.pos.y).toFixed(3),
          z: +it.pos.z.toFixed(3),
          rotationY: +it.rotationY.toFixed(3),
          scale: +it.scale.toFixed(3),
          tint: it.tint || null,
          physicsFeel: it.physicsFeel || 'plush',
        }));
      }
      window.localStorage?.setItem(ROOM_LAYOUT_KEY, JSON.stringify(payload));
    } catch {}
  }

  resetHabitat(habId) {
    this.selectedId = null;
    this.movingId = null;
    this.rearrangeAll = false;
    this.dragging = false;
    this.groupsByHabitat[habId].clear();
    this.itemsByHabitat[habId] = [];
    for (const entry of DEFAULT_HABITAT_ITEMS[habId]) {
      this._instantiateItem(habId, { ...entry }, true);
    }
    this.saveLayout();
  }

  _buildVisualForType(itemType) {
    const catalog = this.getCatalog?.();
    const meta = getPlaceableItemCatalog(catalog).find((m) => m.id === itemType)
      || BUILTIN_ROOM_CATALOG[0];

    if (itemType === 'prop_tea_table') {
      const built = this.builders.createTeaTableProp();
      return {
        visual: built.group,
        meta,
        animate: (dt, t, isActive, act) => {
          built.tableCup.visible = !isActive || act !== 'sippingTea';
          for (const s of built.steamPuffs) {
            const p = (t * 0.42 + s.offset) % 1.0;
            s.mesh.position.set(s.base.x + Math.sin(t * 2.2 + s.offset * 6) * 0.05, s.base.y + p * 0.52, s.base.z);
            s.mesh.scale.setScalar(0.5 + p * 1.15);
            s.mesh.material.opacity = Math.sin(p * Math.PI) * 0.42;
          }
        },
      };
    }
    if (itemType === 'prop_monstera') {
      const built = this.builders.createMonsteraProp();
      return {
        visual: built.group,
        meta,
        animate: (dt, t, isActive, act) => {
          const isWatering = isActive && act === 'wateringPlant';
          for (const lf of built.monsteraLeaves) {
            const wig = isWatering
              ? Math.sin(t * 9.5 + lf.phase) * 0.14
              : Math.sin(t * 1.8 + lf.phase) * 0.035;
            lf.pivot.rotation.x = lf.baseTilt + wig;
          }
        },
      };
    }
    if (itemType === 'prop_cushion') {
      const built = this.builders.createCushionProp('greenhouse');
      return {
        visual: built.group,
        meta,
        animate: (dt, t, isActive, act) => {
          const isNap = isActive && act === 'napping';
          built.body.scale.y = damp(built.body.scale.y, isNap ? 0.72 : 1.0, 9, dt);
          const xz = damp(built.body.scale.x, isNap ? 1.10 : 1.0, 9, dt);
          built.body.scale.x = xz;
          built.body.scale.z = xz;
        },
      };
    }
    if (itemType === 'prop_pond_tea_tray') {
      const built = this.builders.createPondTeaTrayProp();
      return {
        visual: built.group,
        meta,
        animate: (dt, t, isActive, act) => {
          built.trayCup.visible = !isActive || act !== 'sippingTea';
          for (const s of built.steamPuffs) {
            const p = (t * 0.40 + s.offset) % 1.0;
            s.mesh.position.set(s.base.x + Math.sin(t * 2 + s.offset * 5) * 0.04, s.base.y + p * 0.44, s.base.z);
            s.mesh.scale.setScalar(0.45 + p * 1.0);
            s.mesh.material.opacity = Math.sin(p * Math.PI) * 0.38;
          }
        },
      };
    }
    if (itemType === 'prop_pond_cushion') {
      const built = this.builders.createCushionProp('pond');
      return {
        visual: built.group,
        meta,
        animate: (dt, t, isActive, act) => {
          const isNap = isActive && act === 'napping';
          built.body.scale.y = damp(built.body.scale.y, isNap ? 0.72 : 1.0, 9, dt);
          const xz = damp(built.body.scale.x, isNap ? 1.10 : 1.0, 9, dt);
          built.body.scale.x = xz;
          built.body.scale.z = xz;
        },
      };
    }
    if (itemType === 'prop_mushroom_lamp') {
      const mesh = buildProceduralItemMesh(EXAMPLE_BLUEPRINTS.ceramic_lamp.model3d);
      return {
        visual: mesh,
        meta,
        animate: (dt, t) => animateProceduralItem(mesh, t),
      };
    }

    // Custom LLM-generated item from world_catalog.json!
    const catItem = (catalog?.items || []).find((i) => i.id === itemType && i.model3d);
    const mesh = catItem
      ? buildProceduralItemMesh(catItem.model3d)
      : buildProceduralItemMesh(EXAMPLE_BLUEPRINTS.ceramic_lamp.model3d);
    // Align bottom to y = 0
    const box = new THREE.Box3().setFromObject(mesh);
    if (!box.isEmpty()) mesh.position.y -= box.min.y;
    return {
      visual: mesh,
      meta,
      animate: (dt, t) => animateProceduralItem(mesh, t),
    };
  }

  _instantiateItem(habId, entry, dropIn = false) {
    const built = this._buildVisualForType(entry.itemType);
    const root = new THREE.Group();
    const tiltPivot = new THREE.Group();
    const squashPivot = new THREE.Group();
    squashPivot.add(built.visual);
    tiltPivot.add(squashPivot);
    root.add(tiltPivot);

    // Record original material colors for reversible personalization tinting!
    const tintTargets = [];
    built.visual.traverse((child) => {
      if (child.isMesh && child.material && child.material.color) {
        child.material = child.material.clone();
        tintTargets.push({ mat: child.material, base: child.material.color.clone() });
      }
      child.userData = { ...child.userData, roomItemId: entry.id, hitKind: 'room_item' };
    });
    root.userData = { roomItemId: entry.id, hitKind: 'room_item' };

    const item = {
      id: entry.id,
      habitatId: habId,
      itemType: entry.itemType,
      name: entry.name || built.meta.name,
      meta: built.meta,
      root,
      tiltPivot,
      squashPivot,
      visual: built.visual,
      tintTargets,
      animateVisual: built.animate,
      // Personalization
      tint: entry.tint || null,
      scale: typeof entry.scale === 'number' ? entry.scale : 1.0,
      rotationY: typeof entry.rotationY === 'number' ? entry.rotationY : 0.0,
      physicsFeel: entry.physicsFeel || built.meta.defaultFeel || 'plush',
      // Rigid-body toy physics state
      pos: new THREE.Vector3(entry.x ?? 0, dropIn ? 2.25 : (entry.y ?? 0), entry.z ?? 0.3),
      vel: new THREE.Vector3(0, dropIn ? -1.2 : 0, 0),
      tiltX: dropIn ? (Math.random() - 0.5) * 0.35 : 0,
      tiltZ: dropIn ? (Math.random() - 0.5) * 0.35 : 0,
      angVelX: 0,
      angVelZ: 0,
      squashY: 1.0,
      squashVel: 0,
      sleeping: !dropIn,
      floatingInWater: false,
      waterPhase: Math.random() * 6.28,
    };

    root.position.copy(item.pos);
    this._applyPersonalization(item);
    this.groupsByHabitat[habId].add(root);
    this.itemsByHabitat[habId].push(item);
    return item;
  }

  _applyPersonalization(item) {
    item.root.rotation.y = item.rotationY;
    item.visual.scale.setScalar(item.scale);
    const tintCol = item.tint ? new THREE.Color(parseHexColor(item.tint, 0xffffff)) : null;
    for (const t of item.tintTargets) {
      if (tintCol) {
        // Blend 58% toward tint so shading/contrast stays rich and readable!
        t.mat.color.copy(t.base).lerp(tintCol, 0.58);
      } else {
        t.mat.color.copy(t.base);
      }
    }
  }

  getItem(habId, itemId) {
    return this.itemsByHabitat[habId]?.find((i) => i.id === itemId) || null;
  }

  getItems(habId) {
    return this.itemsByHabitat[habId] || [];
  }

  serializeItem(item) {
    if (!item) return null;
    return {
      id: item.id,
      itemType: item.itemType,
      name: item.name,
      tint: item.tint,
      scale: +item.scale.toFixed(2),
      rotationY: +item.rotationY.toFixed(2),
      physicsFeel: item.physicsFeel,
      canInvite: item.meta.action !== 'none',
      action: item.meta.action,
      isMoving: this.movingId === item.id,
      y: +item.pos.y.toFixed(2),
    };
  }

  /** Finds first matching item of kind ('tea'|'cushion'|'plant') or exact id for companion AI! */
  findCompanionTarget(habId, query) {
    const list = this.itemsByHabitat[habId] || [];
    if (!list.length) return null;
    const onSolid = list.filter((it) => !it.floatingInWater && it.pos.y < 0.85);
    const pool = onSolid.length ? onSolid : list;

    if (query === 'any_tea') return pool.find((i) => i.meta.kind === 'tea') || null;
    if (query === 'any_cushion') return pool.find((i) => i.meta.kind === 'cushion') || null;
    if (query === 'any_plant') return pool.find((i) => i.meta.kind === 'plant') || null;
    return pool.find((i) => i.id === query || i.itemType === query) || null;
  }

  /** Computes dynamic companion stand position & gaze from the prop's CURRENT live 3D coords! */
  computeCompanionPoseForItem(item) {
    const r = (item.meta.radius || 0.5) * item.scale;
    if (item.meta.action === 'napping') {
      return {
        standPos: new THREE.Vector3(item.pos.x, Math.max(0, item.pos.y) + 0.16 * item.scale, item.pos.z),
        faceTarget: new THREE.Vector3(item.pos.x + 0.12, 0, item.pos.z + 2.4),
      };
    }
    // Stand neatly toward the room center side of the prop so the companion stays on the rug/dock!
    const dirToCenter = new THREE.Vector2(-item.pos.x, 0.25 - item.pos.z);
    if (dirToCenter.lengthSq() < 0.04) dirToCenter.set(1, 0.2);
    dirToCenter.normalize();
    const standDist = r + 0.42;
    return {
      standPos: new THREE.Vector3(
        THREE.MathUtils.clamp(item.pos.x + dirToCenter.x * standDist, -1.6, 1.6),
        0,
        THREE.MathUtils.clamp(item.pos.z + dirToCenter.y * standDist, -1.1, 1.35),
      ),
      faceTarget: new THREE.Vector3(item.pos.x, 0, item.pos.z),
    };
  }

  // ---- USER ITEM ACTIONS (Move / Personalize / Change / Delete / Spawn / DropHigh) ----

  selectItem(habId, itemId) {
    this.selectedId = itemId;
    const item = this.getItem(habId, itemId);
    if (item) {
      // Cute tactile select pop!
      item.squashVel = -3.4;
      item.sleeping = false;
    }
    return this.serializeItem(item);
  }

  clearSelection() {
    this.selectedId = null;
    this.movingId = null;
    this.rearrangeAll = false;
    this.dragging = false;
  }

  isMoveActive() {
    return this.rearrangeAll || Boolean(this.movingId);
  }

  startRearrangeMode(habId) {
    this.rearrangeAll = true;
    this.selectedId = null;
    this.movingId = null;
    this.dragging = false;
    // Playful synchronized pop on every room item so the whole room feels live & grabbable!
    for (const item of this.getItems(habId)) {
      item.sleeping = false;
      item.squashVel = -2.6;
    }
    return true;
  }

  startMove(habId, itemId) {
    const item = this.getItem(habId, itemId);
    if (!item) return null;
    this.rearrangeAll = false;
    this.selectedId = itemId;
    this.movingId = itemId;
    item.sleeping = false;
    item.floatingInWater = false;
    // Gentle anticipatory micro-pop so the item clearly shows it's ready to grab
    item.squashVel = -3.0;
    return this.serializeItem(item);
  }

  stopMove() {
    this.rearrangeAll = false;
    this.movingId = null;
    this.dragging = false;
  }

  /** Dramatic 1-tap drop from near the ceiling! */
  dropFromHigh(habId, itemId) {
    const item = this.getItem(habId, itemId);
    if (!item) return null;
    item.sleeping = false;
    item.floatingInWater = false;
    item.pos.y = 2.95;
    item.vel.set((Math.random() - 0.5) * 1.4, -0.6, (Math.random() - 0.5) * 0.6);
    item.angVelX = (Math.random() - 0.5) * 4.5;
    item.angVelZ = (Math.random() - 0.5) * 4.5;
    item.root.position.copy(item.pos);
    return this.serializeItem(item);
  }

  personalizeItem(habId, itemId, opts = {}) {
    const item = this.getItem(habId, itemId);
    if (!item) return null;
    if ('tint' in opts) item.tint = opts.tint || null;
    if (typeof opts.scale === 'number') item.scale = THREE.MathUtils.clamp(opts.scale, 0.55, 1.55);
    if (typeof opts.rotationY === 'number') item.rotationY = opts.rotationY;
    if (typeof opts.physicsFeel === 'string' && PHYSICS_PROFILES[opts.physicsFeel]) {
      item.physicsFeel = opts.physicsFeel;
    }
    if (typeof opts.name === 'string' && opts.name.trim()) item.name = opts.name.trim();
    this._applyPersonalization(item);
    item.squashVel = -3.2; // Tactile feedback pulse
    this.saveLayout();
    return this.serializeItem(item);
  }

  changeItemType(habId, itemId, newItemType) {
    const list = this.itemsByHabitat[habId];
    const idx = list.findIndex((i) => i.id === itemId);
    if (idx === -1) return null;
    const old = list[idx];
    this.groupsByHabitat[habId].remove(old.root);
    list.splice(idx, 1);

    const meta = getPlaceableItemCatalog(this.getCatalog?.()).find((m) => m.id === newItemType);
    const created = this._instantiateItem(habId, {
      id: old.id,
      itemType: newItemType,
      name: meta?.name || newItemType,
      x: old.pos.x,
      y: old.pos.y + 0.65,
      z: old.pos.z,
      rotationY: old.rotationY,
      scale: old.scale,
      tint: old.tint,
      physicsFeel: meta?.defaultFeel || old.physicsFeel,
    }, true);
    created.pos.set(old.pos.x, Math.max(0.85, old.pos.y + 0.85), old.pos.z);
    created.vel.set(0, 1.2, 0);
    this.selectedId = created.id;
    this.saveLayout();
    return this.serializeItem(created);
  }

  deleteItem(habId, itemId) {
    const list = this.itemsByHabitat[habId];
    const idx = list.findIndex((i) => i.id === itemId);
    if (idx === -1) return false;
    const [removed] = list.splice(idx, 1);
    this.groupsByHabitat[habId].remove(removed.root);
    if (this.selectedId === itemId) this.selectedId = null;
    if (this.movingId === itemId) {
      this.movingId = null;
      this.dragging = false;
    }
    this.saveLayout();
    return true;
  }

  spawnItem(habId, itemType) {
    const meta = getPlaceableItemCatalog(this.getCatalog?.()).find((m) => m.id === itemType);
    const id = `item_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const x = (Math.random() - 0.5) * 1.1;
    const z = 0.15 + (Math.random() - 0.5) * 0.7;
    const created = this._instantiateItem(habId, {
      id,
      itemType,
      name: meta?.name || itemType,
      x,
      y: 2.5,
      z,
      rotationY: 0,
      scale: 1.0,
      tint: null,
      physicsFeel: meta?.defaultFeel || 'plush',
    }, true);
    this.selectedId = created.id;
    this.saveLayout();
    return this.serializeItem(created);
  }

  // ---- STANDARD 3D GAME DRAGCONTROLS (SINGLE CAMERA-FACING VIEW PLANE, NO AXIS SPLIT!) ----

  beginDrag(habId, itemId, raycaster, camera) {
    const item = this.getItem(habId, itemId);
    if (!item) return false;
    this.selectedId = itemId;
    this.movingId = itemId;
    this.dragging = true;
    item.sleeping = false;
    item.floatingInWater = false;
    item.vel.set(0, 0, 0);

    // Industry-standard 3D game drag (Three.js DragControls / Unity ScreenToWorldPoint / Blender G):
    // Plane always perpendicular to the exact 3D camera view direction through the grab point!
    camera.getWorldDirection(this.dragCamDir);
    const hits = raycaster.intersectObject(item.root, true);
    const grabPoint = hits.length > 0
      ? hits[0].point.clone()
      : item.pos.clone().add(new THREE.Vector3(0, (item.meta.height || 0.4) * item.scale * 0.45, 0));
    this.dragPlane.setFromNormalAndCoplanarPoint(this.dragCamDir, grabPoint);

    // Keep exact grab offset so object stays glued 1:1 under cursor/finger with zero snap jump!
    this.dragOffset.set(0, 0, 0);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(this.dragPlane, hit)) {
      this.dragOffset.copy(item.pos).sub(hit);
    }

    this.dragTarget.copy(item.pos);
    this.lastDragPos.copy(item.pos);
    this.dragVelSmooth.set(0, 0, 0);
    return true;
  }

  /** Optional desktop mouse-wheel push/pull along camera view ray while holding an item (standard 3D physics grab). */
  nudgeDragDepth(habId, deltaUnits) {
    if (!this.dragging || !this.movingId) return;
    const shift = THREE.MathUtils.clamp(deltaUnits, -0.65, 0.65);
    // Plane equation: normal . p + constant = 0 -> moving plane along +normal decreases constant by shift
    this.dragPlane.constant -= shift;
    this.dragTarget.addScaledVector(this.dragCamDir, shift);
    this._clampTargetToRoom(habId, this.dragTarget);
  }

  _clampTargetToRoom(habId, v) {
    const limX = habId === 'moonlit_pond' ? 2.55 : 2.10;
    const minZ = habId === 'moonlit_pond' ? -2.15 : -1.52;
    const maxZ = habId === 'moonlit_pond' ? 1.88 : 1.62;
    const floorY = habId === 'moonlit_pond' ? -0.28 : 0.02;
    v.x = THREE.MathUtils.clamp(v.x, -limX, limX);
    v.y = THREE.MathUtils.clamp(v.y, floorY, 3.25);
    v.z = THREE.MathUtils.clamp(v.z, minZ, maxZ);
  }

  updateDrag(habId, raycaster, camera, dt = 0.016) {
    if (!this.dragging || !this.movingId) return;
    const item = this.getItem(habId, this.movingId);
    if (!item) return;

    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(this.dragPlane, hit)) {
      this.dragTarget.copy(hit).add(this.dragOffset);
      this._clampTargetToRoom(habId, this.dragTarget);
    }

    const safeDt = Math.max(0.008, dt);
    const instantVel = this.dragTarget.clone().sub(this.lastDragPos).divideScalar(safeDt);
    instantVel.clampLength(0, 10.5);
    this.dragVelSmooth.lerp(instantVel, 0.35);
    this.lastDragPos.copy(this.dragTarget);
  }

  endDrag(habId) {
    if (!this.dragging) return;
    this.dragging = false;
    const item = this.getItem(habId, this.movingId);
    if (!item) return;
    // Smooth natural physics release with real throw momentum & gentle spin!
    item.vel.copy(this.dragVelSmooth).multiplyScalar(0.38);
    item.angVelZ = THREE.MathUtils.clamp(-item.vel.x * 0.55, -4.0, 4.0);
    item.angVelX = THREE.MathUtils.clamp(item.vel.z * 0.55, -4.0, 4.0);
    item.sleeping = false;
  }

  _spawnWaterSplash(x, z) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.30, 24),
      new THREE.MeshBasicMaterial({ color: 0xc9e8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, -0.32, z);
    this.splashGroup.add(ring);
    this.splashes.push({ mesh: ring, age: 0, maxAge: 0.95 });
    this.onSplash?.();
  }

  _surfaceAt(habId, x, z) {
    if (habId === 'moonlit_pond') {
      const onDock = Math.abs(x) <= 1.84 && z >= -1.38 && z <= 1.98;
      return onDock ? { y: 0.0, isWater: false } : { y: -0.34, isWater: true };
    }
    return { y: 0.0, isWater: false };
  }

  /** Steps rigid-body gravity, bounces, prop-on-prop stacking, water float & squash-stretch! */
  step(dt, t, habId, activePropId, primaryAction) {
    const list = this.itemsByHabitat[habId] || [];
    let settledAny = false;

    for (const item of list) {
      const prof = PHYSICS_PROFILES[item.physicsFeel] || PHYSICS_PROFILES.plush;

      if (this.dragging && this.movingId === item.id) {
        // Spring-follow pointer smoothly while tilting gently in direction of motion!
        const prevX = item.pos.x;
        const prevZ = item.pos.z;
        item.pos.lerp(this.dragTarget, 1 - Math.exp(-20 * dt));
        const safeDt = Math.max(0.008, dt);
        const dx = (item.pos.x - prevX) / safeDt;
        const dz = (item.pos.z - prevZ) / safeDt;
        item.tiltZ = damp(item.tiltZ, THREE.MathUtils.clamp(-dx * 0.06, -0.35, 0.35), 14, dt);
        item.tiltX = damp(item.tiltX, THREE.MathUtils.clamp(dz * 0.06, -0.35, 0.35), 14, dt);
      } else if (!item.sleeping) {
        const prevY = item.pos.y;

        if (item.floatingInWater) {
          // Gentle moonlit pond bobbing & water drag!
          item.vel.x *= Math.pow(0.15, dt);
          item.vel.z *= Math.pow(0.15, dt);
          item.pos.x += item.vel.x * dt;
          item.pos.z += item.vel.z * dt;
          item.pos.y = -0.34 + Math.sin(t * 2.3 + item.waterPhase) * 0.045;
          item.tiltX = Math.sin(t * 1.9 + item.waterPhase) * 0.08;
          item.tiltZ = Math.cos(t * 1.6 + item.waterPhase) * 0.09;
        } else {
          // Real gravity integration!
          item.vel.y += prof.gravity * dt;
          item.pos.addScaledVector(item.vel, dt);

          // Angular wobble + damping
          item.tiltX += item.angVelX * dt;
          item.tiltZ += item.angVelZ * dt;
          item.angVelX *= Math.pow(0.08, dt);
          item.angVelZ *= Math.pow(0.08, dt);
          item.tiltX = damp(item.tiltX, 0, 5.5, dt);
          item.tiltZ = damp(item.tiltZ, 0, 5.5, dt);

          // Conservatory walls / Pond outer boundaries
          const limX = habId === 'moonlit_pond' ? 2.65 : 2.12;
          const minZ = habId === 'moonlit_pond' ? -2.25 : -1.52;
          const maxZ = habId === 'moonlit_pond' ? 1.85 : 1.62;
          if (item.pos.x < -limX) { item.pos.x = -limX; item.vel.x = Math.abs(item.vel.x) * 0.45; }
          if (item.pos.x > limX) { item.pos.x = limX; item.vel.x = -Math.abs(item.vel.x) * 0.45; }
          if (item.pos.z < minZ) { item.pos.z = minZ; item.vel.z = Math.abs(item.vel.z) * 0.45; }
          if (item.pos.z > maxZ) { item.pos.z = maxZ; item.vel.z = -Math.abs(item.vel.z) * 0.45; }

          // Check prop-on-prop stacking & side collisions!
          const myR = (item.meta.radius || 0.45) * item.scale;
          let supportY = null;
          let onWater = false;

          for (const other of list) {
            if (other === item) continue;
            const oR = (other.meta.radius || 0.45) * other.scale;
            const oTop = other.pos.y + (other.meta.surfaceHeight || 0.4) * other.scale;
            const dx = item.pos.x - other.pos.x;
            const dz = item.pos.z - other.pos.z;
            const dist = Math.hypot(dx, dz);

            // Landing ON TOP of another prop (e.g. pillow dropped onto the Oak Tea Table!)
            if (dist < oR * 0.88 && prevY >= oTop - 0.14 && item.pos.y <= oTop && item.vel.y <= 0) {
              if (supportY === null || oTop > supportY) supportY = oTop;
            } else if (dist < oR * 1.15 && dist >= oR * 0.72 && prevY >= oTop - 0.12 && item.pos.y <= oTop && item.vel.y < -0.5) {
              // Glancing rim hit — realistic tumble off the edge!
              const nx = dist > 0.001 ? dx / dist : 1;
              const nz = dist > 0.001 ? dz / dist : 0;
              item.vel.x += nx * 2.2;
              item.vel.z += nz * 2.2;
              item.angVelZ -= nx * 4.5;
              item.angVelX += nz * 4.5;
            } else if (dist < (myR + oR) * 0.86 && Math.abs(item.pos.y - other.pos.y) < 0.35) {
              // Gentle horizontal separation on floor so props never fuse inside each other
              const nx = dist > 0.001 ? dx / dist : 1;
              const nz = dist > 0.001 ? dz / dist : 0;
              const push = ((myR + oR) * 0.86 - dist) * 0.48;
              item.pos.x += nx * push;
              item.pos.z += nz * push;
              item.vel.x += nx * 0.6;
              item.vel.z += nz * 0.6;
            }
          }

          if (supportY === null) {
            const surf = this._surfaceAt(habId, item.pos.x, item.pos.z);
            supportY = surf.y;
            onWater = surf.isWater;
          }

          if (item.pos.y <= supportY) {
            const impactSpeed = Math.abs(item.vel.y);
            item.pos.y = supportY;

            if (onWater) {
              if (impactSpeed > 1.2) this._spawnWaterSplash(item.pos.x, item.pos.z);
              item.floatingInWater = true;
              item.vel.y = 0;
              item.squashVel = -Math.min(5.0, impactSpeed * 0.45);
              settledAny = true;
            } else if (impactSpeed > 1.15) {
              // Juicy physics bounce + impact squash!
              item.vel.y = impactSpeed * prof.restitution;
              item.vel.x *= prof.friction;
              item.vel.z *= prof.friction;
              item.squashVel = -Math.min(7.5, impactSpeed * prof.squash * 2.8);
              item.angVelX += (Math.random() - 0.5) * impactSpeed * 0.45;
              item.angVelZ += (Math.random() - 0.5) * impactSpeed * 0.45;
            } else {
              // Settle to rest cleanly!
              item.vel.y = 0;
              item.vel.x *= Math.pow(0.02, dt);
              item.vel.z *= Math.pow(0.02, dt);
              if (Math.hypot(item.vel.x, item.vel.z) < 0.04 && Math.abs(item.tiltX) < 0.02 && Math.abs(item.tiltZ) < 0.02) {
                item.vel.set(0, 0, 0);
                item.tiltX = 0;
                item.tiltZ = 0;
                item.sleeping = true;
                settledAny = true;
              }
            }
          }
        }
      }

      // Damped harmonic spring for juicy squash-and-stretch impact recovery!
      const springForce = (1.0 - item.squashY) * 145.0;
      item.squashVel += springForce * dt;
      item.squashVel *= Math.pow(0.002, dt);
      item.squashY = THREE.MathUtils.clamp(item.squashY + item.squashVel * dt, 0.62, 1.32);
      const invXZ = 1.0 / Math.sqrt(item.squashY);

      item.root.position.copy(item.pos);
      item.tiltPivot.rotation.x = item.tiltX;
      item.tiltPivot.rotation.z = item.tiltZ;
      item.squashPivot.scale.set(invXZ, item.squashY, invXZ);

      // Run item's built-in visual animation (steam, monstera wiggle, cushion squish, lamp pulse)
      item.animateVisual?.(dt, t, activePropId === item.id || activePropId === item.itemType, primaryAction);
    }

    if (settledAny) this.saveLayout();

    // Update selection ring & airborne drop-target shadow ring
    const sel = this.selectedId ? this.getItem(habId, this.selectedId) : null;
    if (sel) {
      const r = (sel.meta.radius || 0.5) * sel.scale;
      this.selectionRing.visible = true;
      this.selectionRing.position.set(sel.pos.x, sel.pos.y + 0.04, sel.pos.z);
      const pulse = 1.0 + Math.sin(t * 5.0) * 0.05;
      this.selectionRing.scale.setScalar((r / 0.56) * pulse);
      this.selectionRing.material.color.setHex(this.movingId === sel.id ? 0x8ef0b0 : 0xffd573);

      const surf = this._surfaceAt(habId, sel.pos.x, sel.pos.z);
      const heightAbove = sel.pos.y - surf.y;
      if ((this.movingId === sel.id || this.rearrangeAll) && heightAbove > 0.12) {
        this.dropTargetRing.visible = true;
        this.dropTargetRing.position.set(sel.pos.x, surf.y + 0.035, sel.pos.z);
        const targetScale = Math.max(0.45, 1.15 - heightAbove * 0.18) * (r / 0.56);
        this.dropTargetRing.scale.setScalar(targetScale);
      } else {
        this.dropTargetRing.visible = false;
      }
    } else {
      this.selectionRing.visible = false;
      this.dropTargetRing.visible = false;
    }

    // Animate water splash rings
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const sp = this.splashes[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        this.splashGroup.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mesh.material.dispose();
        this.splashes.splice(i, 1);
      } else {
        const u = sp.age / sp.maxAge;
        sp.mesh.scale.setScalar(1.0 + u * 3.8);
        sp.mesh.material.opacity = (1.0 - u) * 0.85;
      }
    }
  }
}
