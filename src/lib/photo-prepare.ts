// Make a phone photo ready to send: upright, at most 2400 pixels on its longest side, JPEG. A 12 MB camera picture becomes a
// few hundred KB, which matters on a mobile connection. Done in the browser, with no library.
//
// HEIC (an iPhone's own format): Safari can open it, so there it is turned into JPEG here. Most other browsers cannot, and
// nor can FitFlex's server: the person is told at once, when they choose the picture, how to get a JPEG.

export class PhotoError extends Error {
  code: 'heic_not_supported' | 'unsupported_file_type' | 'file_too_large' | 'image_too_small';
  constructor(code: PhotoError['code']) { super(code); this.code = code; }
}
const EDGE = 2400; const KEEP_UNDER = 1_500_000; const MAX_BYTES = 15 * 1024 * 1024; const MIN = { width: 640, height: 400 };
const HEIC = /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/;

async function isHeic(file: File): Promise<boolean> {
  if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return true;
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  return head.slice(4, 8) === 'ftyp' && HEIC.test(head.slice(8, 12));
}

/** → the picture to send. Throws PhotoError with a code that has its own sentence (gd.err.<code>). */
export async function preparePhoto(file: File): Promise<Blob> {
  const heic = await isHeic(file);
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new PhotoError(heic ? 'heic_not_supported' : 'unsupported_file_type'); }
  try {
    if (bitmap.width < MIN.width || bitmap.height < MIN.height) throw new PhotoError('image_too_small');
    const scale = Math.min(1, EDGE / Math.max(bitmap.width, bitmap.height));
    if (!heic && scale === 1 && file.size <= KEEP_UNDER) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.85));
    canvas.width = 0; canvas.height = 0; // give the memory back at once on a small phone
    if (small) return small;
    if (heic) throw new PhotoError('heic_not_supported');
    if (file.size > MAX_BYTES) throw new PhotoError('file_too_large');
    return file;
  } finally { bitmap.close(); }
}
