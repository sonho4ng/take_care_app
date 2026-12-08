// "Edit photo" before upload: Take Care's own filters, run on the host's device (no AI, nothing invented).
//  Layer 1 "Look more spacious": lens fix (straight lines), straighten walls (vertical perspective), open up dark corners.
//  Layer 2 "Light": brightness, contrast, warmth, with an Auto button.
import { t } from './i18n';
import { H } from './hicons';
import { esc } from './ui';

export interface PhotoSettings {
  wide: boolean;
  lens: number; // 0..100  barrel-distortion fix
  tilt: number; // -100..100  walls leaning in at the top (+) / bottom (−)
  airy: number; // 0..100  lift shadows + brighten the edges
  light: boolean;
  brightness: number; // -100..100
  contrast: number; // -100..100
  warmth: number; // -100..100
}

export const DEFAULT_SETTINGS: PhotoSettings = { wide: true, lens: 30, tilt: 0, airy: 40, light: true, brightness: 0, contrast: 0, warmth: 0 };
const MAX_W = 2560; // largest size we keep anyway
const PREVIEW_W = 1000;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

// ---------------- image processing ----------------
/** Applies the settings to `src` and returns a new image of the same size. */
export function processImage(src: ImageData, s: PhotoSettings): ImageData {
  const { width: W, height: H } = src;
  const out = new ImageData(W, H);
  const sd = src.data;
  const od = out.data;

  // tone curves (one table per channel)
  const lut = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  const b = s.light ? s.brightness / 100 : 0;
  const c = s.light ? s.contrast / 100 : 0;
  const w = s.light ? s.warmth / 100 : 0;
  const lift = s.wide ? s.airy / 100 : 0;
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    // open up the shadows (strongest in the darkest third, highlights untouched)
    v = v + lift * 0.55 * v * (1 - v) * (1 - v);
    // brightness as a gentle gamma, contrast around the middle
    v = b >= 0 ? Math.pow(v, 1 / (1 + b * 0.8)) : Math.pow(v, 1 - b * 0.8);
    v = (v - 0.5) * (1 + c * 0.6) + 0.5;
    lut[0][i] = clamp(v + w * 0.05, 0, 1) * 255;
    lut[1][i] = clamp(v + w * 0.01, 0, 1) * 255;
    lut[2][i] = clamp(v - w * 0.06, 0, 1) * 255;
  }

  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  const R = Math.hypot(cx, cy);
  const geo = s.wide && (s.lens !== 0 || s.tilt !== 0);
  const a = s.wide ? (s.lens / 100) * 0.12 : 0; // barrel fix strength
  const k = s.wide ? (s.tilt / 100) * 0.22 : 0; // keystone strength
  const zoom = 1 / ((1 + a) * (1 + Math.abs(k))); // stay inside the photo (crops the edges a little)
  const vig = lift * 0.22; // brighten the edges (lenses darken them)

  for (let y = 0; y < H; y++) {
    const yn = (y - cy) / cy; // -1 top … 1 bottom
    const row = 1 + k * yn; // keystone: horizontal scale of this row
    for (let x = 0; x < W; x++) {
      let sx = x;
      let sy = y;
      const dx0 = x - cx;
      const dy0 = y - cy;
      const r2 = (dx0 * dx0 + dy0 * dy0) / (R * R);
      if (geo) {
        // lens: sample further out the further from the centre, then keystone on the result
        const f = (1 + a * r2) * zoom;
        sx = cx + dx0 * f * row;
        sy = cy + dy0 * f;
      }
      let r = 0,
        g = 0,
        bl = 0;
      if (geo) {
        // bilinear sample
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        const xa = clamp(x0, 0, W - 1);
        const xb = clamp(x0 + 1, 0, W - 1);
        const ya = clamp(y0, 0, H - 1);
        const yb = clamp(y0 + 1, 0, H - 1);
        const i00 = (ya * W + xa) * 4;
        const i10 = (ya * W + xb) * 4;
        const i01 = (yb * W + xa) * 4;
        const i11 = (yb * W + xb) * 4;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        r = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
        g = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
        bl = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
      } else {
        const i = (y * W + x) * 4;
        r = sd[i];
        g = sd[i + 1];
        bl = sd[i + 2];
      }
      const m = vig ? 1 + vig * r2 * r2 : 1;
      const o = (y * W + x) * 4;
      od[o] = lut[0][clamp(Math.round(r * m), 0, 255)];
      od[o + 1] = lut[1][clamp(Math.round(g * m), 0, 255)];
      od[o + 2] = lut[2][clamp(Math.round(bl * m), 0, 255)];
      od[o + 3] = 255;
    }
  }
  return out;
}

/** "Auto" light: aims for a bright, neutral photo (from the picture's own histogram). */
export function autoLight(img: ImageData): Pick<PhotoSettings, 'brightness' | 'contrast' | 'warmth'> {
  const d = img.data;
  const hist = new Uint32Array(256);
  let sr = 0,
    sb = 0,
    n = 0;
  for (let i = 0; i < d.length; i += 16) {
    const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    hist[l]++;
    sr += d[i];
    sb += d[i + 2];
    n++;
  }
  const pct = (p: number) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) if ((acc += hist[i]) >= n * p) return i / 255;
    return 1;
  };
  const mid = pct(0.5);
  const spread = pct(0.98) - pct(0.02);
  return {
    brightness: Math.round(clamp((0.55 - mid) * 220, -60, 80)),
    contrast: Math.round(clamp((0.85 - spread) * 120, -30, 60)),
    warmth: Math.round(clamp(((sb - sr) / n / 255) * 400, -50, 50)),
  };
}

// ---------------- screen ----------------
function toImageData(bitmap: ImageBitmap, maxW: number): ImageData {
  const w = Math.min(maxW, bitmap.width);
  const h = Math.round((bitmap.height * w) / bitmap.width);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

let lastSettings: PhotoSettings = { ...DEFAULT_SETTINGS };

/**
 * Shows the edit screen for a chosen photo.
 * Resolves with the edited photo, the original file ("Skip"), or null ("Cancel").
 */
export async function editPhoto(file: File): Promise<Blob | File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    return file; // the browser cannot read it here: upload as is
  }
  const preview = toImageData(bitmap, PREVIEW_W);
  const s: PhotoSettings = { ...lastSettings, tilt: 0, brightness: 0, contrast: 0, warmth: 0 };
  Object.assign(s, s.light ? autoLight(preview) : {});

  const box = document.createElement('div');
  box.className = 'pe';
  const slider = (key: keyof PhotoSettings, label: string, min: number, max: number) =>
    `<label class="pe-slider"><span>${esc(label)}</span><input type="range" min="${min}" max="${max}" value="${s[key]}" data-k="${key}"><b data-v="${key}">${s[key]}</b></label>`;
  box.innerHTML = `
    <div class="pe-card">
      <div class="pe-stage">
        <canvas></canvas>
        <div class="pe-grid" hidden></div>
        <button class="pe-compare" type="button">${H.eye} ${esc(t('Hold to see the original'))}</button>
      </div>
      <div class="pe-panel">
        <h3>${esc(t('Edit photo'))}</h3>
        <section>
          <label class="check pe-layer"><input type="checkbox" data-k="wide" ${s.wide ? 'checked' : ''}> <b>1 · ${esc(t('Look more spacious'))}</b></label>
          <div class="pe-group" data-g="wide">
            ${slider('lens', t('Straight lines (lens fix)'), 0, 100)}
            ${slider('tilt', t('Straighten walls'), -100, 100)}
            ${slider('airy', t('Open up dark corners'), 0, 100)}
            <p class="muted small">${esc(t('Nothing is added to the photo: guests see the real place.'))}</p>
          </div>
        </section>
        <section>
          <label class="check pe-layer"><input type="checkbox" data-k="light" ${s.light ? 'checked' : ''}> <b>2 · ${esc(t('Light'))}</b></label>
          <div class="pe-group" data-g="light">
            ${slider('brightness', t('Brightness'), -100, 100)}
            ${slider('contrast', t('Contrast'), -100, 100)}
            ${slider('warmth', t('Warmth'), -100, 100)}
            <button class="small" type="button" data-auto>${H.magic} ${esc(t('Auto'))}</button>
          </div>
        </section>
        <div class="pe-actions">
          <button type="button" data-cancel>${esc(t('Cancel'))}</button>
          <button type="button" data-skip>${esc(t('Use the original'))}</button>
          <button type="button" class="primary" data-ok>${esc(t('Use this photo'))}</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(box);

  const canvas = box.querySelector('canvas')!;
  canvas.width = preview.width;
  canvas.height = preview.height;
  const ctx = canvas.getContext('2d')!;
  const grid = box.querySelector<HTMLElement>('.pe-grid')!;
  let raf = 0;
  const draw = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => ctx.putImageData(processImage(preview, s), 0, 0));
  };
  const sync = () => {
    box.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => {
      r.value = String(s[r.dataset.k as keyof PhotoSettings]);
      box.querySelector<HTMLElement>(`[data-v="${r.dataset.k}"]`)!.textContent = r.value;
    });
    box.querySelectorAll<HTMLElement>('[data-g]').forEach((g) => g.classList.toggle('off', !s[g.dataset.g as 'wide' | 'light']));
  };
  sync();
  draw();

  box.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => {
    r.oninput = () => {
      (s as any)[r.dataset.k!] = Number(r.value);
      grid.hidden = r.dataset.k !== 'tilt' && r.dataset.k !== 'lens';
      sync();
      draw();
    };
    r.onchange = () => (grid.hidden = true);
  });
  box.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((c) => {
    c.onchange = () => {
      (s as any)[c.dataset.k!] = c.checked;
      sync();
      draw();
    };
  });
  box.querySelector<HTMLElement>('[data-auto]')!.onclick = () => {
    Object.assign(s, autoLight(preview), { light: true });
    box.querySelector<HTMLInputElement>('[data-k="light"]')!.checked = true;
    sync();
    draw();
  };
  const compare = box.querySelector<HTMLElement>('.pe-compare')!;
  const showOriginal = (on: boolean) => {
    cancelAnimationFrame(raf);
    if (on) ctx.putImageData(preview, 0, 0);
    else draw();
  };
  compare.onpointerdown = () => showOriginal(true);
  compare.onpointerup = compare.onpointerleave = compare.onpointercancel = () => showOriginal(false);

  return new Promise((resolve) => {
    const done = (v: Blob | File | null) => {
      box.remove();
      bitmap.close();
      resolve(v);
    };
    box.querySelector<HTMLElement>('[data-cancel]')!.onclick = () => done(null);
    box.querySelector<HTMLElement>('[data-skip]')!.onclick = () => done(file);
    box.querySelector<HTMLElement>('[data-ok]')!.onclick = async () => {
      const btn = box.querySelector<HTMLButtonElement>('[data-ok]')!;
      btn.disabled = true;
      btn.textContent = t('Processing…');
      await new Promise((r) => setTimeout(r, 30)); // let the button update
      lastSettings = { ...s };
      const full = toImageData(bitmap, MAX_W);
      const edited = processImage(full, s);
      const c = document.createElement('canvas');
      c.width = edited.width;
      c.height = edited.height;
      c.getContext('2d')!.putImageData(edited, 0, 0);
      c.toBlob((blob) => done(blob ?? file), 'image/jpeg', 0.92);
    };
  });
}
