'use client';

import { auth } from './firebase';
import type { Sector, UnitType } from './domain';

export type PhotoIdentifyMode = 'packaging' | 'scale_label';

export interface IdentifiedProductResult {
  readable: boolean;
  mode?: PhotoIdentifyMode;
  name?: string;
  brand?: string;
  netQuantity?: string;
  sector?: Sector;
  unit?: UnitType;
  isWeighed?: boolean;
  weightKg?: number;
  pricePerKg?: number;
  totalPrice?: number;
  derivedFromTotal?: boolean;
  pluCode?: string;
  confidence?: 'high' | 'medium' | 'low';
  notes?: string;
}

export interface CompressedPhoto {
  mimeType: 'image/jpeg';
  base64: string;
  previewUrl: string;
}

const PACKAGING_MAX_DIMENSION = 768;
const SCALE_LABEL_MAX_DIMENSION = 960;
const JPEG_QUALITY = 0.75;
const MAX_OUTPUT_BASE64 = 3_800_000;

function encodeCanvasToJpeg(canvas: HTMLCanvasElement, quality: number): CompressedPhoto {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
  if (!base64 || base64.length > MAX_OUTPUT_BASE64) {
    throw new Error('A foto ficou grande demais. Tente aproximar o item ou reduzir a resolução.');
  }
  return {
    mimeType: 'image/jpeg',
    base64,
    previewUrl: dataUrl,
  };
}

function drawScaled(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number
): CompressedPhoto {
  if (!srcWidth || !srcHeight) {
    throw new Error('Não foi possível ler as dimensões da imagem.');
  }
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível preparar a imagem para envio.');
  }
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  return encodeCanvasToJpeg(canvas, JPEG_QUALITY);
}

export async function compressImageFile(
  file: File,
  mode: PhotoIdentifyMode = 'packaging'
): Promise<CompressedPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  const maxDim = mode === 'scale_label' ? SCALE_LABEL_MAX_DIMENSION : PACKAGING_MAX_DIMENSION;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível abrir a foto selecionada.'));
      el.src = objectUrl;
    });
    return drawScaled(img, img.naturalWidth, img.naturalHeight, maxDim);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrame(
  videoEl: HTMLVideoElement,
  mode: PhotoIdentifyMode = 'packaging'
): CompressedPhoto {
  if (!videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error('A câmera ainda está carregando. Aguarde um instante e tente novamente.');
  }
  const maxDim = mode === 'scale_label' ? SCALE_LABEL_MAX_DIMENSION : PACKAGING_MAX_DIMENSION;
  return drawScaled(videoEl, videoEl.videoWidth, videoEl.videoHeight, maxDim);
}

export async function identifyProductFromImage(params: {
  mode: PhotoIdentifyMode;
  photo: CompressedPhoto;
  barcode?: string;
}): Promise<IdentifiedProductResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login novamente para identificar produtos pela foto.');
  }
  const idToken = await user.getIdToken();

  const res = await fetch('/api/identify-product', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      mode: params.mode,
      mimeType: params.photo.mimeType,
      imageBase64: params.photo.base64,
      barcode: params.barcode,
    }),
  });

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errMsg =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? String((payload as { error?: unknown }).error ?? '')
        : '';
    throw new Error(errMsg || 'Não foi possível analisar a foto agora. Tente novamente.');
  }

  return payload as IdentifiedProductResult;
}
