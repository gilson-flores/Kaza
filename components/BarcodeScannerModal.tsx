'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  X,
  Keyboard,
  AlertTriangle,
  Loader2,
  Flashlight,
  FlashlightOff,
  ZoomIn,
  ImagePlus,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { cleanBarcodeDigits, parseScannedBarcode, type ParsedBarcode } from '@/lib/barcode';

interface BarcodeScannerModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onDetected: (parsed: ParsedBarcode) => void;
}

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

type ExtendedTrackCapabilities = MediaTrackCapabilities & {
  focusMode?: string[];
  torch?: boolean;
  zoom?: { min: number; max: number; step?: number };
};

type ExtendedTrackConstraintSet = MediaTrackConstraintSet & {
  focusMode?: string;
  torch?: boolean;
  zoom?: number;
};

const RETAIL_NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

function createRetailZxingReader(tryHarder = false): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
  ]);
  if (tryHarder) {
    hints.set(DecodeHintType.TRY_HARDER, true);
  }
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 100,
  });
}

async function getNativeBarcodeDetector(): Promise<NativeBarcodeDetector | null> {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
    .BarcodeDetector;
  if (!ctor) return null;
  try {
    if (typeof ctor.getSupportedFormats === 'function') {
      const supported = await ctor.getSupportedFormats();
      const matched = RETAIL_NATIVE_FORMATS.filter((f) => supported.includes(f));
      if (!matched.includes('ean_13')) return null;
      return new ctor({ formats: matched });
    }
    return new ctor({ formats: RETAIL_NATIVE_FORMATS });
  } catch {
    return null;
  }
}

function getLiveVideoTrack(stream: MediaStream | null): MediaStreamTrack | null {
  if (!stream) return null;
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState !== 'live') return null;
  return track;
}

function BarcodeScannerInner({
  title = 'Escanear Código de Barras',
  onClose,
  onDetected,
}: Omit<BarcodeScannerModalProps, 'open'>) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const rafTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);
  const torchOnRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onDetectedRef = useRef(onDetected);

  useEffect(() => {
    onCloseRef.current = onClose;
    onDetectedRef.current = onDetected;
  });

  const [cameraState, setCameraState] = useState<'loading' | 'active' | 'error'>('loading');
  const [cameraError, setCameraError] = useState('');
  const [engineLabel, setEngineLabel] = useState<'native' | 'zxing' | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [manualRaw, setManualRaw] = useState('');
  const [manualError, setManualError] = useState('');

  const stopScanner = () => {
    if (rafTimerRef.current !== null) {
      window.clearTimeout(rafTimerRef.current);
      rafTimerRef.current = null;
    }

    const controls = controlsRef.current;
    controlsRef.current = null;
    if (controls) {
      try {
        controls.stop();
      } catch {
        // Ignore teardown errors if decoder already stopped.
      }
    }

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      const videoTrack = getLiveVideoTrack(stream);
      if (videoTrack && torchOnRef.current) {
        torchOnRef.current = false;
        try {
          void videoTrack.applyConstraints({
            advanced: [{ torch: false } as ExtendedTrackConstraintSet],
          });
        } catch {
          // Never throw if track transitions state during teardown.
        }
      }
      for (const track of stream.getTracks()) {
        try {
          if (track.readyState !== 'ended') {
            track.stop();
          }
        } catch {
          // Ignore track stop errors if already ended by the OS/browser.
        }
      }
    }

    const videoEl = videoRef.current;
    if (videoEl && videoEl.srcObject) {
      try {
        videoEl.pause();
      } catch {
        // Ignore pause errors during teardown.
      }
      videoEl.srcObject = null;
    }
  };

  useEffect(() => {
    let active = true;

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!active) return;
        setCameraState('error');
        setCameraError(
          'Câmera não disponível neste navegador. Use "Foto do código" ou digite manualmente abaixo.'
        );
        return;
      }

      const videoEl = videoRef.current;
      if (!videoEl) return;

      let localStream: MediaStream | null = null;
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (!active) {
          localStream.getTracks().forEach((t) => {
            if (t.readyState !== 'ended') t.stop();
          });
          return;
        }

        streamRef.current = localStream;
        videoEl.srcObject = localStream;
        await videoEl.play();

        // Inspect hardware camera capabilities for continuous focus, torch, and zoom.
        const track = getLiveVideoTrack(localStream);
        if (track && typeof track.getCapabilities === 'function') {
          try {
            const caps = track.getCapabilities() as ExtendedTrackCapabilities;
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              await track.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as ExtendedTrackConstraintSet],
              });
            }
            if (caps.torch && active) {
              setTorchSupported(true);
            }
            if (caps.zoom && caps.zoom.max > caps.zoom.min && active) {
              setZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
            }
          } catch {
            // Optional hardware hints — never block scanning if device rejects them.
          }
        }

        const nativeDetector = await getNativeBarcodeDetector();
        if (!active) return;

        if (nativeDetector) {
          setEngineLabel('native');
          setCameraState('active');
          let scanningFrame = false;

          const tick = async () => {
            if (!active || handledRef.current) return;
            if (!scanningFrame && videoEl.readyState >= 2) {
              scanningFrame = true;
              try {
                const hits = await nativeDetector.detect(videoEl);
                for (const hit of hits) {
                  const parsed = hit.rawValue ? parseScannedBarcode(hit.rawValue) : null;
                  if (parsed && !handledRef.current && active) {
                    handledRef.current = true;
                    stopScanner();
                    onDetectedRef.current(parsed);
                    onCloseRef.current();
                    return;
                  }
                }
              } catch {
                // Skip transient frame errors cleanly.
              } finally {
                scanningFrame = false;
              }
            }
            if (active && !handledRef.current) {
              rafTimerRef.current = window.setTimeout(() => void tick(), 90);
            }
          };

          void tick();
          return;
        }

        // Fallback: restricted @zxing/browser reader (retail formats only, much faster than full MultiFormat).
        const reader = createRetailZxingReader(false);
        setEngineLabel('zxing');
        // Bypass decodeFromConstraints/decodeFromStream: @zxing/browser calls
        // track.applyConstraints({ torch: false }) AFTER stopping the track on mobile
        // devices with flash, causing "The associated Track is in an invalid state".
        const controls = await reader.decodeFromVideoElement(videoEl, (result) => {
          if (!result || handledRef.current || !active) return;
          const parsed = parseScannedBarcode(result.getText());
          if (!parsed) return;
          handledRef.current = true;
          stopScanner();
          onDetectedRef.current(parsed);
          onCloseRef.current();
        });

        if (!active) {
          try {
            controls.stop();
          } catch {
            // Ignore teardown errors.
          }
          stopScanner();
          return;
        }
        controlsRef.current = controls;
        setCameraState('active');
      } catch (err) {
        if (localStream && !active) {
          localStream.getTracks().forEach((t) => {
            if (t.readyState !== 'ended') t.stop();
          });
          return;
        }
        stopScanner();
        if (!active) return;
        setCameraState('error');
        const name = err instanceof Error ? err.name : '';
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          msg.includes('permission') ||
          msg.includes('denied')
        ) {
          setCameraError(
            'Permissão da câmera negada (ou bloqueada pelo frame). Use "Foto do código" ou digite abaixo.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Nenhuma câmera encontrada neste dispositivo. Digite o código de barras manualmente abaixo.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            'A câmera está em uso por outro app. Use "Foto do código" ou feche o outro app.'
          );
        } else {
          setCameraError(
            'Não foi possível abrir a câmera agora. Use "Foto do código" ou digite o código abaixo.'
          );
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      stopScanner();
    };
  }, []);

  const handleToggleTorch = async () => {
    const track = getLiveVideoTrack(streamRef.current);
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as ExtendedTrackConstraintSet],
      });
      torchOnRef.current = next;
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleSetZoom = async (target: number) => {
    const track = getLiveVideoTrack(streamRef.current);
    if (!track || !zoomRange) return;
    const clamped = Math.max(zoomRange.min, Math.min(target, zoomRange.max));
    try {
      await track.applyConstraints({
        advanced: [{ zoom: clamped } as ExtendedTrackConstraintSet],
      });
      setZoomLevel(clamped);
    } catch {
      // Ignore unsupported zoom steps cleanly.
    }
  };

  const handleTapFocus = async () => {
    const track = getLiveVideoTrack(streamRef.current);
    if (!track || typeof track.getCapabilities !== 'function') return;
    try {
      const caps = track.getCapabilities() as ExtendedTrackCapabilities;
      if (Array.isArray(caps.focusMode)) {
        const mode = caps.focusMode.includes('single-shot')
          ? 'single-shot'
          : caps.focusMode.includes('continuous')
            ? 'continuous'
            : null;
        if (mode) {
          await track.applyConstraints({
            advanced: [{ focusMode: mode } as ExtendedTrackConstraintSet],
          });
        }
      }
    } catch {
      // Ignore devices that lock focus control.
    }
  };

  const handleBarcodeFromPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setDecodingPhoto(true);
    setPhotoError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Não foi possível abrir a foto.'));
        el.src = objectUrl;
      });

      const nativeDetector = await getNativeBarcodeDetector();
      if (nativeDetector) {
        const hits = await nativeDetector.detect(img);
        for (const hit of hits) {
          const parsed = hit.rawValue ? parseScannedBarcode(hit.rawValue) : null;
          if (parsed) {
            stopScanner();
            onDetectedRef.current(parsed);
            onCloseRef.current();
            return;
          }
        }
      }

      const zxingHard = createRetailZxingReader(true);
      const res = await zxingHard.decodeFromImageElement(img);
      const parsed = parseScannedBarcode(res.getText());
      if (parsed) {
        stopScanner();
        onDetectedRef.current(parsed);
        onCloseRef.current();
        return;
      }
      setPhotoError('Nenhum código de barras nítido encontrado na foto. Tente aproximar com boa luz.');
    } catch {
      setPhotoError(
        'Não foi possível ler o código na foto. Evite reflexo e deixe as barras bem nítidas.'
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDecodingPhoto(false);
    }
  };

  const handleClose = () => {
    stopScanner();
    onCloseRef.current();
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseScannedBarcode(manualRaw);
    if (!parsed) {
      setManualError('Digite de 4 a 20 números (EAN-8, EAN-13, UPC ou PLU).');
      return;
    }
    stopScanner();
    onDetectedRef.current(parsed);
    onCloseRef.current();
  };

  const zoomOptions = zoomRange
    ? [1, 1.5, 2].filter((z) => z >= zoomRange.min && z <= zoomRange.max)
    : [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-dark-scrim/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={handleClose}
    >
      <motion.div
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-5 flex flex-col gap-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-5 h-5 text-emerald-accent shrink-0" strokeWidth={1.75} />
            <h2 className="font-headline text-base font-bold text-dark-on-surface truncate">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar leitor"
            className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera viewport (tap to refocus) */}
        <div
          onClick={() => {
            if (cameraState === 'active') void handleTapFocus();
          }}
          className="relative rounded-2xl overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant/40 aspect-[4/3] flex items-center justify-center cursor-pointer"
        >
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />

          {cameraState === 'active' && (
            <>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-4/5 h-28 rounded-xl border-2 border-emerald-accent/85 shadow-[0_0_0_9999px_rgba(6,14,32,0.45)]" />
              </div>

              {/* Camera controls overlay */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2"
              >
                {zoomOptions.length > 1 ? (
                  <div className="flex items-center gap-1 p-1 rounded-full bg-dark-scrim/70 backdrop-blur-sm">
                    <ZoomIn className="w-3.5 h-3.5 text-dark-on-surface-variant ml-1.5 mr-0.5" />
                    {zoomOptions.map((z) => {
                      const activeZoom = Math.abs(zoomLevel - z) < 0.15;
                      return (
                        <button
                          key={z}
                          type="button"
                          onClick={() => void handleSetZoom(z)}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold transition-colors ${
                            activeZoom
                              ? 'bg-emerald-accent text-dark-on-primary'
                              : 'text-dark-on-surface hover:bg-white/10'
                          }`}
                        >
                          {z}×
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-dark-scrim/65 text-[10px] text-dark-on-surface-variant backdrop-blur-sm">
                    {engineLabel === 'native' ? 'Leitor nativo rápido' : 'Toque para focar'}
                  </span>
                )}

                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    aria-label={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                      torchOn
                        ? 'bg-amber-alert text-dark-on-primary'
                        : 'bg-dark-scrim/70 text-dark-on-surface hover:bg-dark-scrim'
                    }`}
                  >
                    {torchOn ? (
                      <FlashlightOff className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <Flashlight className="w-4 h-4" strokeWidth={1.75} />
                    )}
                  </button>
                )}
              </div>
            </>
          )}

          {cameraState === 'loading' && (
            <div className="absolute inset-0 bg-dark-surface-container-lowest/90 flex flex-col items-center justify-center gap-2 text-dark-on-surface-variant text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-accent" />
              <span>Abrindo câmera em alta definição...</span>
            </div>
          )}

          {cameraState === 'error' && (
            <div className="absolute inset-0 bg-dark-surface-container-lowest/95 p-5 flex flex-col items-center justify-center text-center gap-2.5">
              <AlertTriangle className="w-6 h-6 text-amber-alert" strokeWidth={1.75} />
              <p className="text-xs text-dark-on-surface-variant leading-relaxed">{cameraError}</p>
            </div>
          )}
        </div>

        {/* Native camera photo fallback (best autofocus/macro for tiny barcodes) */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleBarcodeFromPhoto(e)}
          className="hidden"
        />
        <button
          type="button"
          disabled={decodingPhoto}
          onClick={() => fileInputRef.current?.click()}
          className="w-full min-h-[42px] px-4 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 hover:border-emerald-accent text-dark-on-surface text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
        >
          {decodingPhoto ? (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-accent" />
          ) : (
            <ImagePlus className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
          )}
          <span>
            {decodingPhoto ? 'Lendo código da foto...' : 'Não focou? Fotografar código (macro)'}
          </span>
        </button>

        {photoError && (
          <p role="alert" className="text-xs text-amber-alert leading-snug">
            {photoError}
          </p>
        )}

        <p className="text-[11px] text-dark-on-surface-variant leading-relaxed">
          Para embalagens pequenas, <strong>afaste ~15–20 cm</strong> e ative o <strong>zoom 2×</strong>{' '}
          ou toque em <strong>Fotografar código</strong>. Etiquetas iniciadas em <strong>2</strong>{' '}
          identificam PLU e peso sem assumir preço.
        </p>

        {/* Manual fallback */}
        <form
          onSubmit={handleManualSubmit}
          className="flex flex-col gap-2 pt-1 border-t border-dark-outline-variant/30"
        >
          <label className="flex items-center gap-1.5 text-xs font-semibold text-dark-on-surface-variant">
            <Keyboard className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Ou digite o código manualmente</span>
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              placeholder="Ex.: 7891000100103"
              value={manualRaw}
              onChange={(e) => {
                setManualRaw(cleanBarcodeDigits(e.target.value));
                setManualError('');
              }}
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-sm text-dark-on-surface placeholder:text-dark-outline tabular-nums focus:outline-none focus:border-emerald-accent"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary whitespace-nowrap"
            >
              Usar código
            </button>
          </div>
          {manualError && (
            <p role="alert" className="text-xs text-coral-expense">
              {manualError}
            </p>
          )}
        </form>
      </motion.div>
    </motion.div>
  );
}

export function BarcodeScannerModal(props: BarcodeScannerModalProps) {
  return (
    <AnimatePresence>
      {props.open && (
        <BarcodeScannerInner
          key="scanner-open"
          title={props.title}
          onClose={props.onClose}
          onDetected={props.onDetected}
        />
      )}
    </AnimatePresence>
  );
}
