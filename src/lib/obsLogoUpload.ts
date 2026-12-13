import { supabase } from './supabase';
import { OBS_LOGO_BUCKET, OBS_LOGO_MAX_BYTES, obsLogoFilename, obsUploadedLogoChoice, obsUploadedLogoName, obsUploadedLogoPath } from '../utils/obsEntry';
export const obsUploadImageTypes=['image/png','image/jpeg','image/webp'];
async function safeLogoPng(file:File) {
  if (!obsUploadImageTypes.includes(file.type)||file.size>10*1024*1024) throw new Error('Elegí un PNG, JPG o WebP de hasta 10 MB.');
  let bitmap:ImageBitmap;
  try {bitmap=await createImageBitmap(file);} catch {throw new Error('No se pudo abrir la imagen. Elegí otro archivo.');}
  const factor=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*factor));
  canvas.height=Math.max(1,Math.round(bitmap.height*factor));
  const ctx=canvas.getContext('2d');
  if(!ctx){bitmap.close();throw new Error('No se pudo preparar el logo.');}
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob||blob.size>OBS_LOGO_MAX_BYTES) throw new Error('No se pudo preparar el logo. Probá con una imagen más chica.');
  return blob;
}
export async function uploadObsEventLogo(eventId:string,file:File) {
  const png=await safeLogoPng(file);
  const filename=obsLogoFilename(file.name,crypto.randomUUID());
  const id=obsUploadedLogoChoice(filename);
  const path=obsUploadedLogoPath(eventId,id);
  if(!path)throw new Error('No se pudo identificar el concurso.');
  const {error}=await supabase.storage.from(OBS_LOGO_BUCKET).upload(path,png,{contentType:'image/png',cacheControl:'3600',upsert:false});
  if(error)throw new Error('No se pudo adjuntar el logo. Revisá que tengas acceso al concurso e intentá de nuevo.');
  return {id,name:obsUploadedLogoName(filename)};
}
