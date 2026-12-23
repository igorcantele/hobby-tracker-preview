import * as THREE from './three.module.min.js';

const _cache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

/** Warm honey-oak wooden floor planks (color + bump) for Sunlit Greenhouse & benches. */
export function getWoodPlanksTexture(variant = 'oak') {
  const key = `wood_${variant}`;
  if (_cache.has(key)) return _cache.get(key);

  const { canvas, ctx } = makeCanvas(512, 512);
  const isDock = variant === 'dock';
  ctx.fillStyle = isDock ? '#6e5745' : '#c89764';
  ctx.fillRect(0, 0, 512, 512);

  const planks = isDock ? 7 : 6;
  const pw = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const shade = (i % 3 - 1) * 10;
    const baseR = (isDock ? 114 : 204) + shade;
    const baseG = (isDock ? 90 : 154) + shade * 0.8;
    const baseB = (isDock ? 71 : 102) + shade * 0.6;
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(i * pw + 2, 0, pw - 4, 512);

    // Subtle soft wood grain streaks
    ctx.strokeStyle = isDock ? 'rgba(42,30,22,0.16)' : 'rgba(128,82,40,0.14)';
    ctx.lineWidth = 2;
    for (let g = 0; g < 10; g++) {
      const gx = i * pw + 6 + (g * (pw - 12)) / 10;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + 3, 170, gx - 3, 340, gx + 1, 512);
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = isDock ? 'rgba(26,20,16,0.65)' : 'rgba(116,74,38,0.42)';
    ctx.fillRect(i * pw, 0, 3, 512);

    // Cross joint
    const jy = ((i * 173 + 90) % 420) + 40;
    ctx.fillRect(i * pw, jy, pw, 2.5);

    if (isDock && i % 2 === 0) {
      // Soft tiny dock moss patches near edges
      ctx.fillStyle = 'rgba(104, 134, 82, 0.42)';
      ctx.beginPath();
      ctx.ellipse(i * pw + pw * 0.3, (i * 97 + 60) % 460, 14, 9, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  _cache.set(key, tex);
  return tex;
}

/** Braided concentric cream woven rug texture. */
export function getBraidedRugTexture() {
  const key = 'braided_rug';
  if (_cache.has(key)) return _cache.get(key);

  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#efe3cc';
  ctx.fillRect(0, 0, 512, 512);

  const cx = 256;
  const cy = 256;
  for (let r = 14; r < 248; r += 11) {
    ctx.strokeStyle = r % 22 === 0 ? '#dfd0b4' : '#f7efe0';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Braided stitch ticks
    const steps = Math.max(12, Math.floor((2 * Math.PI * r) / 14));
    ctx.strokeStyle = 'rgba(150, 126, 98, 0.25)';
    ctx.lineWidth = 1.6;
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      ctx.lineTo(cx + Math.cos(a + 0.08) * (r + 4), cy + Math.sin(a + 0.08) * (r + 4));
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cache.set(key, tex);
  return tex;
}

/** Tactile Animal Crossing-style ribbed knit wool texture for sweaters, vests & beanies. */
export function getKnitTexture(primaryHex, stripeHex = null) {
  const key = `knit_${primaryHex}_${stripeHex || 'solid'}`;
  if (_cache.has(key)) return _cache.get(key);

  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 256);

  if (stripeHex) {
    ctx.fillStyle = stripeHex;
    for (let y = 24; y < 256; y += 52) {
      ctx.fillRect(0, y, 256, 18);
    }
  }

  // Soft knit V-stitch rows
  for (let y = 0; y < 256; y += 12) {
    for (let x = 0; x < 256; x += 12) {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + 2);
      ctx.lineTo(x + 6, y + 9);
      ctx.lineTo(x + 10, y + 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(40,25,15,0.11)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 9);
      ctx.lineTo(x + 6, y + 12);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.0);
  _cache.set(key, tex);
  return tex;
}

/** Striped woven cushion texture (greenhouse cream/terracotta/sage OR pond twilight). */
export function getCushionTexture(variant = 'greenhouse') {
  const key = `cushion_${variant}`;
  if (_cache.has(key)) return _cache.get(key);

  const { canvas, ctx } = makeCanvas(512, 512);
  if (variant === 'pond') {
    ctx.fillStyle = '#3d5575';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = '#4f8b90';
      ctx.fillRect(0, y + 12, 512, 20);
      ctx.fillStyle = '#e7d5a8';
      ctx.fillRect(0, y + 42, 512, 6);
    }
    ctx.strokeStyle = 'rgba(20, 32, 54, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 512; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#f5ead6';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = '#cf8363';
      ctx.fillRect(0, y + 12, 512, 18);
      ctx.fillStyle = '#92ab8c';
      ctx.fillRect(0, y + 40, 512, 9);
    }
    // Subtle cotton weave
    ctx.strokeStyle = 'rgba(130, 108, 86, 0.09)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 512; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cache.set(key, tex);
  return tex;
}

/**
 * Soft matte velvet PBR/Lambert material helper.
 * Uses fast MeshLambertMaterial for matte surfaces (velvety Nintendo look + ~4x faster
 * fragment shading on mobile & low-end GPUs) and MeshPhongMaterial for glossy ceramics/metal.
 */
export function matteMat(color, opts = {}) {
  const isGlossy = (opts.roughness !== undefined && opts.roughness < 0.45) || (opts.metalness ?? 0) > 0.2;
  if (isGlossy) {
    return new THREE.MeshPhongMaterial({
      color,
      shininess: Math.round((1 - (opts.roughness ?? 0.3)) * 90),
      specular: 0x333333,
      map: opts.map ?? null,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0.0,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1.0,
      side: opts.side ?? THREE.FrontSide,
    });
  }
  return new THREE.MeshLambertMaterial({
    color,
    map: opts.map ?? null,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0.0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
  });
}
