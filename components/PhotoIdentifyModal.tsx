'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  X,
  Upload,
  Loader2,
  AlertTriangle,
  RotateCcw,
  Check,
  Package,
  Scale,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  formatBRL,
  SECTORS,
  UNITS,
  type Sector,
  type UnitType,
} from '@/lib/domain';
import {
  captureVideoFrame,
  compressImageFile,
  identifyProductFromImage,
  type CompressedPhoto,
  type IdentifiedProductResult,
  type PhotoIdentifyMode,
} from '@/lib/imageIdentify';
import { cleanBarcodeDigits } from '@/lib/barcode';

export interface AppliedPhotoProduct {
  mode: PhotoIdentifyMode;
  name: string;
  sector: Sector;
  unit: UnitType;
  isWeighed: boolean;
  weightKg?: number;
  pricePerKg?: number;
  totalPrice?: number;
  pluCode?: string;
}

interface PhotoIdentifyModalProps {
  open: boolean;
  initialMode?: PhotoIdentifyMode;
  barcodeHint?: string;
  onClose: () => void;
  onApply: (data: AppliedPhotoProduct) => void;
}

function PhotoIdentifyInner({
  initialMode = 'packaging',
  barcodeHint,
  onClose,
  onApply,
}: Omit<PhotoIdentifyModalProps, 'open'>) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const [mode, setMode] = useState<PhotoIdentifyMode>(initialMode);
  const [stage, setStage] = useState<'idle' | 'camera' | 'analyzing' | 'review'>('idle');
  const [cameraError, setCameraError] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null);
  const [result, setResult] = useState<IdentifiedProductResult | null>(null);

  // Editable review state — user always confirms before applying to form.
  const [editName, setEditName] = useState('');
  const [editSector, setEditSector] = useState<Sector>('Mercearia Básica');
  const [editUnit, setEditUnit] = useState<UnitType>('Unidade');
  const [editIsWeighed, setEditIsWeighed] = useState(false);
  const [editWeightRaw, setEditWeightRaw] = useState('');
  const [editPricePerKgRaw, setEditPricePerKgRaw] = useState('');
  const [editTotalRaw, setEditTotalRaw] = useState('');
  const [editPlu, setEditPlu] = useState('');

  const stopCamera = () => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          if (track.readyState !== 'ended') {
            track.stop();
          }
        } catch {
          // Ignore stop errors if track already ended by OS/browser.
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
    return () => {
      stopCamera();
    };
  }, []);

  const handleClose = () => {
    stopCamera();
    onCloseRef.current();
  };

  const startLiveCamera = async () => {
    setCameraError('');
    setErrorMsg('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Câmera direta indisponível neste navegador. Use o botão "Tirar foto / Galeria".'
      );
      return;
    }

    stopCamera();
    setStage('camera');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      const videoEl = videoRef.current;
      if (!videoEl) {
        stopCamera();
        setStage('idle');
        return;
      }
      videoEl.srcObject = stream;
      await videoEl.play();
    } catch (err) {
      stopCamera();
      setStage('idle');
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Permissão da câmera negada. Libere o acesso ou use "Tirar foto / Galeria".'
        );
      } else {
        setCameraError(
          'Não foi possível abrir a câmera ao vivo. Use "Tirar foto / Galeria" abaixo.'
        );
      }
    }
  };

  const analyzePhoto = async (nextPhoto: CompressedPhoto, activeMode: PhotoIdentifyMode) => {
    stopCamera();
    setPhoto(nextPhoto);
    setErrorMsg('');
    setCameraError('');
    setStage('analyzing');

    try {
      const res = await identifyProductFromImage({
        mode: activeMode,
        photo: nextPhoto,
        barcode: barcodeHint,
      });

      if (!res.readable) {
        setResult(null);
        setStage('idle');
        setErrorMsg(
          res.notes ||
            'Não foi possível ler a imagem com clareza. Tente outra foto com mais luz e foco.'
        );
        return;
      }

      setResult(res);
      setEditName(res.name ?? '');
      setEditSector(res.sector ?? (activeMode === 'scale_label' ? 'Açougue e Aves' : 'Mercearia Básica'));
      setEditUnit(activeMode === 'scale_label' ? 'Kg' : res.unit ?? 'Unidade');
      setEditIsWeighed(activeMode === 'scale_label' ? true : Boolean(res.isWeighed));
      setEditWeightRaw(typeof res.weightKg === 'number' ? String(res.weightKg) : '');
      setEditPricePerKgRaw(typeof res.pricePerKg === 'number' ? String(res.pricePerKg) : '');
      setEditTotalRaw(typeof res.totalPrice === 'number' ? String(res.totalPrice) : '');
      setEditPlu(res.pluCode ? cleanBarcodeDigits(res.pluCode) : '');
      setStage('review');
    } catch (err) {
      setResult(null);
      setStage('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao analisar a foto. Tente novamente.'
      );
    }
  };

  const handleCaptureFrame = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    try {
      const captured = captureVideoFrame(videoEl, mode);
      void analyzePhoto(captured, mode);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Falha ao capturar foto.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setCameraError('');
    try {
      const compressed = await compressImageFile(file, mode);
      await analyzePhoto(compressed, mode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar a foto.');
    }
  };

  const handleReset = () => {
    stopCamera();
    setPhoto(null);
    setResult(null);
    setErrorMsg('');
    setCameraError('');
    setStage('idle');
  };

  const handleSwitchMode = (next: PhotoIdentifyMode) => {
    setMode(next);
    if (photo && stage === 'review') {
      void analyzePhoto(photo, next);
    } else if (stage !== 'analyzing') {
      setErrorMsg('');
      setCameraError('');
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) {
      setErrorMsg('Informe o nome do produto antes de aplicar.');
      return;
    }

    const weightNum = Number(editWeightRaw.replace(',', '.'));
    const priceNum = Number(editPricePerKgRaw.replace(',', '.'));
    const totalNum = Number(editTotalRaw.replace(',', '.'));
    const cleanPlu = cleanBarcodeDigits(editPlu);

    onApply({
      mode,
      name: trimmed.slice(0, 100),
      sector: editSector,
      unit: mode === 'scale_label' ? 'Kg' : editUnit,
      isWeighed: mode === 'scale_label' ? true : editIsWeighed,
      weightKg:
        mode === 'scale_label' && Number.isFinite(weightNum) && weightNum > 0
          ? Math.round(weightNum * 1000) / 1000
          : undefined,
      pricePerKg:
        mode === 'scale_label' && Number.isFinite(priceNum) && priceNum > 0
          ? Math.round(priceNum * 100) / 100
          : undefined,
      totalPrice:
        mode === 'scale_label' && Number.isFinite(totalNum) && totalNum > 0
          ? Math.round(totalNum * 100) / 100
          : undefined,
      pluCode: cleanPlu.length >= 4 ? cleanPlu : undefined,
    });
    handleClose();
  };

  const confidenceLabel =
    result?.confidence === 'high'
      ? 'Alta confiança'
      : result?.confidence === 'low'
        ? 'Confiança baixa — revise com atenção'
        : 'Confiança média — confira os dados';

  const confidenceTone =
    result?.confidence === 'high'
      ? 'text-emerald-accent'
      : result?.confidence === 'low'
        ? 'text-coral-expense'
        : 'text-amber-alert';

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
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-5 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="w-5 h-5 text-emerald-accent shrink-0" strokeWidth={1.75} />
            <h2 className="font-headline text-base font-bold text-dark-on-surface truncate">
              Identificar pela Foto
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar identificação por foto"
            className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode toggle: Embalagem vs Etiqueta de balança */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/40 min-h-[44px]">
          <button
            type="button"
            disabled={stage === 'analyzing'}
            onClick={() => handleSwitchMode('packaging')}
            className={`rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'packaging'
                ? 'bg-dark-secondary-container text-dark-primary'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            <Package className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Embalagem</span>
          </button>
          <button
            type="button"
            disabled={stage === 'analyzing'}
            onClick={() => handleSwitchMode('scale_label')}
            className={`rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'scale_label'
                ? 'bg-dark-secondary-container text-dark-primary'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            <Scale className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Etiqueta balança</span>
          </button>
        </div>

        {barcodeHint && (
          <p className="text-[11px] font-mono text-dark-on-surface-variant bg-dark-surface-container-low/80 border border-dark-outline-variant/30 rounded-xl px-3 py-2">
            Vínculo mantido com o código: <strong className="text-dark-on-surface">{barcodeHint}</strong>
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />

        {/* Stage: Idle */}
        {stage === 'idle' && (
          <div className="flex flex-col gap-3">
            <div className="p-4 rounded-2xl bg-dark-surface-container-low/80 border border-dashed border-dark-outline-variant/45 flex flex-col items-center text-center gap-2.5">
              {photo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={photo.previewUrl}
                  alt="Prévia da foto enviada"
                  className="w-full max-h-44 object-contain rounded-xl bg-dark-surface-container-lowest"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-dark-secondary-container/70 text-emerald-accent flex items-center justify-center">
                  {mode === 'scale_label' ? (
                    <Scale className="w-6 h-6" strokeWidth={1.75} />
                  ) : (
                    <Package className="w-6 h-6" strokeWidth={1.75} />
                  )}
                </div>
              )}
              <p className="text-xs text-dark-on-surface-variant leading-relaxed max-w-xs">
                {mode === 'scale_label'
                  ? 'Fotografe a etiqueta da balança ou gôndola de perto, mostrando nome, peso e valor/kg.'
                  : 'Fotografe a frente da embalagem com nome, marca e peso/volume visíveis.'}
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-dark-warning-container/40 border border-amber-alert/40 text-dark-warning text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
                <span>{errorMsg}</span>
              </div>
            )}

            {cameraError && (
              <p className="text-xs text-amber-alert leading-relaxed">{cameraError}</p>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[46px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" strokeWidth={2} />
              <span>Tirar foto / Escolher imagem</span>
            </button>

            <button
              type="button"
              onClick={() => void startLiveCamera()}
              className="w-full min-h-[44px] px-4 rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-xs font-semibold hover:border-emerald-accent inline-flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" strokeWidth={1.75} />
              <span>Usar câmera ao vivo</span>
            </button>
          </div>
        )}

        {/* Stage: Live Camera */}
        {stage === 'camera' && (
          <div className="flex flex-col gap-3">
            <div className="relative rounded-2xl overflow-hidden bg-dark-surface-container-lowest border border-dark-outline-variant/40 aspect-[4/3]">
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={`rounded-xl border-2 border-emerald-accent/80 shadow-[0_0_0_9999px_rgba(6,14,32,0.4)] ${
                    mode === 'scale_label' ? 'w-4/5 h-32' : 'w-3/5 h-44'
                  }`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[44px] rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface-variant text-xs font-semibold hover:text-dark-on-surface"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleCaptureFrame}
                className="min-h-[44px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary inline-flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" strokeWidth={2} />
                <span>Capturar</span>
              </button>
            </div>
          </div>
        )}

        {/* Stage: Analyzing */}
        {stage === 'analyzing' && (
          <div className="p-6 rounded-2xl bg-dark-surface-container-low/80 border border-dark-outline-variant/35 flex flex-col items-center text-center gap-3">
            {photo && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={photo.previewUrl}
                alt="Foto em análise"
                className="w-full max-h-40 object-contain rounded-xl opacity-75 bg-dark-surface-container-lowest"
              />
            )}
            <Loader2 className="w-6 h-6 animate-spin text-emerald-accent" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-dark-on-surface">
                {mode === 'scale_label' ? 'Lendo etiqueta...' : 'Identificando embalagem...'}
              </p>
              <p className="text-xs text-dark-on-surface-variant">
                Você poderá revisar e corrigir antes de salvar.
              </p>
            </div>
          </div>
        )}

        {/* Stage: Review */}
        {stage === 'review' && (
          <form onSubmit={handleApply} className="flex flex-col gap-3.5">
            {photo && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.previewUrl}
                  alt="Foto capturada"
                  className="w-16 h-16 rounded-lg object-cover shrink-0 bg-dark-surface-container-lowest"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className={`text-xs font-semibold ${confidenceTone}`}>{confidenceLabel}</p>
                  {result?.notes && (
                    <p className="text-[11px] text-dark-on-surface-variant leading-snug">
                      {result.notes}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-[11px] font-semibold text-dark-primary hover:underline inline-flex items-center gap-1 pt-0.5"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Tirar outra foto</span>
                  </button>
                </div>
              </div>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Nome sugerido (edite se precisar)
              </span>
              <input
                type="text"
                required
                maxLength={100}
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value);
                  setErrorMsg('');
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-dark-on-surface-variant">Setor</span>
                <select
                  value={editSector}
                  onChange={(e) => setEditSector(e.target.value as Sector)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-xs"
                >
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-dark-on-surface-variant">Cobrança</span>
                <select
                  value={mode === 'scale_label' ? 'Kg' : editUnit}
                  disabled={mode === 'scale_label'}
                  onChange={(e) => {
                    const u = e.target.value as UnitType;
                    setEditUnit(u);
                    if (u === 'Kg') setEditIsWeighed(true);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-xs disabled:opacity-70"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {mode === 'scale_label' && (
              <div className="p-3 rounded-xl bg-dark-warning-container/25 border border-amber-alert/35 flex flex-col gap-2.5">
                <p className="text-[11px] text-dark-warning leading-snug">
                  Confira o peso e os valores lidos na etiqueta antes de aplicar
                  {result?.derivedFromTotal ? ' (valor/kg calculado a partir do total).' : '.'}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-dark-on-surface-variant">
                      Peso (kg)
                    </span>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      placeholder="Ex.: 0,485"
                      value={editWeightRaw}
                      onChange={(e) => setEditWeightRaw(e.target.value)}
                      className="min-h-[40px] px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-xs text-dark-on-surface tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-dark-on-surface-variant">
                      Valor / kg (R$)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0,00"
                      value={editPricePerKgRaw}
                      onChange={(e) => setEditPricePerKgRaw(e.target.value)}
                      className="min-h-[40px] px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-xs text-dark-on-surface tabular-nums"
                    />
                  </label>
                </div>
                {(editTotalRaw || (Number(editWeightRaw) > 0 && Number(editPricePerKgRaw) > 0)) && (
                  <p className="text-[11px] font-mono text-dark-on-surface-variant tabular-nums">
                    Total na etiqueta:{' '}
                    <strong className="text-dark-on-surface">
                      {editTotalRaw && Number(editTotalRaw) > 0
                        ? formatBRL(Number(editTotalRaw))
                        : formatBRL(Number(editWeightRaw) * Number(editPricePerKgRaw))}
                    </strong>
                  </p>
                )}
              </div>
            )}

            {errorMsg && (
              <p role="alert" className="text-xs text-coral-expense">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[44px] rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface-variant text-xs font-semibold hover:text-dark-on-surface"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary inline-flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" strokeWidth={2} />
                <span>Aplicar dados</span>
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </motion.div>
  );
}

export function PhotoIdentifyModal(props: PhotoIdentifyModalProps) {
  return (
    <AnimatePresence>
      {props.open && (
        <PhotoIdentifyInner
          key={`photo-identify-${props.initialMode ?? 'packaging'}`}
          initialMode={props.initialMode}
          barcodeHint={props.barcodeHint}
          onClose={props.onClose}
          onApply={props.onApply}
        />
      )}
    </AnimatePresence>
  );
}
