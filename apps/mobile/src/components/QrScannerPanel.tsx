import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

interface QrScannerPanelProps {
  onDecoded: (rawPayload: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
  autoStart?: boolean;
}

interface NativeBarcodeDetector {
  detect: (
    source: ImageBitmapSource,
  ) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: {
      formats?: string[];
    }) => NativeBarcodeDetector;
  }
}

const MAX_SCAN_DIM = 640;
const SCAN_INTERVAL_MS = 150;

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
  autoStart = false,
}: QrScannerPanelProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanHint, setScanHint] = useState('Starting camera...');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const autoStartedRef = useRef(false);
  const onDecodedRef = useRef(onDecoded);
  const onErrorRef = useRef(onError);

  onDecodedRef.current = onDecoded;
  onErrorRef.current = onError;

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setStarting(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Attach MediaStream and start QR scanning only after <video> is mounted
  useEffect(() => {
    if (!cameraOpen || !streamRef.current) return;

    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    video.srcObject = streamRef.current;
    void video.play().catch((err: unknown) => {
      if (cancelled) return;
      const detail = err instanceof Error ? err.message : 'Playback failed';
      stopCamera();
      onErrorRef.current(`Could not start camera preview (${detail}).`);
    });

    let nativeDetector: NativeBarcodeDetector | null = null;
    if (typeof window.BarcodeDetector === 'function') {
      try {
        nativeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        nativeDetector = null;
      }
    }

    const scanFrame = async () => {
      if (cancelled || !streamRef.current) return;
      const v = videoRef.current;
      const c = canvasRef.current;

      if (
        v &&
        c &&
        v.readyState >= v.HAVE_CURRENT_DATA &&
        v.videoWidth > 0 &&
        v.videoHeight > 0
      ) {
        const scale = Math.min(
          1,
          MAX_SCAN_DIM / Math.max(v.videoWidth, v.videoHeight),
        );
        const targetWidth = Math.max(1, Math.round(v.videoWidth * scale));
        const targetHeight = Math.max(1, Math.round(v.videoHeight * scale));

        if (c.width !== targetWidth || c.height !== targetHeight) {
          c.width = targetWidth;
          c.height = targetHeight;
          setScanHint('Scanning — point camera at the Website QR');
        }

        try {
          if (nativeDetector) {
            const codes = await nativeDetector.detect(v);
            const value = codes.find((item) => item.rawValue)?.rawValue;
            if (value && !cancelled) {
              stopCamera();
              onDecodedRef.current(value);
              return;
            }
          }
        } catch {
          nativeDetector = null;
        }

        if (!cancelled) {
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(v, 0, 0, targetWidth, targetHeight);
            const img = ctx.getImageData(0, 0, targetWidth, targetHeight);
            const decoded = jsQR(img.data, img.width, img.height, {
              inversionAttempts: 'attemptBoth',
            });
            if (decoded?.data && !cancelled) {
              stopCamera();
              onDecodedRef.current(decoded.data);
              return;
            }
          }
        }
      }

      if (!cancelled && streamRef.current) {
        scanTimerRef.current = window.setTimeout(() => {
          void scanFrame();
        }, SCAN_INTERVAL_MS);
      }
    };

    scanTimerRef.current = window.setTimeout(() => {
      void scanFrame();
    }, SCAN_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [cameraOpen, stopCamera]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onErrorRef.current(
        'Camera access requires HTTPS (or localhost). Use Upload QR image or paste the Reference code below.',
      );
      return;
    }

    setStarting(true);
    setScanHint('Starting camera...');
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // Fallback for emulators or devices rejecting facingMode/resolution constraints
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      setCameraOpen(true);
      setStarting(false);
    } catch (err: unknown) {
      stopCamera();
      const errName = err instanceof Error ? err.name : '';
      const errMsg = err instanceof Error ? err.message : '';
      const detail =
        errName || errMsg
          ? ` (${[errName, errMsg].filter(Boolean).join(': ')})`
          : '';
      onErrorRef.current(
        `Camera could not be opened${detail}. Allow Camera permission in Android App Settings, or upload a QR image instead.`,
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      void startCamera();
    }
  }, [autoStart, startCamera]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const bitmap = await createImageBitmap(file);
      let decoded: string | null = null;

      // 1. Try native BarcodeDetector first when available (handles full-screen & angled photos well)
      if (typeof window.BarcodeDetector === 'function') {
        try {
          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          const results = await detector.detect(bitmap);
          decoded = results.find((r) => r.rawValue)?.rawValue ?? null;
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
          disabled={disabled || starting}
          onClick={() => {
            if (cameraOpen) {
              stopCamera();
            } else {
              void startCamera();
            }
          }}
          className="h-[48px] rounded-btn bg-navy px-3 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
        >
          {starting
            ? 'Opening camera...'
            : cameraOpen
              ? 'Close camera'
              : 'Scan with camera'}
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
            autoPlay
            playsInline
            muted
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
