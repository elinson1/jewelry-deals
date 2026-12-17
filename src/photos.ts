/** The original picture is never uploaded: redrawing it also removes hidden details such as where it was taken. */
const FULL = 2000, SMALL = 400;

export interface ReadyPhoto {
  file: Blob;
  thumb: Blob;
}

export async function preparePhoto(file: File): Promise<ReadyPhoto> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { file: await draw(img, FULL, 0.85), thumb: await draw(img, SMALL, 0.8) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function draw(img: HTMLImageElement, longest: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff'; // transparent pictures would turn black in JPEG
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
  canvas.width = canvas.height = 0; // frees memory on phones
  if (!blob) throw new Error('empty picture');
  return blob;
}

export const photoUrl = (id: string, small = false) => `/api/photos/${id}${small ? '?size=small' : ''}`;
