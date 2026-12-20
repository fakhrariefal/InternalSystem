import { Camera, QrCode, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { Button, Input } from './ui/primitives';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title,
}: BarcodeScannerModalProps) {
  const { tr } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let rafId = 0;

    const stopCamera = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      setCameraActive(false);
    };

    const startCamera = async () => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          tr(
            'Kamera browser tidak tersedia pada perangkat ini. Gunakan input scanner USB atau ketik SKU di bawah.',
            'Browser camera is unavailable on this device. Use a USB scanner or type the SKU below.'
          )
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);

        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (!DetectorCtor) {
          setCameraError(
            tr(
              'Kamera aktif, namun browser belum mendukung BarcodeDetector otomatis. Gunakan scanner USB atau ketik kode SKU di bawah.',
              'Camera is active, but native BarcodeDetector is unsupported here. Use a USB scanner or enter the SKU below.'
            )
          );
          return;
        }

        const detector = new DetectorCtor({
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8'],
        });

        let lastTick = 0;
        const scanLoop = async (ts: number) => {
          if (cancelled) return;
          if (ts - lastTick > 350 && videoRef.current && videoRef.current.readyState >= 2) {
            lastTick = ts;
            try {
              const found = await detector.detect(videoRef.current);
              const raw = found.find((f) => f.rawValue)?.rawValue?.trim();
              if (raw) {
                stopCamera();
                onDetected(raw);
                onClose();
                return;
              }
            } catch {
              // ignore frame-level decode errors
            }
          }
          rafId = window.requestAnimationFrame(scanLoop);
        };
        rafId = window.requestAnimationFrame(scanLoop);
      } catch {
        setCameraError(
          tr(
            'Izin kamera ditolak atau perangkat tanpa kamera. Anda tetap dapat scan via USB barcode reader atau ketik manual.',
            'Camera permission denied or no camera hardware. You can still use a USB barcode scanner or type manually.'
          )
        );
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [onClose, onDetected, open, tr]);

  if (!open) return null;

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    setManualCode('');
    onDetected(cleaned);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/65 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title || tr('Scan Barcode / QR Gudang', 'Warehouse Barcode / QR Scanner')}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-[#0B1B3A] dark:bg-[#0B0F17] text-white border-b border-[#D9AA32]/60 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[#D9AA32]" />
            <h2 className="text-sm font-bold">
              {title || tr('Scan Barcode / QR Produk & Batch', 'Scan Product / Batch Barcode')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Tutup scanner', 'Close scanner')}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video flex items-center justify-center border border-slate-200 dark:border-white/[0.08]">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs gap-2 p-4 text-center">
                <Camera className="h-8 w-8 text-[#D9AA32]" />
                <span>{tr('Menyiapkan pratinjau kamera...', 'Preparing camera preview...')}</span>
              </div>
            )}
            <div className="pointer-events-none absolute inset-6 border-2 border-[#D9AA32]/75 rounded-lg" />
          </div>

          {cameraError && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              {cameraError}
            </div>
          )}

          <form onSubmit={submitManual} className="space-y-2">
            <label htmlFor="manual-barcode-input" className="block text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
              {tr('Input Scanner USB / Kode SKU Manual', 'USB Scanner Input / Manual SKU')}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="manual-barcode-input"
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={tr('Arahkan scanner USB atau ketik SKU (mis. SKU-IT-001)', 'Scan or type SKU (e.g. SKU-IT-001)')}
              />
              <Button type="submit" variant="accent" size="sm">
                {tr('Terapkan', 'Apply')}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
