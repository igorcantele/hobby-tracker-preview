import * as THREE from './three.module.min.js';
import { getKnitTexture, getWoodPlanksTexture, getCushionTexture, matteMat } from './textures.js';
import { parseHexColor } from './catalog.js';

/**
 * Safely compiles a declarative LLM-generated `model3d` JSON blueprint into a
 * live Three.js THREE.Group (zero eval, 100% deterministic, shared across both
 * the Design Studio turntable AND the live 3D game!).
 *
 * Blueprint schema:
 * {
 *   "scale": 1.0,
 *   "offset": [0, 0, 0],
 *   "parts": [
 *     {
 *       "name": "optional_label",
 *       "type": "sphere|box|cylinder|cone|torus|capsule|ring|dodecahedron",
 *       "args": [...],
 *       "pos": [x, y, z],
 *       "rot": [rx, ry, rz],
 *       "scale": [sx, sy, sz],
 *       "color": "#rrggbb",
 *       "roughness": 0.8,
 *       "metalness": 0.0,
 *       "emissive": "#000000",
 *       "emissiveIntensity": 0,
 *       "opacity": 1.0,
 *       "texture": "knit|wood_oak|wood_dock|cushion_greenhouse|cushion_pond|null",
 *       "stripe": "#rrggbb",
 *       "castShadow": true,
 *       "anim": { "bob": 0.02, "spinY": 0.4, "swayZ": 0.06 }
 *     }
 *   ]
 * }
 */
export function buildProceduralItemMesh(model3d) {
  const group = new THREE.Group();
  if (!model3d || typeof model3d !== 'object') return group;

  const parts = Array.isArray(model3d.parts) ? model3d.parts : [];
  const animatedParts = [];

  for (let idx = 0; idx < parts.length; idx++) {
    const p = parts[idx];
    if (!p || typeof p !== 'object') continue;

    const geo = createGeometryFromPart(p);
    if (!geo) continue;

    const color = parseHexColor(p.color, 0xe8d5be);
    let map = null;
    if (p.texture === 'knit') {
      map = getKnitTexture(typeof p.color === 'string' ? p.color : '#c9704b', p.stripe || null);
    } else if (p.texture === 'wood_oak') {
      map = getWoodPlanksTexture('oak');
    } else if (p.texture === 'wood_dock') {
      map = getWoodPlanksTexture('dock');
    } else if (p.texture === 'cushion_greenhouse') {
      map = getCushionTexture('greenhouse');
    } else if (p.texture === 'cushion_pond') {
      map = getCushionTexture('pond');
    }

    const mat = matteMat(map ? 0xffffff : color, {
      map,
      roughness: typeof p.roughness === 'number' ? p.roughness : 0.78,
      metalness: typeof p.metalness === 'number' ? p.metalness : 0.04,
      emissive: p.emissive ? parseHexColor(p.emissive, 0x000000) : 0x000000,
      emissiveIntensity: typeof p.emissiveIntensity === 'number' ? p.emissiveIntensity : 0.0,
      transparent: typeof p.opacity === 'number' && p.opacity < 0.99,
      opacity: typeof p.opacity === 'number' ? p.opacity : 1.0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    if (p.name) mesh.name = String(p.name);

    const pos = Array.isArray(p.pos) ? p.pos : [0, 0, 0];
    const rot = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
    const scl = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
    mesh.position.set(Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0);
    mesh.rotation.set(Number(rot[0]) || 0, Number(rot[1]) || 0, Number(rot[2]) || 0);
    mesh.scale.set(Number(scl[0]) || 1, Number(scl[1]) || 1, Number(scl[2]) || 1);

    mesh.castShadow = p.castShadow !== false;
    mesh.receiveShadow = p.receiveShadow !== false;
    group.add(mesh);

    if (p.anim && typeof p.anim === 'object') {
      animatedParts.push({
        mesh,
        basePos: mesh.position.clone(),
        baseRot: mesh.rotation.clone(),
        anim: p.anim,
        phase: idx * 0.9,
      });
    }
  }

  if (typeof model3d.scale === 'number' && model3d.scale > 0) {
    group.scale.setScalar(model3d.scale);
  }
  if (Array.isArray(model3d.offset)) {
    group.position.set(
      Number(model3d.offset[0]) || 0,
      Number(model3d.offset[1]) || 0,
      Number(model3d.offset[2]) || 0,
    );
  }

  group.userData.animatedParts = animatedParts;
  return group;
}

function createGeometryFromPart(p) {
  const args = Array.isArray(p.args) ? p.args.map(Number) : [];
  switch (String(p.type || '').toLowerCase()) {
    case 'sphere':
      return new THREE.SphereGeometry(args[0] || 0.2, Math.min(28, args[1] || 18), Math.min(20, args[2] || 14), args[3] ?? 0, args[4] ?? Math.PI * 2, args[5] ?? 0, args[6] ?? Math.PI);
    case 'box':
      return new THREE.BoxGeometry(args[0] || 0.3, args[1] || 0.3, args[2] || 0.3);
    case 'cylinder':
      return new THREE.CylinderGeometry(args[0] ?? 0.15, args[1] ?? 0.15, args[2] || 0.3, Math.min(28, args[3] || 16));
    case 'cone':
      return new THREE.ConeGeometry(args[0] || 0.18, args[1] || 0.32, Math.min(24, args[2] || 14));
    case 'torus':
      return new THREE.TorusGeometry(args[0] || 0.22, args[1] || 0.05, Math.min(16, args[2] || 10), Math.min(28, args[3] || 20), args[4] ?? Math.PI * 2);
    case 'capsule':
      return new THREE.CapsuleGeometry(args[0] || 0.1, args[1] || 0.2, Math.min(10, args[2] || 6), Math.min(18, args[3] || 12));
    case 'ring':
      return new THREE.RingGeometry(args[0] || 0.1, args[1] || 0.22, Math.min(24, args[2] || 16));
    case 'dodecahedron':
      return new THREE.DodecahedronGeometry(args[0] || 0.2, Math.min(2, args[1] || 0));
    default:
      return null;
  }
}

export function animateProceduralItem(group, t) {
  const list = group?.userData?.animatedParts;
  if (!Array.isArray(list) || list.length === 0) return;
  for (const item of list) {
    if (item.anim.bob) {
      item.mesh.position.y = item.basePos.y + Math.sin(t * 2.4 + item.phase) * item.anim.bob;
    }
    if (item.anim.spinY) {
      item.mesh.rotation.y = item.baseRot.y + t * item.anim.spinY;
    }
    if (item.anim.swayZ) {
      item.mesh.rotation.z = item.baseRot.z + Math.sin(t * 2.1 + item.phase) * item.anim.swayZ;
    }
  }
}

/**
 * Generates the exact prompt to convert ANY reference image into a drop-in
 * Animal Crossing 3D `model3d` JSON blueprint for `world_catalog.json`.
 */
export function buildLlmImageTo3dPrompt({ name, category, socket, habitatId, notes }) {
  const sizeGuide = category === 'accessory'
    ? socket === 'head_socket'
      ? 'Target size: fits on top of a chibi head of radius ~0.41 (width ~0.55..0.85, base resting near y = 0).'
      : socket === 'neck_socket'
        ? 'Target size: wraps around a chibi neck of radius ~0.24 (centered at y = 0).'
        : 'Target size: handheld item held in a chibi paw (max radius ~0.16..0.24, centered near y = 0).'
    : 'Target size: floor prop in a cozy diorama (base resting on floor y = 0, height ~0.45..1.15, width ~0.55..0.95).';

  return `You are a stylized 3D technical artist converting the attached reference image into a cozy Animal Crossing: New Horizons-style procedural 3D item blueprint JSON for Three.js.

Item Name: ${name || 'Cozy Custom Item'}
Category: ${category || 'smart_prop'}
${category === 'accessory' ? `Attachment Socket: ${socket || 'head_socket'}` : `Habitat: ${habitatId || 'sunlit_greenhouse'}`}
${sizeGuide}
${notes ? `Extra Notes: ${notes}` : ''}

Return ONLY valid JSON (no markdown fences, no commentary) matching this exact schema:
{
  "scale": 1.0,
  "offset": [0, 0, 0],
  "parts": [
    {
      "name": "descriptive_part_name",
      "type": "sphere | box | cylinder | cone | torus | capsule | dodecahedron",
      "args": [numeric_threejs_geometry_args],
      "pos": [x, y, z],
      "rot": [rx_radians, ry_radians, rz_radians],
      "scale": [sx, sy, sz],
      "color": "#rrggbb",
      "roughness": 0.8,
      "metalness": 0.0,
      "emissive": "#000000",
      "emissiveIntensity": 0,
      "opacity": 1.0,
      "texture": null
    }
  ]
}

Rules:
- Use 5 to 16 rounded, plump, tactile primitives to faithfully match the silhouette and colors in the image.
- Keep colors warm, cozy, slightly pastel (Animal Crossing palette). Use roughness 0.2-0.35 for ceramic/glass and 0.78-0.94 for wood/fabric/wool.
- You may set "texture": "knit" (with optional "stripe": "#rrggbb") for knitted wool, or "wood_oak" / "wood_dock" for wood planks.
- Ensure all parts connect cleanly with zero floating gaps, and keep the base at y = 0 for floor props or centered on the socket origin for wearables.`;
}

/** Built-in example blueprints so users can test live code -> 3D preview -> catalog immediately! */
export const EXAMPLE_BLUEPRINTS = {
  straw_sun_hat: {
    id: 'acc_straw_sun_hat',
    name: 'Cozy Straw Sun Hat',
    category: 'accessory',
    socket: 'head_socket',
    description: 'Wide-brimmed woven straw sun hat with a sage green ribbon and daisy.',
    model3d: {
      scale: 1.0,
      offset: [0, 0.02, 0],
      parts: [
        { name: 'brim', type: 'cylinder', args: [0.54, 0.56, 0.045, 24], pos: [0, 0.02, 0], color: '#e6c88c', roughness: 0.9 },
        { name: 'crown', type: 'cylinder', args: [0.30, 0.34, 0.24, 22], pos: [0, 0.14, 0], color: '#ebd098', roughness: 0.9 },
        { name: 'crown_top', type: 'sphere', args: [0.30, 20, 12], pos: [0, 0.24, 0], scale: [1, 0.28, 1], color: '#ebd098', roughness: 0.9 },
        { name: 'ribbon', type: 'torus', args: [0.33, 0.036, 8, 22], pos: [0, 0.07, 0], rot: [1.57, 0, 0], color: '#84a97c', roughness: 0.85 },
        { name: 'daisy_center', type: 'sphere', args: [0.055, 12, 10], pos: [0.34, 0.10, 0.12], color: '#f7d560', roughness: 0.6 },
        { name: 'daisy_petals', type: 'torus', args: [0.072, 0.032, 8, 14], pos: [0.34, 0.10, 0.12], rot: [0.2, 1.2, 0], color: '#fffaf0', roughness: 0.7 },
      ],
    },
  },
  ceramic_lamp: {
    id: 'prop_mushroom_lamp',
    name: 'Glowing Mushroom Lamp',
    category: 'smart_prop',
    habitatId: 'sunlit_greenhouse',
    description: 'Warm speckled terracotta mushroom table lamp with soft amber glow.',
    placement: { x: -0.78, y: 0, z: -0.95 },
    model3d: {
      scale: 1.0,
      offset: [0, 0, 0],
      parts: [
        { name: 'base_wood', type: 'cylinder', args: [0.22, 0.26, 0.08, 18], pos: [0, 0.04, 0], color: '#a6764c', roughness: 0.8 },
        { name: 'stem', type: 'cylinder', args: [0.10, 0.15, 0.42, 16], pos: [0, 0.28, 0], color: '#f6ebd6', roughness: 0.45, emissive: '#ffdf9c', emissiveIntensity: 0.35 },
        { name: 'cap', type: 'sphere', args: [0.36, 20, 14, 0, 6.283, 0, 1.75], pos: [0, 0.44, 0], scale: [1.05, 0.78, 1.05], color: '#d47050', roughness: 0.38, emissive: '#ff964f', emissiveIntensity: 0.28 },
        { name: 'spot1', type: 'sphere', args: [0.06, 10, 8], pos: [0.18, 0.62, 0.14], scale: [1, 0.45, 1], color: '#fff7e6', roughness: 0.6 },
        { name: 'spot2', type: 'sphere', args: [0.05, 10, 8], pos: [-0.20, 0.58, 0.12], scale: [1, 0.45, 1], color: '#fff7e6', roughness: 0.6 },
        { name: 'spot3', type: 'sphere', args: [0.055, 10, 8], pos: [0.02, 0.69, -0.14], scale: [1, 0.45, 1], color: '#fff7e6', roughness: 0.6 },
      ],
    },
  },
};

/** Extracts the first JSON object cleanly from an LLM text response (even if wrapped in ```json fences). */
export function extractJsonBlueprint(rawText) {
  const trimmed = String(rawText || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Could not find a JSON object in the code.');
  }
  const parsed = JSON.parse(candidate.slice(start, end + 1));
  // Accept either full item object `{ model3d: { parts: [...] } }` OR direct `{ parts: [...] }`
  const model3d = parsed.model3d && Array.isArray(parsed.model3d.parts) ? parsed.model3d : parsed;
  if (!Array.isArray(model3d.parts) || model3d.parts.length === 0) {
    throw new Error('Blueprint JSON must contain a non-empty "parts" array.');
  }
  return model3d;
}
