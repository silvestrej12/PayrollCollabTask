import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

interface QrScannerPanelProps {
  onDecoded: (rawPayload: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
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

const MAX_SCAN_WIDTH = 640;
const SCAN_INTERVAL_MS = 150;

export function QrScannerPanel({
  onDecoded,
  onError,
  disabled = false,
}: QrScannerPanelProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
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

      if (v && c && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth > 0) {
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
          const scale =
            v.videoWidth > MAX_SCAN_WIDTH ? MAX_SCAN_WIDTH / v.videoWidth : 1;
          const targetWidth = Math.max(1, Math.round(v.videoWidth * scale));
          const targetHeight = Math.max(1, Math.round(v.videoHeight * scale));

          if (c.width !== targetWidth || c.height !== targetHeight) {
            c.width = targetWidth;
            c.height = targetHeight;
          }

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

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError(
        'Camera access is unavailable in this WebView/context (HTTPS or localhost required). Use Upload QR image or paste the Reference code below.',
      );
      return;
    }

    setStarting(true);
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
      const detail = errName || errMsg ? ` (${[errName, errMsg].filter(Boolean).join(': ')})` : '';
      onError(
        `Camera could not be opened${detail}. Allow Camera permission in Android App Settings, or upload a QR image instead.`,
      );
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bitmap.close();
        onError('Could not initialize image canvas.');
        return;
      }

      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(
        imageData.data,
        imageData.width,
        imageData.height,
        { inversionAttempts: 'attemptBoth' },
      );

      if (!decoded?.data) {
        onError(
          'No QR code found in that image. Make sure the full QR square is clear and try again.',
        );
        return;
      }

      onDecoded(decoded.data);
    } catch {
      onError(
        'Could not decode that image. Try uploading a clear PNG/JPG screenshot or pasting the Reference code.',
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
            <div className="h-48 w-48 rounded-2xl border-4 border-violet/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
          <p className="absolute inset-x-0 bottom-3 text-center text-sm font-semibold text-white drop-shadow">
            Point camera at the Website QR code
          </p>
        </div>
      )}
    </div>
  );
}
