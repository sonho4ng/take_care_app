// Everything that talks to Supabase (login, properties, 360 photo uploads).
import { createClient, type Session } from '@supabase/supabase-js';
import type { Img, Property } from '../../shared/types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const cloudConfigured = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = cloudConfigured
  ? createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

function sb() {
  if (!supabase) throw new Error('Supabase is not configured (see README).');
  return supabase;
}

// ---------------- auth ----------------
export async function getSession(): Promise<Session | null> {
  return supabase ? (await supabase.auth.getSession()).data.session : null;
}
export function onAuthChange(cb: (event: string, session: Session | null) => void) {
  supabase?.auth.onAuthStateChange((event, session) => cb(event, session));
}
export async function signIn(email: string, password: string) {
  const { error } = await sb().auth.signInWithPassword({ email, password });
  if (error) throw error;
}
/** Returns true when the account still needs email confirmation. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const { data, error } = await sb().auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw error;
  return !data.session;
}
export async function sendPasswordReset(email: string) {
  const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
  if (error) throw error;
}
export async function setNewPassword(password: string) {
  const { error } = await sb().auth.updateUser({ password });
  if (error) throw error;
}
export async function signOut() {
  await sb().auth.signOut();
}

// ---------------- properties ----------------
export interface PropertyRow {
  id: string;
  code: string;
  data: Property;
  updated_at: string;
}

export async function listProperties(): Promise<PropertyRow[]> {
  const { data, error } = await sb()
    .from('properties')
    .select('id, code, data, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data as PropertyRow[];
}

export async function getProperty(id: string): Promise<PropertyRow> {
  const { data, error } = await sb().from('properties').select('id, code, data, updated_at').eq('id', id).single();
  if (error) throw error;
  return data as PropertyRow;
}

export async function codeAvailable(code: string, exceptId?: string): Promise<boolean> {
  const { data, error } = await sb().rpc('code_available', { p_code: code, p_except: exceptId ?? null });
  if (error) throw error;
  return !!data;
}

export async function createProperty(p: Property): Promise<PropertyRow> {
  const { data, error } = await sb()
    .from('properties')
    .insert({ code: p.code, data: p })
    .select('id, code, data, updated_at')
    .single();
  if (error) throw friendly(error);
  return data as PropertyRow;
}

export class ConflictError extends Error {}

/**
 * Saves only if nobody saved in between (from the app or another tab);
 * otherwise throws ConflictError so the editor can reload.
 */
export async function saveProperty(row: PropertyRow, p: Property): Promise<PropertyRow> {
  const { data, error } = await sb()
    .from('properties')
    .update({ code: p.code, data: p })
    .eq('id', row.id)
    .eq('updated_at', row.updated_at)
    .select('id, code, data, updated_at');
  if (error) throw friendly(error);
  if (!data.length) throw new ConflictError('This stay was changed on another device.');
  return data[0] as PropertyRow;
}

export async function deleteProperty(id: string) {
  const { error } = await sb().from('properties').delete().eq('id', id);
  if (error) throw error;
}

/** Raw stay data for guests (normalize it before use), or null if the code does not exist. */
export async function fetchStay(code: string): Promise<unknown> {
  const { data, error } = await sb().rpc('get_stay', { p_code: code });
  if (error) throw error;
  return data ?? null;
}

function friendly(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('This guest code is already used. Choose another one.');
  if (error.code === '23514') return new Error('Guest code: 3–20 letters or digits.');
  return new Error(error.message);
}

// ---------------- photos & video ----------------
const BUCKET = 'media';
const YEAR = '31536000'; // file names never change, so browsers/CDN may keep them for a year
const SIZES = [320, 1280, 2560]; // thumb, medium (phones), full (zoom)

async function userId(): Promise<string> {
  const user = (await sb().auth.getUser()).data.user;
  if (!user) throw new Error('Please sign in again.');
  return user.id;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** WebP if this browser can make it (smaller), else JPEG. */
async function encode(canvas: HTMLCanvasElement): Promise<{ blob: Blob; ext: string; type: string }> {
  const webp = await canvasBlob(canvas, 'image/webp', 0.82);
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp', type: 'image/webp' };
  const jpg = await canvasBlob(canvas, 'image/jpeg', 0.85);
  if (!jpg) throw new Error('Could not process the image.');
  return { blob: jpg, ext: 'jpg', type: 'image/jpeg' };
}

async function upload(path: string, blob: Blob, contentType: string): Promise<string> {
  const { error } = await sb().storage.from(BUCKET).upload(path, blob, { contentType, cacheControl: YEAR, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new Error('Storage is not set up: run supabase/migrations/20261207000000_v2_media.sql in Supabase.');
    throw error;
  }
  return sb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Makes 3 sizes of a photo in the browser (no server work) and uploads them. */
export async function uploadPhoto(file: File | Blob, propertyId: string): Promise<Img> {
  const uid = await userId();
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const { width, height } = bitmap;
  const base = `${uid}/${propertyId}/${crypto.randomUUID()}`;
  const src: Img['src'] = [];
  // e.g. 4000 px wide → 320, 1280, 2560; 1000 px wide → 320, 1000
  const widths = [...new Set(SIZES.map((s) => Math.min(s, width)))];
  for (const w of widths) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = Math.round((height * w) / width);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { blob, ext, type } = await encode(canvas);
    src.push({ w, url: await upload(`${base}-${w}.${ext}`, blob, type) });
  }
  bitmap.close();
  const full = src[src.length - 1].w;
  return { w: full, h: Math.round((height * full) / width), src };
}

export const MAX_VIDEO_MB = 50;

/** Uploads the way-in video and a poster frame. */
export async function uploadVideo(file: File, propertyId: string): Promise<{ url: string; poster?: string }> {
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`The video is larger than ${MAX_VIDEO_MB} MB. Please shorten or compress it, or use a YouTube link.`);
  const uid = await userId();
  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
  const url = await upload(`${uid}/${propertyId}/${crypto.randomUUID()}.${ext}`, file, file.type || 'video/mp4');
  let poster: string | undefined;
  try {
    const frame = await videoFrame(file);
    if (frame) poster = (await uploadPhoto(frame, propertyId)).src[0].url;
  } catch {
    // poster is optional
  }
  return { url, poster };
}

/** First frame (at ~1s) of a video, as an image. */
function videoFrame(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = URL.createObjectURL(file);
    const done = (b: Blob | null) => {
      URL.revokeObjectURL(v.src);
      resolve(b);
    };
    v.onloadeddata = () => (v.currentTime = Math.min(1, v.duration / 2 || 0));
    v.onseeked = () => {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      c.toBlob(done, 'image/jpeg', 0.85);
    };
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
  });
}
