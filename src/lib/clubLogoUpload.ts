import { supabase } from './supabase';
import { clubImageFileType } from '../utils/clubImages';

const BUCKET = 'club-logos';

export function clubLogoUrl(path?: string | null): string {
  return path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : '';
}

export async function uploadClubLogo(file: File): Promise<string> {
  const extension = clubImageFileType(file);
  const path = `${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type.toLowerCase(), cacheControl: '31536000', upsert: false,
  });
  if (error) throw new Error('No se pudo subir la imagen del club. ' + error.message);
  return path;
}
