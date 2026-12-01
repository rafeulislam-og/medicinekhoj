import { supabase } from './supabase';
import { safeExt, sniffType } from './files';

export const BUCKET = 'prescriptions';

function client() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.');
  }
  return supabase;
}

/** Uploads to the private 'prescriptions' bucket under <uid>/<random>.<ext>. */
export async function uploadPrivate(file: File, uid: string): Promise<string> {
  const sb = client();
  const type = sniffType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) ?? file.type;
  const path = `${uid}/${crypto.randomUUID()}.${safeExt(type)}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: type, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return path;
}

export async function signedUrl(path: string, seconds = 120): Promise<string> {
  const { data, error } = await client().storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function signedDownloadUrl(path: string, filename?: string, seconds = 120): Promise<string> {
  const { data, error } = await client()
    .storage.from(BUCKET)
    .createSignedUrl(path, seconds, { download: filename ?? true });
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function removeFile(path: string) {
  const { error } = await client().storage.from(BUCKET).remove([path]);
  if (error) throw new Error(error.message);
}

export const CABINET_BUCKET = 'medicine_photos';

/** Uploads a personal medicine cabinet package photo to `<uid>/<uuid>.<ext>`. */
export async function uploadCabinetPhoto(file: File, uid: string): Promise<string> {
  const sb = client();
  const type = sniffType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) ?? file.type;
  const path = `${uid}/${crypto.randomUUID()}.${safeExt(type)}`;
  const { error } = await sb.storage.from(CABINET_BUCKET).upload(path, file, { contentType: type, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

export async function signedCabinetPhotoUrl(path: string, seconds = 120): Promise<string> {
  const { data, error } = await client().storage.from(CABINET_BUCKET).createSignedUrl(path, seconds);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function removeCabinetPhoto(path: string) {
  const { error } = await client().storage.from(CABINET_BUCKET).remove([path]);
  if (error) throw new Error(error.message);
}

export const LEAFLET_BUCKET = 'leaflet_documents';

/** Uploads a medicine leaflet image or PDF to the private `<uid>/<uuid>.<ext>` folder. */
export async function uploadLeafletDocument(file: File, uid: string): Promise<{ path: string; mime: string }> {
  const sb = client();
  const mime = sniffType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) ?? file.type;
  const path = `${uid}/${crypto.randomUUID()}.${safeExt(mime)}`;
  const { error } = await sb.storage.from(LEAFLET_BUCKET).upload(path, file, { contentType: mime, upsert: false });
  if (error) throw new Error(`Document upload failed: ${error.message}`);
  return { path, mime };
}

export async function signedLeafletDocumentUrl(path: string, seconds = 120): Promise<string> {
  const { data, error } = await client().storage.from(LEAFLET_BUCKET).createSignedUrl(path, seconds);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function signedLeafletDownloadUrl(path: string, filename?: string, seconds = 120): Promise<string> {
  const { data, error } = await client()
    .storage.from(LEAFLET_BUCKET)
    .createSignedUrl(path, seconds, { download: filename ?? true });
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export async function removeLeafletDocument(path: string) {
  const { error } = await client().storage.from(LEAFLET_BUCKET).remove([path]);
  if (error) throw new Error(error.message);
}
