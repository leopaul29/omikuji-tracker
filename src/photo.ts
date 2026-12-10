const MAX_SIDE = 1600;

/** Downscale to MAX_SIDE px and re-encode as JPEG, honouring EXIF orientation. */
export async function compressPhoto(file: Blob): Promise<Blob> {
  // Fallback for engines that reject the option; they still decode the photo.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Photo encoding failed'))), 'image/jpeg', 0.85),
  );
}
