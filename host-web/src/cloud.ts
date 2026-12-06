// Everything that talks to Supabase (login, properties, 360 photo uploads).
import { createClient, type Session } from '@supabase/supabase-js';
import type { Property } from '../../shared/types';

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

export async function fetchStay(code: string): Promise<Property | null> {
  const { data, error } = await sb().rpc('get_stay', { p_code: code });
  if (error) throw error;
  return (data as Property) ?? null;
}

function friendly(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('This guest code is already used. Choose another one.');
  if (error.code === '23514') return new Error('Guest code: 3–20 letters or digits.');
  return new Error(error.message);
}

// ---------------- 360 photos ----------------
const MAX_WIDTH = 8192; // larger panoramas fail on many phones' GPUs

/** Downscale very large panoramas and re-encode as JPEG. Returns the original file if small enough. */
async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  if (width <= MAX_WIDTH && file.type === 'image/jpeg') {
    bitmap.close();
    return { blob: file, width, height };
  }
  const scale = Math.min(1, MAX_WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process the image.'))), 'image/jpeg', 0.88),
  );
  return { blob, width: canvas.width, height: canvas.height };
}

/** Uploads a 360 photo and returns its public URL. */
export async function uploadPanorama(file: File, propertyId: string): Promise<{ url: string; warning?: string }> {
  const client = sb();
  const user = (await client.auth.getUser()).data.user;
  if (!user) throw new Error('Please sign in again.');
  const { blob, width, height } = await prepareImage(file);
  const ratio = width / height;
  const warning =
    Math.abs(ratio - 2) > 0.05
      ? `This photo is ${width}×${height}. A 360° photo should be twice as wide as it is tall (equirectangular), so it may look distorted.`
      : undefined;
  const path = `${user.id}/${propertyId}/${crypto.randomUUID()}.jpg`;
  const { error } = await client.storage.from('panoramas').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return { url: client.storage.from('panoramas').getPublicUrl(path).data.publicUrl, warning };
}
