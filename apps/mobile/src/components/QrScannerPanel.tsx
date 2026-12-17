import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

interface QrScannerPanelProps {
  onDecoded: (rawPayload: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

const MAX_SCAN_DIM = 640;

function decodeCanvasWithJsQr(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
  padPx = 0,
): string | null {
  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const drawW = Math.max(1, Math.round(srcWidth * scale));
  const drawH = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = drawW + padPx * 2;
  canvas.height = drawH + padPx * 2;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, padPx, padPx, drawW, drawH);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });

  return decoded?.data ?? null;
}

export function QrScannerPanel({
  onDecoded,
  onError,
  disabled = false,
}: QrScannerPanelProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanHint, setScanHint] = useState('Starting camera...');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError(
        'Camera access requires HTTPS (or localhost). Use Upload QR image or paste the Reference code below.',
      );
      return;
    }

    try {
      setScanHint('Starting camera...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setCameraOpen(true);

      const attachAndScan = () => {
        const video = videoRef.current;
        if (!video) {
          rafRef.current = window.requestAnimationFrame(attachAndScan);
          return;
        }

        video.srcObject = stream;
        void video.play().catch(() => undefined);

        const scanFrame = () => {
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || !streamRef.current) return;

          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const scale = Math.min(
              1,
              MAX_SCAN_DIM / Math.max(v.videoWidth, v.videoHeight),
            );
            const w = Math.max(1, Math.round(v.videoWidth * scale));
            const h = Math.max(1, Math.round(v.videoHeight * scale));

            if (c.width !== w || c.height !== h) {
              c.width = w;
              c.height = h;
              setScanHint('Scanning — point camera at the Website QR');
            }

            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, w, h);
              const img = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded?.data) {
                stopCamera();
                onDecoded(decoded.data);
                return;
              }
            }
          }

          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      };

      rafRef.current = window.requestAnimationFrame(attachAndScan);
    } catch {
      stopCamera();
      onError(
        'Camera permission was denied or unavailable. Use Upload QR image or paste the Reference code below.',
      );
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const bitmap = await createImageBitmap(file);
      let decoded: string | null = null;

      // 1. Try native BarcodeDetector first when available (handles full-screen & angled photos well)
      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: ImageBitmap) => Promise<Array<{ rawValue: string }>>;
          };
        }
      ).BarcodeDetector;

      if (DetectorCtor) {
        try {
          const detector = new DetectorCtor({ formats: ['qr_code'] });
          const results = await detector.detect(bitmap);
          decoded = results[0]?.rawValue ?? null;
        } catch {
          decoded = null;
        }
      }

      // 2. Fall back to multi-pass jsQR (with white quiet-zone padding in case screenshot was tightly cropped)
      if (!decoded) {
        decoded =
          decodeCanvasWithJsQr(bitmap, bitmap.width, bitmap.height, 1200, 32) ??
          decodeCanvasWithJsQr(bitmap, bitmap.width, bitmap.height, 640, 24) ??
          decodeCanvasWithJsQr(
            bitmap,
            bitmap.width,
            bitmap.height,
            Math.max(bitmap.width, bitmap.height),
            40,
          );
      }

      bitmap.close();

      if (!decoded) {
        onError(
          'No QR code found in that image. Try cropping closer to the QR square or pasting the Reference code.',
        );
        return;
      }

      onDecoded(decoded);
    } catch {
      onError(
        'Could not decode that image. Try a clear PNG/JPG screenshot or paste the Reference code.',
      );
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (cameraOpen) {
              stopCamera();
            } else {
              void startCamera();
            }
          }}
          className="h-[48px] rounded-btn bg-navy px-3 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
        >
          {cameraOpen ? 'Close camera' : 'Scan with camera'}
        </button>

        <label className="flex h-[48px] cursor-pointer items-center justify-center rounded-btn border border-dashed border-royal bg-paid-bg/70 px-3 text-center text-sm font-bold text-royal transition active:scale-[0.98]">
          <span>Upload QR image</span>
          <input
            type="file"
            accept="image/*"
            disabled={disabled}
            onChange={(e) => void handleImageUpload(e)}
            className="sr-only"
          />
        </label>
      </div>

      {cameraOpen && (
        <div className="relative overflow-hidden rounded-[12px] border border-border bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="aspect-square w-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="h-52 w-52 rounded-2xl border-4 border-violet/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
          <p className="absolute inset-x-0 bottom-3 px-3 text-center text-sm font-semibold text-white drop-shadow">
            {scanHint}
          </p>
        </div>
      )}
    </div>
  );
}
