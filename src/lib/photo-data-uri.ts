// A photo picked in the browser, as the server stores partner photos: a JPEG data URI (media-src.mjs accepts
// data:image/(png|jpeg|webp) of at most 1.4 MB decoded and 2048 px a side; the apps and the portal send ≤ 1280 px).

export const PHOTO_MAX_SIDE = 1280;
/** The server's cap for one photo, decoded. */
export const PHOTO_MAX_BYTES = 1_400_000;
/**
 * The cap for a photo that travels with others in one request: the request body is limited to 2 MB by default
 * (BFAST_BODY_LIMIT), so two product photos must each stay well under half of it once base64-encoded.
 */
export const PHOTO_SHARED_MAX_BYTES = 600_000;

export type PhotoResult = { src: string } | { problem: 'bad' | 'tooBig' };

/** Decoded size of a base64 data URI, in bytes. */
export const dataUriBytes = (src: string) => Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4);

/** A picked file as a JPEG data URI no larger than `maxBytes`, or the reason it cannot be used. */
export async function fileToPhoto(file: File, maxBytes: number = PHOTO_MAX_BYTES): Promise<PhotoResult> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return { problem: 'bad' };
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el); el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    for (const [side, quality] of [[PHOTO_MAX_SIDE, 0.85], [960, 0.8], [640, 0.75], [480, 0.7]] as const) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return { problem: 'bad' };
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); // a transparent PNG gets a white ground
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL('image/jpeg', quality);
      if (src.startsWith('data:image/jpeg;base64,') && dataUriBytes(src) <= maxBytes) return { src };
    }
    return { problem: 'tooBig' };
  } catch {
    return { problem: 'bad' };
  } finally { URL.revokeObjectURL(url); }
}
