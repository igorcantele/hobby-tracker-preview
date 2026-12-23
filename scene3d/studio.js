import * as THREE from './three.module.min.js';
import {
  loadWorldCatalog,
  saveCatalogOverride,
  clearCatalogOverride,
  hasSavedOverride,
  setActiveCatalogInMemory,
  toCssHex,
  getPoolMeta,
  getPoolsByLevel,
  pickDialogue,
} from './catalog.js';
import {
  buildVillagerRig,
  applyRigAccessories,
  updateVillagerRig,
  buildAccessoryPreview,
} from './villager_rig.js';
import {
  buildGreenhouseDiorama,
  buildPondDiorama,
  buildSmartPropPreview,
  applyThemeConfig,
} from './habitat_engine.js';
import {
  buildProceduralItemMesh,
  animateProceduralItem,
  buildLlmImageTo3dPrompt,
  extractJsonBlueprint,
  EXAMPLE_BLUEPRINTS,
} from './item_builder.js';

const GEMINI_KEY_STORAGE = 'hobby_tracker_studio_gemini_key_v1';

// ---- STUDIO STATE ----
const state = {
  catalog: null,
  tab: 'characters', // characters | environments | items | loops
  selectedCharId: 'comp_yuzu',
  selectedHabitatId: 'sunlit_greenhouse',
  selectedThemeId: 'theme_greenhouse_day',
  selectedItemId: 'prop_tea_table',
  selectedLoopId: 'cozy_tea_ritual',
  selectedPoolId: 'event_streak',
  loopsSubMode: 'loop', // loop | pool
  charSentenceLevel: 'event', // event | random
  charAction: 'idle',
  charEquipped: {},
  previewLoopRunning: false,
  loopSimStep: 0,
  loopSimTimer: 0,
  autoSpin: false,
  dirty: false,
  // Image -> LLM -> 3D Item Builder draft
  itemBuilderOpen: false,
  draftItem: {
    id: 'acc_custom_item',
    name: 'New Cozy Item',
    category: 'accessory',
    socket: 'head_socket',
    habitatId: 'sunlit_greenhouse',
    description: '',
    placement: { x: -0.75, y: 0, z: -0.9 },
    referenceImage: null,
    codeText: JSON.stringify(EXAMPLE_BLUEPRINTS.straw_sun_hat.model3d, null, 2),
    error: null,
    busy: false,
  },
};

// ---- THREE.JS INTERACTIVE STUDIO VIEWPORT ----
const stageEl = document.getElementById('stage3d');
const sidebarEl = document.getElementById('sidebar');
const inspectorEl = document.getElementById('inspector');
const bottomBarEl = document.getElementById('stageBottomBar');
const stageTitleChipEl = document.getElementById('stageTitleChip');
const speechPopupEl = document.getElementById('speechPopup');
const speechBadgeEl = document.getElementById('speechBadge');
const speechNameEl = document.getElementById('speechName');
const speechTextEl = document.getElementById('speechText');
const refPipEl = document.getElementById('refPip');
const refPipImgEl = document.getElementById('refPipImg');
const statusBadgeEl = document.getElementById('catalogStatus');
const toastEl = document.getElementById('toast');

let speechFadeTimer = null;
let speechHideTimer = null;
function setStageTitle(title) {
  if (stageTitleChipEl) stageTitleChipEl.textContent = title;
}
function hideStagePopup() {
  clearTimeout(speechFadeTimer);
  clearTimeout(speechHideTimer);
  speechPopupEl.classList.remove('open');
  speechHideTimer = setTimeout(() => { speechPopupEl.style.display = 'none'; }, 200);
}
function popStageSpeech({ name, text, level = 'random', badge = '💭 Cozy', durationMs = 4600 }) {
  if (!text) return;
  clearTimeout(speechFadeTimer);
  clearTimeout(speechHideTimer);
  speechPopupEl.classList.remove('level-event', 'level-random', 'open');
  speechPopupEl.classList.add(level === 'event' ? 'level-event' : 'level-random');
  speechBadgeEl.textContent = badge || (level === 'event' ? '⚡ Event' : '💭 Random');
  speechNameEl.textContent = name || 'Buddy';
  speechTextEl.textContent = text;
  speechPopupEl.style.display = 'block';
  requestAnimationFrame(() => speechPopupEl.classList.add('open'));
  speechFadeTimer = setTimeout(hideStagePopup, durationMs);
}
speechPopupEl.onclick = hideStagePopup;

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.style.width = '100%';
renderer.domElement.style.height = '100%';
renderer.domElement.style.display = 'block';
stageEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdceee6);
scene.fog = new THREE.Fog(0xdceee6, 12, 28);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
const orbit = {
  yaw: 0.25,
  pitch: 0.24,
  dist: 3.4,
  targetY: 0.78,
  down: false,
  sx: 0,
  sy: 0,
  startYaw: 0,
  startPitch: 0,
};

const hemiLight = new THREE.HemisphereLight(0xfff8e6, 0x8ea378, 1.1);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff0cc, 1.5);
sunLight.position.set(4.5, 7.5, 5.5);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xdff2ff, 0.5);
fillLight.position.set(-4.5, 3.8, 3.8);
scene.add(fillLight);

// Studio turntable pedestal (visible in Characters & Items tabs)
const pedestalGroup = new THREE.Group();
const pedDisc = new THREE.Mesh(
  new THREE.CylinderGeometry(1.15, 1.25, 0.14, 36),
  new THREE.MeshLambertMaterial({ color: 0xf4ead8 }),
);
pedDisc.position.y = -0.07;
pedDisc.receiveShadow = true;
pedestalGroup.add(pedDisc);
const pedRim = new THREE.Mesh(
  new THREE.TorusGeometry(1.17, 0.032, 8, 36),
  new THREE.MeshLambertMaterial({ color: 0xc99c6e }),
);
pedRim.rotation.x = Math.PI / 2;
pedRim.position.y = -0.01;
pedestalGroup.add(pedRim);
scene.add(pedestalGroup);

// Dioramas (visible in Environments tab)
const dioramas = {
  sunlit_greenhouse: buildGreenhouseDiorama(),
  moonlit_pond: buildPondDiorama(),
};
dioramas.sunlit_greenhouse.root.visible = false;
dioramas.moonlit_pond.root.visible = false;
scene.add(dioramas.sunlit_greenhouse.root);
scene.add(dioramas.moonlit_pond.root);

const stageRoot = new THREE.Group();
scene.add(stageRoot);

let activeRig = null;
let activeItemPreview = null;
let activeLanternInt = 3.4;

function setCameraPreset(mode) {
  if (mode === 'environments') {
    orbit.yaw = 0.0;
    orbit.pitch = 0.28;
    orbit.dist = 8.4;
    orbit.targetY = 1.45;
  } else if (mode === 'items') {
    orbit.yaw = 0.42;
    orbit.pitch = 0.30;
    orbit.dist = 3.05;
    orbit.targetY = 0.40;
  } else {
    orbit.yaw = 0.22;
    orbit.pitch = 0.16;
    orbit.dist = 4.05;
    orbit.targetY = 0.88;
  }
}

// Orbit + zoom controls
renderer.domElement.addEventListener('pointerdown', (e) => {
  orbit.down = true;
  orbit.sx = e.clientX;
  orbit.sy = e.clientY;
  orbit.startYaw = orbit.yaw;
  orbit.startPitch = orbit.pitch;
  renderer.domElement.setPointerCapture?.(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!orbit.down) return;
  orbit.yaw = orbit.startYaw - (e.clientX - orbit.sx) * 0.0085;
  orbit.pitch = THREE.MathUtils.clamp(orbit.startPitch + (e.clientY - orbit.sy) * 0.006, -0.15, 1.15);
});
renderer.domElement.addEventListener('pointerup', () => { orbit.down = false; });
renderer.domElement.addEventListener('pointercancel', () => { orbit.down = false; });
renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.dist = THREE.MathUtils.clamp(orbit.dist + e.deltaY * 0.003, 1.4, 14.0);
}, { passive: false });

function resizeStage() {
  const w = Math.max(1, stageEl.clientWidth);
  const h = Math.max(1, stageEl.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resizeStage).observe(stageEl);

function markDirty() {
  state.dirty = true;
  setActiveCatalogInMemory(state.catalog);
  updateStatusBadge();
}

function updateStatusBadge() {
  if (state.dirty) {
    statusBadgeEl.textContent = 'Unsaved Studio Edits';
    statusBadgeEl.classList.add('dirty');
  } else if (hasSavedOverride()) {
    statusBadgeEl.textContent = 'Live Override Active';
    statusBadgeEl.classList.remove('dirty');
  } else {
    statusBadgeEl.textContent = `Catalog v${state.catalog?.catalogVersion || '2.0'}`;
    statusBadgeEl.classList.remove('dirty');
  }
}

function setSpeech(name, text, opts = {}) {
  setStageTitle(name);
  if (opts.popup) {
    popStageSpeech({
      name,
      text,
      level: opts.level || 'random',
      badge: opts.badge || (opts.level === 'event' ? '⚡ Event' : '💭 Random'),
      durationMs: opts.durationMs || 4600,
    });
  }
}

// ---- REBUILD 3D STAGE FOR ACTIVE TAB ----
function rebuildStage() {
  stageRoot.clear();
  activeRig = null;
  activeItemPreview = null;
  refPipEl.style.display = 'none';

  const isEnv = state.tab === 'environments';
  pedestalGroup.visible = !isEnv;
  dioramas.sunlit_greenhouse.root.visible = isEnv && state.selectedHabitatId === 'sunlit_greenhouse';
  dioramas.moonlit_pond.root.visible = isEnv && state.selectedHabitatId === 'moonlit_pond';

  if (isEnv) {
    // Sync any custom smart props into diorama preview too!
    for (const [habId, dio] of Object.entries(dioramas)) {
      dio.customPropsGroup.clear();
      (state.catalog.items || [])
        .filter((it) => it.category === 'smart_prop' && it.habitatId === habId && it.model3d)
        .forEach((it, idx) => {
          const mesh = buildProceduralItemMesh(it.model3d);
          mesh.position.set(it.placement?.x ?? (-0.8 + idx * 0.7), it.placement?.y ?? 0, it.placement?.z ?? -0.8);
          dio.customPropsGroup.add(mesh);
        });
    }
    const themeCfg = state.catalog.themes[state.selectedThemeId];
    activeLanternInt = applyThemeConfig(
      scene,
      renderer,
      { hemi: hemiLight, sun: sunLight, fill: fillLight },
      dioramas,
      state.selectedHabitatId,
      themeCfg,
    );
    // Drop the habitat's hero character onto the rug/dock for scale reference
    const heroId = state.selectedHabitatId === 'moonlit_pond' ? 'comp_luma' : 'comp_yuzu';
    activeRig = buildVillagerRig(heroId, state.catalog.characters[heroId]);
    activeRig.root.scale.setScalar(1.16);
    activeRig.root.position.copy(dioramas[state.selectedHabitatId].homePos);
    stageRoot.add(activeRig.root);
    setSpeech(
      themeCfg?.name || state.selectedHabitatId,
      'Drag anywhere to inspect the 3D environment 360° · Tweak lighting & weather live on the right!',
    );
    return;
  }

  // Neutral studio daylight lighting for Characters / Items / Loops
  scene.background.setHex(0xdceee6);
  scene.fog.color.setHex(0xdceee6);
  hemiLight.color.setHex(0xfff9eb);
  hemiLight.groundColor.setHex(0x98ab8a);
  hemiLight.intensity = 1.15;
  sunLight.color.setHex(0xfff2d6);
  sunLight.intensity = 1.45;
  fillLight.color.setHex(0xdff2ff);
  fillLight.intensity = 0.55;
  renderer.toneMappingExposure = 1.06;

  if (state.tab === 'items') {
    if (state.itemBuilderOpen) {
      renderDraftItemPreview();
      return;
    }
    const item = (state.catalog.items || []).find((i) => i.id === state.selectedItemId);
    if (!item) return;

    if (item.referenceImage) {
      refPipImgEl.src = item.referenceImage;
      refPipEl.style.display = 'block';
    }

    if (item.model3d) {
      const mesh = buildProceduralItemMesh(item.model3d);
      centerPreviewMesh(mesh);
      stageRoot.add(mesh);
      activeItemPreview = { group: mesh, animate: (t) => animateProceduralItem(mesh, t) };
    } else {
      const smart = buildSmartPropPreview(item.id);
      if (smart) {
        stageRoot.add(smart.group);
        activeItemPreview = smart;
      } else {
        const acc = buildAccessoryPreview(item.id);
        if (acc) {
          acc.scale.setScalar(2.2);
          centerPreviewMesh(acc);
          stageRoot.add(acc);
          activeItemPreview = { group: acc, animate: () => {} };
        }
      }
    }
    setSpeech(item.name, item.description || `${item.category} · Drag to inspect 360°`);
    return;
  }

  // Characters or Loops tab: show selected 3D articulated villager on turntable!
  const charDef = state.catalog.characters[state.selectedCharId] || Object.values(state.catalog.characters)[0];
  if (!charDef) return;
  state.selectedCharId = charDef.id;
  activeRig = buildVillagerRig(charDef.id, charDef);
  activeRig.root.scale.setScalar(charDef.scale || 1.16);
  activeRig.action = state.charAction;
  applyRigAccessories(activeRig, state.charEquipped);
  stageRoot.add(activeRig.root);

  const actLabel = state.catalog.actions[state.charAction]?.label || state.charAction;
  setStageTitle(`${charDef.name} · ${charDef.species} · ${actLabel}`);
}

function centerPreviewMesh(mesh) {
  const box = new THREE.Box3().setFromObject(mesh);
  if (!box.isEmpty()) {
    const minY = box.min.y;
    mesh.position.y -= minY;
  }
}

function renderDraftItemPreview() {
  stageRoot.clear();
  activeItemPreview = null;
  if (state.draftItem.referenceImage) {
    refPipImgEl.src = state.draftItem.referenceImage;
    refPipEl.style.display = 'block';
  } else {
    refPipEl.style.display = 'none';
  }
  try {
    const model3d = extractJsonBlueprint(state.draftItem.codeText);
    state.draftItem.error = null;
    const mesh = buildProceduralItemMesh(model3d);
    if (state.draftItem.category === 'accessory') {
      mesh.scale.multiplyScalar(1.85);
    }
    centerPreviewMesh(mesh);
    stageRoot.add(mesh);
    activeItemPreview = { group: mesh, animate: (t) => animateProceduralItem(mesh, t) };
    setSpeech(
      `3D Blueprint Preview · ${state.draftItem.name || 'New Item'}`,
      `Compiled ${model3d.parts.length} 3D primitives! Compare with your reference image and click "Add Item to Catalog".`,
    );
  } catch (err) {
    state.draftItem.error = err.message;
    setSpeech('Blueprint JSON Error', err.message);
  }
}

// ---- UI RENDERERS ----
function renderAll() {
  updateStatusBadge();
  renderSidebar();
  renderBottomBar();
  renderInspector();
  rebuildStage();
}

function renderSidebar() {
  sidebarEl.innerHTML = '';

  if (state.tab === 'characters') {
    const addBtn = el('button', 'btn primary', '+ Add New Character');
    addBtn.style.width = '100%';
    addBtn.style.justifyContent = 'center';
    addBtn.onclick = createNewCharacter;
    sidebarEl.appendChild(addBtn);

    for (const [habId, habLabel] of [['sunlit_greenhouse', 'Sunlit Greenhouse'], ['moonlit_pond', 'Moonlit Pond']]) {
      const chars = Object.values(state.catalog.characters).filter((c) => c.habitatId === habId);
      sidebarEl.appendChild(el('div', 'section-title', `${habLabel} (${chars.length})`));
      for (const c of chars) {
        const item = el('button', `list-item ${c.id === state.selectedCharId ? 'active' : ''}`);
        item.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span class="swatch-dot" style="background:${toCssHex(c.appearance?.fur)}"></span>
            <div style="min-width:0;">
              <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.name)}</div>
              <div class="list-sub">${esc(c.species)} · ${esc(c.loopPattern || '')}</div>
            </div>
          </div>`;
        item.onclick = () => {
          state.selectedCharId = c.id;
          state.previewLoopRunning = false;
          renderAll();
        };
        sidebarEl.appendChild(item);
      }
    }
  } else if (state.tab === 'environments') {
    sidebarEl.appendChild(el('div', 'section-title', '3D Habitats'));
    for (const [id, name] of [['sunlit_greenhouse', '🌿 Sunlit Greenhouse'], ['moonlit_pond', '🌙 Moonlit Pond']]) {
      const b = el('button', `list-item ${state.selectedHabitatId === id ? 'active' : ''}`, name);
      b.onclick = () => {
        state.selectedHabitatId = id;
        const firstTheme = Object.values(state.catalog.themes).find((t) => t.habitatId === id);
        if (firstTheme) state.selectedThemeId = firstTheme.id;
        renderAll();
      };
      sidebarEl.appendChild(b);
    }

    const themes = Object.values(state.catalog.themes).filter((t) => t.habitatId === state.selectedHabitatId);
    sidebarEl.appendChild(el('div', 'section-title', `Lighting & Weather Themes (${themes.length})`));
    for (const th of themes) {
      const b = el('button', `list-item ${state.selectedThemeId === th.id ? 'active' : ''}`);
      b.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="swatch-dot" style="background:${toCssHex(th.sky)}"></span>
          <span>${esc(th.name)}</span>
        </div>`;
      b.onclick = () => {
        state.selectedThemeId = th.id;
        renderAll();
      };
      sidebarEl.appendChild(b);
    }
  } else if (state.tab === 'items') {
    const addBtn = el('button', 'btn primary', '✨ + Add Item from Image (LLM→3D)');
    addBtn.style.width = '100%';
    addBtn.style.justifyContent = 'center';
    addBtn.onclick = () => {
      state.itemBuilderOpen = true;
      renderAll();
    };
    sidebarEl.appendChild(addBtn);

    const groups = [
      ['smart_prop', 'Smart Room Props'],
      ['accessory', 'Wearable / Held Accessories'],
      ['action_prop', 'Action Props'],
    ];
    for (const [cat, label] of groups) {
      const list = (state.catalog.items || []).filter((i) => i.category === cat);
      sidebarEl.appendChild(el('div', 'section-title', `${label} (${list.length})`));
      for (const it of list) {
        const active = !state.itemBuilderOpen && state.selectedItemId === it.id;
        const b = el('button', `list-item ${active ? 'active' : ''}`);
        b.innerHTML = `
          <div>
            <div>${esc(it.name)} ${it.model3d ? '✨' : ''}</div>
            <div class="list-sub">${esc(it.socket || it.habitatId || it.id)}</div>
          </div>`;
        b.onclick = () => {
          state.itemBuilderOpen = false;
          state.selectedItemId = it.id;
          renderAll();
        };
        sidebarEl.appendChild(b);
      }
    }
  } else if (state.tab === 'loops') {
    const newLoopBtn = el('button', 'btn primary', '+ New Routine Loop');
    newLoopBtn.style.width = '100%';
    newLoopBtn.style.justifyContent = 'center';
    newLoopBtn.onclick = createNewLoop;
    sidebarEl.appendChild(newLoopBtn);

    sidebarEl.appendChild(el('div', 'section-title', 'Routine Loop Patterns'));
    for (const [id, lp] of Object.entries(state.catalog.loopPatterns)) {
      const active = state.loopsSubMode === 'loop' && state.selectedLoopId === id;
      const b = el('button', `list-item ${active ? 'active' : ''}`);
      b.innerHTML = `<div><div>${esc(lp.name)}</div><div class="list-sub">${lp.steps.length} steps · ${esc(id)}</div></div>`;
      b.onclick = () => {
        state.loopsSubMode = 'loop';
        state.selectedLoopId = id;
        renderAll();
      };
      sidebarEl.appendChild(b);
    }

    // Level 1: Common Event-Driven Dialogues (shared across all characters!)
    const eventHead = el('div', 'section-title');
    eventHead.innerHTML = `<span>⚡ Common · Event-Driven</span>`;
    const addEvBtn = el('button', 'btn sm', '+ Event');
    addEvBtn.onclick = () => createNewSentencePool('event');
    eventHead.appendChild(addEvBtn);
    sidebarEl.appendChild(eventHead);

    for (const poolId of getPoolsByLevel(state.catalog, 'event')) {
      const meta = getPoolMeta(state.catalog, poolId);
      const icon = (meta.badge || '⚡').split(' ')[0];
      const lines = state.catalog.sentencePools[poolId] || [];
      const active = state.loopsSubMode === 'pool' && state.selectedPoolId === poolId;
      const b = el('button', `list-item ${active ? 'active' : ''}`);
      b.innerHTML = `
        <div style="min-width:0;">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(icon)} ${esc(meta.label)}</div>
          <div class="list-sub">${lines.length} common · <code>${esc(poolId)}</code></div>
        </div>`;
      b.onclick = () => {
        state.loopsSubMode = 'pool';
        state.selectedPoolId = poolId;
        renderAll();
      };
      sidebarEl.appendChild(b);
    }

    // Level 2: Common Random / Cute / Action Dialogues (shared across all characters!)
    const randHead = el('div', 'section-title');
    randHead.innerHTML = `<span>💭 Common · Random &amp; Cute</span>`;
    const addRandBtn = el('button', 'btn sm', '+ Random');
    addRandBtn.onclick = () => createNewSentencePool('random');
    randHead.appendChild(addRandBtn);
    sidebarEl.appendChild(randHead);

    for (const poolId of getPoolsByLevel(state.catalog, 'random')) {
      const meta = getPoolMeta(state.catalog, poolId);
      const icon = (meta.badge || '💭').split(' ')[0];
      const lines = state.catalog.sentencePools[poolId] || [];
      const active = state.loopsSubMode === 'pool' && state.selectedPoolId === poolId;
      const b = el('button', `list-item ${active ? 'active' : ''}`);
      b.innerHTML = `
        <div style="min-width:0;">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(icon)} ${esc(meta.label)}</div>
          <div class="list-sub">${lines.length} common · <code>${esc(poolId)}</code></div>
        </div>`;
      b.onclick = () => {
        state.loopsSubMode = 'pool';
        state.selectedPoolId = poolId;
        renderAll();
      };
      sidebarEl.appendChild(b);
    }
  }
}

function renderBottomBar() {
  bottomBarEl.innerHTML = '';
  if (state.tab !== 'characters' && state.tab !== 'loops') return;

  // Row 1: All 10 articulated 3D actions + Live Routine Loop Player
  const actStrip = el('div', 'pill-strip');
  const loopBtn = el('button', `pill ${state.previewLoopRunning ? 'active' : ''}`, state.previewLoopRunning ? '⏹ Stop Loop Preview' : '▶ Play Routine Loop');
  loopBtn.onclick = () => {
    state.previewLoopRunning = !state.previewLoopRunning;
    state.loopSimStep = 0;
    state.loopSimTimer = 0;
    renderBottomBar();
    if (state.previewLoopRunning) stepLoopPreview();
  };
  actStrip.appendChild(loopBtn);

  for (const [actKey, actDef] of Object.entries(state.catalog.actions)) {
    const p = el('button', `pill ${!state.previewLoopRunning && state.charAction === actKey ? 'active' : ''}`, actDef.label);
    p.onclick = () => {
      state.previewLoopRunning = false;
      state.charAction = actKey;
      if (activeRig) activeRig.action = actKey;
      const charDef = state.catalog.characters[state.selectedCharId];
      const dlg = pickDialogue(state.catalog, state.selectedCharId, actKey === 'idle' ? 'random_cute' : actKey);
      if (dlg) {
        popStageSpeech({
          name: `${charDef?.name || 'Villager'} (${dlg.source === 'character' ? 'Personal' : 'Common'})`,
          text: dlg.text,
          level: dlg.level,
          badge: dlg.badge,
        });
      }
      renderBottomBar();
    };
    actStrip.appendChild(p);
  }
  bottomBarEl.appendChild(actStrip);

  // Row 2: Instant 3D Accessory Socket toggles (built-in + custom LLM items!)
  if (state.tab === 'characters') {
    const accStrip = el('div', 'pill-strip');
    const accs = (state.catalog.items || []).filter((i) => i.category === 'accessory');
    for (const acc of accs) {
      const sock = acc.socket || 'held_prop_socket';
      const isOn = state.charEquipped[sock] === acc.id;
      const b = el('button', `pill ${isOn ? 'acc-on' : ''}`, `${isOn ? '✓ ' : ''}${acc.name}`);
      b.onclick = () => {
        if (isOn) delete state.charEquipped[sock];
        else state.charEquipped[sock] = acc.id;
        if (activeRig) applyRigAccessories(activeRig, state.charEquipped);
        renderBottomBar();
      };
      accStrip.appendChild(b);
    }
    bottomBarEl.appendChild(accStrip);
  }
}

function renderInspector() {
  inspectorEl.innerHTML = '';

  if (state.tab === 'characters') {
    renderCharacterInspector();
  } else if (state.tab === 'environments') {
    renderEnvironmentInspector();
  } else if (state.tab === 'items') {
    if (state.itemBuilderOpen) renderItemBuilderInspector();
    else renderSelectedItemInspector();
  } else if (state.tab === 'loops') {
    if (state.loopsSubMode === 'loop') renderLoopInspector();
    else renderSentencePoolInspector();
  }
}

function renderCharacterInspector() {
  const c = state.catalog.characters[state.selectedCharId];
  if (!c) return;
  const app = c.appearance || (c.appearance = {});

  // Identity & Behavior Card
  const card1 = el('div', 'card');
  card1.innerHTML = `<h3>Character Profile &amp; Loop</h3>`;
  const row1 = el('div', 'field-row');
  row1.appendChild(makeTextField('Name', c.name, (v) => { c.name = v; markDirty(); renderSidebar(); }));
  row1.appendChild(makeTextField('Species', c.species, (v) => { c.species = v; markDirty(); rebuildStage(); }));
  card1.appendChild(row1);

  const row2 = el('div', 'field-row');
  row2.appendChild(makeSelectField('Habitat', c.habitatId, [
    ['sunlit_greenhouse', 'Sunlit Greenhouse'],
    ['moonlit_pond', 'Moonlit Pond'],
  ], (v) => { c.habitatId = v; markDirty(); renderSidebar(); }));
  row2.appendChild(makeSelectField(
    'Routine Loop Pattern',
    c.loopPattern || 'cozy_tea_ritual',
    Object.entries(state.catalog.loopPatterns).map(([k, lp]) => [k, lp.name]),
    (v) => { c.loopPattern = v; markDirty(); renderSidebar(); },
  ));
  card1.appendChild(row2);

  card1.appendChild(makeTextField('Tagline / Bio', c.tagline || '', (v) => { c.tagline = v; markDirty(); }));
  inspectorEl.appendChild(card1);

  // 3D Appearance & Palette Card
  const card2 = el('div', 'card');
  card2.innerHTML = `<h3>3D Appearance &amp; Materials</h3>`;
  const colRow1 = el('div', 'field-row');
  colRow1.appendChild(makeColorField('Fur / Base', toCssHex(app.fur, '#c58d5c'), (v) => { app.fur = v; markDirty(); rebuildStage(); renderSidebar(); }));
  colRow1.appendChild(makeColorField('Belly', toCssHex(app.belly, '#dcb48b'), (v) => { app.belly = v; markDirty(); rebuildStage(); }));
  card2.appendChild(colRow1);

  const colRow2 = el('div', 'field-row');
  colRow2.appendChild(makeColorField('Snout / Face', toCssHex(app.snout, '#e6caa5'), (v) => { app.snout = v; markDirty(); rebuildStage(); }));
  colRow2.appendChild(makeOptionalColorField('Sweater Knit', app.sweater, '#8eb17d', (v) => { app.sweater = v; markDirty(); rebuildStage(); }));
  card2.appendChild(colRow2);

  const colRow3 = el('div', 'field-row');
  colRow3.appendChild(makeOptionalColorField('Sweater Stripe', app.stripe, '#f2e4cc', (v) => { app.stripe = v; markDirty(); rebuildStage(); }));
  colRow3.appendChild(makeOptionalColorField('Built-in Scarf', app.scarfColor, '#669994', (v) => { app.scarfColor = v; markDirty(); rebuildStage(); }));
  card2.appendChild(colRow3);

  const geoRow = el('div', 'field-row');
  geoRow.appendChild(makeSelectField('Ear Style', app.earType || 'round_small', [
    ['round_small', 'Round Small'],
    ['cat', 'Pointed Cat / Shiba'],
    ['panda', 'Red Panda'],
    ['lop', 'Floppy Lop Bunny'],
    ['antennae', 'Firefly Antennae'],
    ['none', 'None'],
  ], (v) => { app.earType = v; markDirty(); rebuildStage(); }));
  geoRow.appendChild(makeSelectField('Tail Style', app.tailType || 'nub', [
    ['nub', 'Cute Nub'],
    ['cat', 'Curved Cat'],
    ['otter', 'Thick Otter'],
    ['ringed', 'Fluffy Ringed'],
    ['curled', 'Curled Shiba'],
    ['puff', 'Bunny Puff'],
    ['bird', 'Bird Tail'],
    ['koi', 'Koi Fin'],
    ['glow_tail', 'Glowing Firefly'],
    ['none', 'None'],
  ], (v) => { app.tailType = v; markDirty(); rebuildStage(); }));
  card2.appendChild(geoRow);

  const toggles = el('div', 'toggle-grid');
  for (const [flag, label] of [
    ['happyEyes', 'Happy ^ ^ Eyes'],
    ['sleepyEyes', 'Sleepy Eyelids'],
    ['frogEyes', 'Frog Top Eyes'],
    ['leafOnHead', 'Head Leaf'],
    ['lilyBeret', 'Lily Beret'],
    ['pinkNose', 'Pink Nose'],
    ['whiteBrows', 'White Brows'],
    ['shell', 'Tortoise Shell'],
    ['quills', 'Hedgehog Quills'],
    ['owlFace', 'Owl Face Disc'],
    ['wings', 'Bird Wings'],
    ['axolotlGills', 'Axolotl Gills'],
    ['glowPebble', 'Glowing Pebble'],
    ['hoverFloat', 'Hover Float'],
  ]) {
    toggles.appendChild(makeCheckbox(label, Boolean(app[flag]), (v) => { app[flag] = v; markDirty(); rebuildStage(); }));
  }
  card2.appendChild(toggles);
  inspectorEl.appendChild(card2);

  // Per-Character Sentences Card with Event-Driven vs Random/Cute level tabs!
  const card3 = el('div', 'card');
  card3.innerHTML = `<h3>💬 ${esc(c.name)}'s Sentences (1 per line)</h3>
    <div class="hint">Personal lines for ${esc(c.name)} (70% priority) combined with Common All-Character pools. Switch levels below or click Pop to test!</div>`;
  c.sentences = c.sentences || {};

  const lvlTabs = el('div', 'level-tabs');
  const evTabBtn = el('button', `level-tab-btn ${state.charSentenceLevel === 'event' ? 'active-event' : ''}`, '⚡ Event-Driven');
  evTabBtn.onclick = () => { state.charSentenceLevel = 'event'; renderInspector(); };
  const rndTabBtn = el('button', `level-tab-btn ${state.charSentenceLevel === 'random' ? 'active-random' : ''}`, '💭 Random & Cute');
  rndTabBtn.onclick = () => { state.charSentenceLevel = 'random'; renderInspector(); };
  lvlTabs.append(evTabBtn, rndTabBtn);
  card3.appendChild(lvlTabs);

  const poolsForLevel = getPoolsByLevel(state.catalog, state.charSentenceLevel);
  for (const poolKey of poolsForLevel) {
    const meta = getPoolMeta(state.catalog, poolKey);
    const icon = (meta.badge || '💬').split(' ')[0];
    const charLines = c.sentences[poolKey] || [];
    const commonCount = (state.catalog.sentencePools[poolKey] || []).length;

    const fieldWrap = el('div', 'field');
    const head = el('div', 'pool-field-head');
    head.innerHTML = `<label>${esc(icon)} ${esc(meta.label)} <span style="font-weight:500;opacity:0.75;">(${charLines.length} personal · ${commonCount} common)</span></label>`;
    const popBtn = el('button', 'btn sm', '💬 Pop');
    popBtn.onclick = () => {
      const dlg = pickDialogue(state.catalog, c.id, poolKey, { streak: 5, hobby: 'sketching' });
      if (dlg) {
        popStageSpeech({
          name: `${c.name} · ${dlg.source === 'character' ? 'Personal' : 'Common'}`,
          text: dlg.text,
          level: dlg.level,
          badge: dlg.badge,
        });
      } else {
        showToast('Add at least one sentence in this pool first!');
      }
    };
    head.appendChild(popBtn);
    fieldWrap.appendChild(head);

    const ta = document.createElement('textarea');
    ta.rows = 2;
    ta.placeholder = `Personal ${meta.label.toLowerCase()} lines for ${c.name} (leave blank to use common pool)...`;
    ta.value = charLines.join('\n');
    ta.oninput = () => {
      const lines = ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
      if (lines.length > 0) c.sentences[poolKey] = lines;
      else delete c.sentences[poolKey];
      markDirty();
    };
    fieldWrap.appendChild(ta);
    card3.appendChild(fieldWrap);
  }

  const jumpCommon = el('button', 'btn sm', '🌍 Edit Common (All-Character) Pools →');
  jumpCommon.onclick = () => {
    state.tab = 'loops';
    state.loopsSubMode = 'pool';
    state.selectedPoolId = poolsForLevel[0] || 'event_streak';
    document.querySelectorAll('#mainTabs .tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === 'loops');
    });
    renderAll();
  };
  card3.appendChild(jumpCommon);
  inspectorEl.appendChild(card3);
}

function renderEnvironmentInspector() {
  const th = state.catalog.themes[state.selectedThemeId];
  if (!th) return;

  const card = el('div', 'card');
  card.innerHTML = `<h3>Lighting &amp; Weather · ${esc(th.name)}</h3>`;
  const r1 = el('div', 'field-row');
  r1.appendChild(makeColorField('Sky Color', toCssHex(th.sky), (v) => { th.sky = v; markDirty(); rebuildStage(); renderSidebar(); }));
  r1.appendChild(makeColorField('Fog Color', toCssHex(th.fog), (v) => { th.fog = v; markDirty(); rebuildStage(); }));
  card.appendChild(r1);

  const r2 = el('div', 'field-row');
  r2.appendChild(makeColorField('Sun / Moon Light', toCssHex(th.sunColor), (v) => { th.sunColor = v; markDirty(); rebuildStage(); }));
  r2.appendChild(makeColorField('Ambient Sky', toCssHex(th.hemiSky), (v) => { th.hemiSky = v; markDirty(); rebuildStage(); }));
  card.appendChild(r2);

  card.appendChild(makeRangeField('Sun / Moon Intensity', th.sunInt ?? 1.4, 0.2, 2.5, 0.05, (v) => { th.sunInt = v; markDirty(); rebuildStage(); }));
  card.appendChild(makeRangeField('Ambient Bounce', th.hemiInt ?? 1.0, 0.2, 1.8, 0.05, (v) => { th.hemiInt = v; markDirty(); rebuildStage(); }));
  card.appendChild(makeRangeField('Exposure', th.exposure ?? 1.06, 0.7, 1.4, 0.02, (v) => { th.exposure = v; markDirty(); rebuildStage(); }));

  if (th.habitatId === 'sunlit_greenhouse') {
    card.appendChild(makeRangeField('Sunbeam Opacity', th.sunbeamOpacity ?? 0.14, 0.0, 0.4, 0.01, (v) => { th.sunbeamOpacity = v; markDirty(); rebuildStage(); }));
    card.appendChild(makeCheckbox('Animated Rain Outside Glass', Boolean(th.rain), (v) => { th.rain = v; markDirty(); rebuildStage(); }));
  } else {
    card.appendChild(makeRangeField('Lantern Glow Intensity', th.lanternInt ?? 3.4, 0.5, 6.5, 0.1, (v) => { th.lanternInt = v; markDirty(); rebuildStage(); }));
  }
  inspectorEl.appendChild(card);

  const infoCard = el('div', 'card');
  infoCard.innerHTML = `<h3>Props Placed in ${state.selectedHabitatId === 'moonlit_pond' ? 'Moonlit Pond' : 'Sunlit Greenhouse'}</h3>`;
  const props = (state.catalog.items || []).filter((i) => i.category === 'smart_prop' && i.habitatId === state.selectedHabitatId);
  for (const p of props) {
    const row = el('div', 'hint');
    row.innerHTML = `<strong>• ${esc(p.name)}</strong> (${esc(p.id)})${p.model3d ? ' · Custom 3D' : ''}`;
    infoCard.appendChild(row);
  }
  inspectorEl.appendChild(infoCard);
}

function renderSelectedItemInspector() {
  const item = (state.catalog.items || []).find((i) => i.id === state.selectedItemId);
  if (!item) return;

  const card = el('div', 'card');
  card.innerHTML = `<h3>${esc(item.name)}</h3>
    <div class="hint">ID: <code>${esc(item.id)}</code> · Category: <strong>${esc(item.category)}</strong></div>`;
  card.appendChild(makeTextField('Display Name', item.name, (v) => { item.name = v; markDirty(); renderSidebar(); }));
  card.appendChild(makeTextField('Description', item.description || '', (v) => { item.description = v; markDirty(); }));

  if (item.model3d) {
    const codeBox = makeTextareaField('3D Blueprint JSON (Editable!)', JSON.stringify(item.model3d, null, 2), 10, null);
    codeBox.querySelector('textarea').classList.add('code-box');
    card.appendChild(codeBox);

    const errEl = el('div', 'error-text');
    card.appendChild(errEl);

    const btnRow = el('div', 'field-row');
    const applyBtn = el('button', 'btn sage', 'Apply 3D Code');
    applyBtn.onclick = () => {
      try {
        item.model3d = extractJsonBlueprint(codeBox.querySelector('textarea').value);
        errEl.textContent = '';
        markDirty();
        rebuildStage();
        showToast('Updated 3D blueprint!');
      } catch (e) {
        errEl.textContent = e.message;
      }
    };
    const delBtn = el('button', 'btn danger', 'Delete Item');
    delBtn.onclick = () => {
      state.catalog.items = state.catalog.items.filter((x) => x.id !== item.id);
      state.selectedItemId = state.catalog.items[0]?.id || '';
      markDirty();
      renderAll();
      showToast('Removed item from catalog.');
    };
    btnRow.append(applyBtn, delBtn);
    card.appendChild(btnRow);
  } else {
    const note = el('div', 'hint', 'Built-in procedural 3D item. Want to add a brand-new item from a picture? Click "+ Add Item from Image (LLM→3D)" on the left!');
    card.appendChild(note);
  }
  inspectorEl.appendChild(card);
}

function renderItemBuilderInspector() {
  const d = state.draftItem;

  // Step 1: Image upload + metadata
  const card1 = el('div', 'card');
  card1.innerHTML = `<h3>1. Upload Reference Image &amp; Details</h3>`;

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.style.display = 'none';
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    d.referenceImage = await readAndCompressImage(file);
    if (!d.name || d.name === 'New Cozy Item') {
      const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      d.name = base.replace(/\b\w/g, (ch) => ch.toUpperCase());
      d.id = (d.category === 'accessory' ? 'acc_' : 'prop_') + base.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    }
    renderAll();
    showToast('Reference image loaded!');
  };

  const drop = el('div', 'drop-zone');
  drop.innerHTML = d.referenceImage
    ? `<div><strong>Click or drop to replace reference image</strong></div><img src="${d.referenceImage}" alt="Reference">`
    : `<div><strong>📷 Click or Drop an Item Image</strong><br>PNG / JPG / WebP concept art or photo</div>`;
  drop.onclick = () => fileInput.click();
  drop.ondragover = (e) => { e.preventDefault(); drop.style.background = '#FCEEE0'; };
  drop.ondragleave = () => { drop.style.background = ''; };
  drop.ondrop = async (e) => {
    e.preventDefault();
    drop.style.background = '';
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    d.referenceImage = await readAndCompressImage(file);
    renderAll();
    showToast('Reference image loaded!');
  };
  card1.append(fileInput, drop);

  const r1 = el('div', 'field-row');
  r1.appendChild(makeTextField('Item Name', d.name, (v) => { d.name = v; }));
  r1.appendChild(makeTextField('Catalog ID', d.id, (v) => { d.id = v.trim(); }));
  card1.appendChild(r1);

  const r2 = el('div', 'field-row');
  r2.appendChild(makeSelectField('Category', d.category, [
    ['accessory', 'Accessory (Wear/Hold)'],
    ['smart_prop', 'Smart Prop (Room Floor)'],
    ['action_prop', 'Action Prop'],
  ], (v) => { d.category = v; renderInspector(); rebuildStage(); }));

  if (d.category === 'accessory') {
    r2.appendChild(makeSelectField('Attach Socket', d.socket, [
      ['head_socket', 'Head (Hat / Crown)'],
      ['eyes_socket', 'Eyes (Glasses)'],
      ['neck_socket', 'Neck (Scarf / Bow)'],
      ['held_prop_socket', 'Right Paw (Held Item)'],
    ], (v) => { d.socket = v; }));
  } else {
    r2.appendChild(makeSelectField('Habitat Room', d.habitatId, [
      ['sunlit_greenhouse', 'Sunlit Greenhouse'],
      ['moonlit_pond', 'Moonlit Pond'],
    ], (v) => { d.habitatId = v; }));
  }
  card1.appendChild(r2);
  inspectorEl.appendChild(card1);

  // Step 2: Convert Image -> 3D Code via LLM
  const card2 = el('div', 'card');
  card2.innerHTML = `<h3>2. Convert Image → 3D Blueprint via LLM</h3>
    <div class="hint">Either call Gemini Vision directly from your browser OR copy our strict prompt to use any LLM (Gemini, Claude, ChatGPT, Antigravity) and paste the JSON below.</div>`;

  const savedKey = window.localStorage?.getItem(GEMINI_KEY_STORAGE) || '';
  const keyField = makePasswordField('Gemini API Key (optional, saved locally in browser only)', savedKey, (v) => {
    try {
      if (v.trim()) window.localStorage.setItem(GEMINI_KEY_STORAGE, v.trim());
      else window.localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch {}
  });
  card2.appendChild(keyField);

  const llmRow = el('div', 'field-row');
  const genBtn = el('button', 'btn primary', d.busy ? 'Generating 3D...' : '✨ Generate via Gemini');
  genBtn.disabled = d.busy;
  genBtn.onclick = () => generateBlueprintWithGemini(keyField.querySelector('input').value.trim());

  const copyPromptBtn = el('button', 'btn', '📋 Copy LLM Prompt');
  copyPromptBtn.onclick = async () => {
    const prompt = buildLlmImageTo3dPrompt({
      name: d.name,
      category: d.category,
      socket: d.socket,
      habitatId: d.habitatId,
      notes: d.description,
    });
    await navigator.clipboard?.writeText(prompt);
    showToast('Vision-to-3D prompt copied! Paste with your image into any LLM.');
  };
  llmRow.append(genBtn, copyPromptBtn);
  card2.appendChild(llmRow);

  // Instant Demo Blueprint buttons so user can try the whole pipeline immediately
  const demoRow = el('div', 'field-row');
  const demoHat = el('button', 'btn sm', 'Demo: Straw Sun Hat');
  demoHat.onclick = () => loadExampleDraft(EXAMPLE_BLUEPRINTS.straw_sun_hat);
  const demoLamp = el('button', 'btn sm', 'Demo: Mushroom Lamp');
  demoLamp.onclick = () => loadExampleDraft(EXAMPLE_BLUEPRINTS.ceramic_lamp);
  demoRow.append(demoHat, demoLamp);
  card2.appendChild(demoRow);
  inspectorEl.appendChild(card2);

  // Step 3: Live 3D Blueprint JSON Editor & Add to Catalog
  const card3 = el('div', 'card');
  card3.innerHTML = `<h3>3. Live 3D Code &amp; Add to Catalog</h3>`;
  const codeField = makeTextareaField('Generated 3D Blueprint JSON', d.codeText, 9, (val) => {
    d.codeText = val;
  });
  codeField.querySelector('textarea').classList.add('code-box');
  card3.appendChild(codeField);

  const errEl = el('div', 'error-text', d.error || '');
  card3.appendChild(errEl);

  const actionRow = el('div', 'field-row');
  const previewBtn = el('button', 'btn', '👁 Preview in 3D');
  previewBtn.onclick = () => {
    renderDraftItemPreview();
    errEl.textContent = d.error || '';
  };

  const addCatBtn = el('button', 'btn sage', '✅ Add Item to Catalog');
  addCatBtn.onclick = () => {
    try {
      const model3d = extractJsonBlueprint(d.codeText);
      const id = (d.id || `item_${Date.now()}`).replace(/[^a-z0-9_]/gi, '_').toLowerCase();
      const newItem = {
        id,
        name: d.name.trim() || id,
        category: d.category,
        ...(d.category === 'accessory' ? { socket: d.socket } : { habitatId: d.habitatId, placement: d.placement }),
        description: d.description.trim() || `Custom 3D ${d.category} created from reference image.`,
        ...(d.referenceImage ? { referenceImage: d.referenceImage } : {}),
        model3d,
      };
      const existingIdx = state.catalog.items.findIndex((x) => x.id === id);
      if (existingIdx >= 0) state.catalog.items[existingIdx] = newItem;
      else state.catalog.items.push(newItem);

      state.itemBuilderOpen = false;
      state.selectedItemId = id;
      markDirty();
      renderAll();
      showToast(`Added "${newItem.name}" to catalog! Try equipping/viewing it now!`);
    } catch (e) {
      errEl.textContent = e.message;
    }
  };
  actionRow.append(previewBtn, addCatBtn);
  card3.appendChild(actionRow);
  inspectorEl.appendChild(card3);
}

function loadExampleDraft(ex) {
  state.draftItem = {
    ...state.draftItem,
    id: ex.id,
    name: ex.name,
    category: ex.category,
    socket: ex.socket || 'head_socket',
    habitatId: ex.habitatId || 'sunlit_greenhouse',
    description: ex.description,
    placement: ex.placement || { x: -0.75, y: 0, z: -0.9 },
    codeText: JSON.stringify(ex.model3d, null, 2),
    error: null,
  };
  renderAll();
  showToast(`Loaded "${ex.name}" blueprint — inspect in 3D or click Add to Catalog!`);
}

async function generateBlueprintWithGemini(apiKey) {
  const d = state.draftItem;
  if (!apiKey) {
    showToast('Enter a Gemini API key above, or use "Copy LLM Prompt" with any LLM!');
    return;
  }
  if (!d.referenceImage) {
    showToast('Please upload a reference image first!');
    return;
  }
  d.busy = true;
  d.error = null;
  renderInspector();

  try {
    const match = d.referenceImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('Invalid reference image data.');
    const mimeType = match[1];
    const base64Data = match[2];
    const prompt = buildLlmImageTo3dPrompt({
      name: d.name,
      category: d.category,
      socket: d.socket,
      habitatId: d.habitatId,
      notes: d.description,
    });

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Data } },
          ],
        }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.35 },
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Gemini API ${res.status}: ${txt.slice(0, 160)}`);
    }
    const payload = await res.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
    const model3d = extractJsonBlueprint(rawText);
    d.codeText = JSON.stringify(model3d, null, 2);
    d.error = null;
    showToast('3D Blueprint generated from image!');
  } catch (err) {
    d.error = err.message;
    showToast('Generation error — check details in inspector.');
  } finally {
    d.busy = false;
    renderInspector();
    renderDraftItemPreview();
  }
}

function renderLoopInspector() {
  const lp = state.catalog.loopPatterns[state.selectedLoopId];
  if (!lp) return;

  const card = el('div', 'card');
  card.innerHTML = `<h3>Loop Pattern · <code>${esc(state.selectedLoopId)}</code></h3>`;
  card.appendChild(makeTextField('Pattern Name', lp.name, (v) => { lp.name = v; markDirty(); renderSidebar(); }));
  card.appendChild(makeTextField('Description', lp.description || '', (v) => { lp.description = v; markDirty(); }));

  // Preview character selector
  card.appendChild(makeSelectField(
    'Preview on Character',
    state.selectedCharId,
    Object.values(state.catalog.characters).map((c) => [c.id, `${c.name} (${c.species})`]),
    (v) => { state.selectedCharId = v; rebuildStage(); },
  ));
  inspectorEl.appendChild(card);

  const targets = [
    ['spot:home', 'Home Spot (Rug / Dock Center)'],
    ['spot:scenic', 'Scenic Look-out (Window / Water)'],
    ['here', 'Stay in Place'],
    ['prop:any_tea', 'Any Tea Prop (Table / Dock Tray)'],
    ['prop:any_cushion', 'Any Floor Cushion'],
    ['prop:any_plant', 'Plant Prop (Monstera / Fallback)'],
    ...(state.catalog.items || [])
      .filter((i) => i.category === 'smart_prop' && i.model3d)
      .map((i) => [`prop:${i.id}`, `Custom Prop: ${i.name}`]),
  ];
  const actionOpts = Object.entries(state.catalog.actions).map(([k, a]) => [k, a.label]);
  const poolOpts = Object.keys(state.catalog.sentencePools).map((k) => [k, k]);

  const stepsCard = el('div', 'card');
  stepsCard.innerHTML = `<h3>Ordered Routine Steps (${lp.steps.length})</h3>`;

  lp.steps.forEach((st, idx) => {
    const sc = el('div', 'step-card');
    const head = el('div', 'step-head');
    head.innerHTML = `<span>Step ${idx + 1}</span>`;
    const del = el('button', 'btn sm danger', '✕');
    del.onclick = () => {
      if (lp.steps.length <= 1) return;
      lp.steps.splice(idx, 1);
      markDirty();
      renderAll();
    };
    head.appendChild(del);
    sc.appendChild(head);

    const r1 = el('div', 'field-row');
    r1.appendChild(makeSelectField('Target', st.target, targets, (v) => { st.target = v; markDirty(); }));
    r1.appendChild(makeSelectField('3D Action', st.action, actionOpts, (v) => { st.action = v; markDirty(); }));
    sc.appendChild(r1);

    const r2 = el('div', 'field-row');
    r2.appendChild(makeSelectField('Sentence Pool', st.sentencePool || st.action, poolOpts, (v) => { st.sentencePool = v; markDirty(); }));
    r2.appendChild(makeNumberField('Duration (sec)', st.minSec || 4.0, (v) => { st.minSec = v; st.maxSec = +(v + 1.5).toFixed(1); markDirty(); }));
    sc.appendChild(r2);

    stepsCard.appendChild(sc);
  });

  const addStepBtn = el('button', 'btn sage', '+ Add Step to Loop');
  addStepBtn.onclick = () => {
    lp.steps.push({ target: 'spot:home', action: 'waving', minSec: 4.0, maxSec: 5.5, sentencePool: 'waving' });
    markDirty();
    renderAll();
  };
  stepsCard.appendChild(addStepBtn);
  inspectorEl.appendChild(stepsCard);
}

function renderSentencePoolInspector() {
  const poolId = state.selectedPoolId;
  state.catalog.dialoguePoolMeta = state.catalog.dialoguePoolMeta || {};
  const meta = getPoolMeta(state.catalog, poolId);
  const ensureMeta = () => {
    if (!state.catalog.dialoguePoolMeta[poolId]) {
      state.catalog.dialoguePoolMeta[poolId] = { ...meta };
    }
    return state.catalog.dialoguePoolMeta[poolId];
  };
  const commonLines = state.catalog.sentencePools[poolId] || [];

  // Card 1: Dialogue Level & Metadata
  const metaCard = el('div', 'card');
  const headIcon = (meta.badge || '💬').split(' ')[0];
  metaCard.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <h3>${esc(headIcon)} ${esc(meta.label)}</h3>
      <span class="level-pill ${meta.level}">${meta.level === 'event' ? '⚡ Event-Driven' : '💭 Random / Cute'}</span>
    </div>
    <div class="hint">Pool ID: <code>${esc(poolId)}</code>${meta.level === 'event' ? ' · High priority pop-up! Supports <code>{streak}</code>, <code>{hobby}</code>, <code>{name}</code>.' : ' · Organic ambient pop-up with quiet gaps between lines.'}</div>`;

  const row = el('div', 'field-row');
  row.appendChild(makeSelectField('Dialogue Level', meta.level, [
    ['event', '⚡ Event-Driven (Streak / Reminder / Log)'],
    ['random', '💭 Random / Cute / Ambient'],
  ], (v) => {
    ensureMeta().level = v;
    markDirty();
    renderAll();
  }));
  row.appendChild(makeTextField('Badge Label', meta.badge, (v) => {
    ensureMeta().badge = v;
    markDirty();
    renderSidebar();
  }));
  metaCard.appendChild(row);
  metaCard.appendChild(makeTextField('Display Title', meta.label, (v) => {
    ensureMeta().label = v;
    markDirty();
    renderSidebar();
  }));
  inspectorEl.appendChild(metaCard);

  // Card 2: Common Sentences (Shared by ALL Characters!)
  const commonCard = el('div', 'card');
  commonCard.innerHTML = `<h3>🌍 Common Sentences (All Characters)</h3>
    <div class="hint">Any villager can say these lines! One sentence per line.</div>`;
  commonCard.appendChild(makeTextareaField(`Common Lines (${commonLines.length})`, commonLines.join('\n'), 7, (txt) => {
    state.catalog.sentencePools[poolId] = txt.split('\n').map((s) => s.trim()).filter(Boolean);
    markDirty();
    renderSidebar();
  }));
  const testCommonBtn = el('button', 'btn sage', '💬 Pop Common Bubble');
  testCommonBtn.onclick = () => {
    const dlg = pickDialogue(state.catalog, state.selectedCharId, poolId, { streak: 5, hobby: 'reading' }, 'common');
    if (dlg) {
      popStageSpeech({ name: `${dlg.characterName} · Common`, text: dlg.text, level: dlg.level, badge: dlg.badge });
    } else {
      showToast('Add at least one common sentence first!');
    }
  };
  commonCard.appendChild(testCommonBtn);
  inspectorEl.appendChild(commonCard);

  // Card 3: Per-Character Override Sentences for this exact Pool!
  const charDef = state.catalog.characters[state.selectedCharId] || Object.values(state.catalog.characters)[0];
  if (charDef) {
    charDef.sentences = charDef.sentences || {};
    const charLines = charDef.sentences[poolId] || [];

    const charCard = el('div', 'card');
    charCard.innerHTML = `<h3>🐾 Character-Specific Lines</h3>
      <div class="hint">Personal lines for one specific character (70% priority over common lines).</div>`;
    charCard.appendChild(makeSelectField(
      'Character',
      charDef.id,
      Object.values(state.catalog.characters).map((c) => [c.id, `${c.name} (${c.species}) · ${(c.sentences?.[poolId] || []).length} lines`]),
      (v) => {
        state.selectedCharId = v;
        renderInspector();
        rebuildStage();
      },
    ));
    charCard.appendChild(makeTextareaField(`${charDef.name}'s Lines for "${meta.label}"`, charLines.join('\n'), 4, (txt) => {
      const lines = txt.split('\n').map((s) => s.trim()).filter(Boolean);
      if (lines.length > 0) charDef.sentences[poolId] = lines;
      else delete charDef.sentences[poolId];
      markDirty();
    }));

    const testCharBtn = el('button', 'btn primary', `💬 Pop ${charDef.name}'s Bubble`);
    testCharBtn.onclick = () => {
      const dlg = pickDialogue(state.catalog, charDef.id, poolId, { streak: 5, hobby: 'painting' }, 'auto');
      if (dlg) {
        popStageSpeech({
          name: `${charDef.name} · ${dlg.source === 'character' ? 'Personal' : 'Common fallback'}`,
          text: dlg.text,
          level: dlg.level,
          badge: dlg.badge,
        });
      }
    };
    charCard.appendChild(testCharBtn);
    inspectorEl.appendChild(charCard);
  }
}

function createNewSentencePool(level = 'random') {
  const prefix = level === 'event' ? 'event_custom_' : 'random_custom_';
  let idx = 1;
  while (state.catalog.sentencePools[`${prefix}${idx}`]) idx++;
  const id = `${prefix}${idx}`;
  state.catalog.dialoguePoolMeta = state.catalog.dialoguePoolMeta || {};
  state.catalog.dialoguePoolMeta[id] = {
    label: level === 'event' ? `Custom Event ${idx}` : `Custom Random ${idx}`,
    level,
    badge: level === 'event' ? '⚡ Event' : '💭 Cute',
    description: level === 'event' ? 'Custom event-driven dialogue pool.' : 'Custom random dialogue pool.',
  };
  state.catalog.sentencePools[id] = [
    level === 'event'
      ? '✨ Custom event triggered! Keep going at your own gentle pace!'
      : 'Just a cute little random thought floating by!',
  ];
  state.loopsSubMode = 'pool';
  state.selectedPoolId = id;
  markDirty();
  renderAll();
  showToast(`Created new ${level === 'event' ? 'Event-Driven' : 'Random'} dialogue pool!`);
}

// ---- NEW CHARACTER / NEW LOOP CREATORS ----
function createNewCharacter() {
  const idx = Object.keys(state.catalog.characters).length + 1;
  const id = `comp_custom_${idx}`;
  state.catalog.characters[id] = {
    id,
    name: `Buddy ${idx}`,
    species: 'cat',
    habitatId: 'sunlit_greenhouse',
    personality: 'cozy',
    tagline: 'A brand new villager designed in the 3D Studio.',
    loopPattern: 'cozy_tea_ritual',
    scale: 1.16,
    appearance: {
      fur: '#e5b88c',
      belly: '#faf0e0',
      snout: '#faf0e0',
      sweater: '#8eb17d',
      stripe: '#f6ead7',
      earType: 'cat',
      tailType: 'cat',
      pinkNose: true,
    },
    sentences: {
      greeting: ['Hello! I was just created in the 3D Design Studio!'],
      tap: ['Hehe, thanks for designing me!'],
    },
  };
  state.selectedCharId = id;
  markDirty();
  renderAll();
  showToast(`Created ${state.catalog.characters[id].name}! Customize appearance & sentences on the right.`);
}

function createNewLoop() {
  const idx = Object.keys(state.catalog.loopPatterns).length + 1;
  const id = `custom_loop_${idx}`;
  state.catalog.loopPatterns[id] = {
    name: `Custom Routine ${idx}`,
    description: 'Custom multi-step companion routine.',
    steps: [
      { target: 'spot:home', action: 'waving', minSec: 3.5, maxSec: 4.5, sentencePool: 'waving' },
      { target: 'prop:any_tea', action: 'sippingTea', minSec: 4.5, maxSec: 6.0, sentencePool: 'sippingTea' },
      { target: 'spot:scenic', action: 'stargazing', minSec: 4.0, maxSec: 5.5, sentencePool: 'stargazing' },
    ],
  };
  state.loopsSubMode = 'loop';
  state.selectedLoopId = id;
  markDirty();
  renderAll();
  showToast('Created new Routine Loop Pattern!');
}

function stepLoopPreview() {
  const c = state.catalog.characters[state.selectedCharId];
  const loopKey = state.tab === 'loops' ? state.selectedLoopId : (c?.loopPattern || 'cozy_tea_ritual');
  const lp = state.catalog.loopPatterns[loopKey];
  if (!lp || !lp.steps.length) return;

  const step = lp.steps[state.loopSimStep % lp.steps.length];
  state.loopSimStep = (state.loopSimStep + 1) % lp.steps.length;
  state.charAction = step.action || 'idle';
  state.loopSimTimer = Math.max(2.6, Number(step.minSec) || 3.8);
  if (activeRig) activeRig.action = state.charAction;

  const actLabel = state.catalog.actions[state.charAction]?.label || state.charAction;
  const dlg = pickDialogue(state.catalog, state.selectedCharId, step.sentencePool || state.charAction);
  if (dlg) {
    popStageSpeech({
      name: `${c?.name || 'Villager'} · ${actLabel}`,
      text: dlg.text,
      level: dlg.level,
      badge: dlg.badge,
      durationMs: Math.max(2400, (state.loopSimTimer - 0.3) * 1000),
    });
  }
}

// ---- IMAGE HELPER ----
function readAndCompressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 512;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---- TINY DOM HELPERS ----
function el(tag, cls = '', text = '') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function makeTextField(label, value, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.value = value ?? '';
  inp.oninput = () => onChange?.(inp.value);
  w.appendChild(inp);
  return w;
}
function makePasswordField(label, value, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const inp = document.createElement('input');
  inp.type = 'password';
  inp.placeholder = 'AIza... (optional)';
  inp.value = value ?? '';
  inp.oninput = () => onChange?.(inp.value);
  w.appendChild(inp);
  return w;
}
function makeNumberField(label, value, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const inp = document.createElement('input');
  inp.type = 'number';
  inp.step = '0.5';
  inp.min = '1';
  inp.max = '20';
  inp.value = value ?? 4;
  inp.oninput = () => onChange?.(parseFloat(inp.value) || 4);
  w.appendChild(inp);
  return w;
}
function makeTextareaField(label, value, rows, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const ta = document.createElement('textarea');
  ta.rows = rows;
  ta.value = value ?? '';
  ta.oninput = () => onChange?.(ta.value);
  w.appendChild(ta);
  return w;
}
function makeSelectField(label, value, options, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const sel = document.createElement('select');
  for (const [val, txt] of options) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = txt;
    if (val === value) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.onchange = () => onChange?.(sel.value);
  w.appendChild(sel);
  return w;
}
function makeColorField(label, value, onChange) {
  const w = el('div', 'field');
  w.appendChild(el('label', '', label));
  const inp = document.createElement('input');
  inp.type = 'color';
  inp.value = toCssHex(value);
  inp.oninput = () => onChange?.(inp.value);
  w.appendChild(inp);
  return w;
}
function makeOptionalColorField(label, value, defaultHex, onChange) {
  const w = el('div', 'field');
  const row = el('div', '', '');
  row.style.display = 'flex';
  row.style.justifyContent = 'space-between';
  row.style.alignItems = 'center';
  const lbl = el('label', '', label);
  const chk = document.createElement('input');
  chk.type = 'checkbox';
  chk.checked = Boolean(value);
  row.append(lbl, chk);
  w.appendChild(row);

  const inp = document.createElement('input');
  inp.type = 'color';
  inp.value = toCssHex(value || defaultHex);
  inp.disabled = !value;
  chk.onchange = () => {
    inp.disabled = !chk.checked;
    onChange?.(chk.checked ? inp.value : null);
  };
  inp.oninput = () => { if (chk.checked) onChange?.(inp.value); };
  w.appendChild(inp);
  return w;
}
function makeRangeField(label, value, min, max, step, onChange) {
  const w = el('div', 'field');
  const lbl = el('label', '', `${label}: ${Number(value).toFixed(2)}`);
  w.appendChild(lbl);
  const inp = document.createElement('input');
  inp.type = 'range';
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(value);
  inp.oninput = () => {
    const n = parseFloat(inp.value);
    lbl.textContent = `${label}: ${n.toFixed(2)}`;
    onChange?.(n);
  };
  w.appendChild(inp);
  return w;
}
function makeCheckbox(label, checked, onChange) {
  const lbl = el('label', 'check-label');
  const inp = document.createElement('input');
  inp.type = 'checkbox';
  inp.checked = checked;
  inp.onchange = () => onChange?.(inp.checked);
  lbl.append(inp, document.createTextNode(label));
  return lbl;
}

// ---- HEADER CONTROLS ----
document.querySelectorAll('#mainTabs .tab-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#mainTabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.tab = btn.dataset.tab;
    state.previewLoopRunning = false;
    setCameraPreset(state.tab);
    renderAll();
  };
});

document.getElementById('btnAutoSpin').onclick = (e) => {
  state.autoSpin = !state.autoSpin;
  e.target.textContent = `Auto-Spin: ${state.autoSpin ? 'On' : 'Off'}`;
};
document.getElementById('btnResetCam').onclick = () => setCameraPreset(state.tab);

document.getElementById('btnSaveLive').onclick = () => {
  saveCatalogOverride(state.catalog);
  state.dirty = false;
  updateStatusBadge();
  showToast('Saved! Live app preview will immediately reflect all Studio changes.');
};

document.getElementById('btnResetDefaults').onclick = async () => {
  state.catalog = clearCatalogOverride();
  state.dirty = false;
  renderAll();
  showToast('Reset catalog back to repository defaults.');
};

document.getElementById('btnDownloadJson').onclick = () => {
  const blob = new Blob([JSON.stringify(state.catalog, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'world_catalog.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Downloaded world_catalog.json!');
};

// ---- MAIN ANIMATION LOOP ----
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;

  if (state.autoSpin && !orbit.down) {
    orbit.yaw += dt * 0.55;
  }

  if (state.previewLoopRunning && (state.tab === 'characters' || state.tab === 'loops')) {
    state.loopSimTimer -= dt;
    if (state.loopSimTimer <= 0) stepLoopPreview();
  }

  if (activeRig) {
    updateVillagerRig(activeRig, dt);
  }
  if (activeItemPreview?.animate) {
    activeItemPreview.animate(elapsed);
  }
  if (state.tab === 'environments') {
    const dio = dioramas[state.selectedHabitatId];
    dio?.animate(dt, elapsed, { activePropId: null, primaryAction: 'idle', lanternBaseInt: activeLanternInt });
  }

  const cx = Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist;
  const cy = orbit.targetY + Math.sin(orbit.pitch) * orbit.dist;
  const cz = Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist;
  camera.position.set(cx, cy, cz);
  camera.lookAt(0, orbit.targetY, 0);

  renderer.render(scene, camera);
}

// ---- BOOT ----
loadWorldCatalog().then((cat) => {
  state.catalog = cat;
  setCameraPreset('characters');
  resizeStage();
  renderAll();
  animate();
  window.__studioDebug = {
    getState: () => ({
      tab: state.tab,
      selectedCharId: state.selectedCharId,
      selectedPoolId: state.selectedPoolId,
      charSentenceLevel: state.charSentenceLevel,
      itemsCount: state.catalog.items.length,
      loopsCount: Object.keys(state.catalog.loopPatterns).length,
      eventPoolsCount: getPoolsByLevel(state.catalog, 'event').length,
      randomPoolsCount: getPoolsByLevel(state.catalog, 'random').length,
    }),
    openTab: (tab) => {
      document.querySelector(`#mainTabs .tab-btn[data-tab="${tab}"]`)?.click();
    },
    openPool: (poolId) => {
      state.tab = 'loops';
      state.loopsSubMode = 'pool';
      state.selectedPoolId = poolId;
      document.querySelectorAll('#mainTabs .tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === 'loops');
      });
      renderAll();
    },
    testPopup: (poolId, source = 'auto') => {
      const dlg = pickDialogue(state.catalog, state.selectedCharId, poolId, { streak: 7, hobby: 'drawing' }, source);
      if (dlg) popStageSpeech({ name: `${dlg.characterName} · ${dlg.source}`, text: dlg.text, level: dlg.level, badge: dlg.badge });
      return dlg;
    },
    openItemBuilder: () => {
      document.querySelector('#mainTabs .tab-btn[data-tab="items"]')?.click();
      state.itemBuilderOpen = true;
      renderAll();
    },
    setAction: (act) => {
      state.charAction = act;
      if (activeRig) activeRig.action = act;
      renderBottomBar();
    },
  };
}).catch((err) => {
  setSpeech('Studio Load Error', err.message);
});
