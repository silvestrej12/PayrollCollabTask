import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

interface QrScannerPanelProps {
  onClose: () => void;
  onDecoded: (rawPayload: string) => void;
  onError: (message: string) => void;
  challengeInput: string;
  onChallengeInputChange: (value: string) => void;
  onApproveManual: () => void;
  approving?: boolean;
  approvalStatus: { kind: 'ok' | 'error'; text: string } | null;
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

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    if (typeof window.BarcodeDetector === 'function') {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const results = await detector.detect(bitmap);
        const nativeVal = results.find((r) => r.rawValue)?.rawValue ?? null;
        if (nativeVal) return nativeVal;
      } catch {
        // Fall back to jsQR below
      }
    }

    return (
      decodeCanvasWithJsQr(bitmap, bitmap.width, bitmap.height, 1200, 32) ??
      decodeCanvasWithJsQr(bitmap, bitmap.width, bitmap.height, 640, 24) ??
      decodeCanvasWithJsQr(
        bitmap,
        bitmap.width,
        bitmap.height,
        Math.max(bitmap.width, bitmap.height),
        40,
      )
    );
  } finally {
    bitmap.close();
  }
}

const BLANK_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function QrScannerPanel({
  onClose,
  onDecoded,
  onError,
  challengeInput,
  onChallengeInputChange,
  onApproveManual,
  approving = false,
  approvalStatus,
}: QrScannerPanelProps) {
  const [cameraReady, setCameraReady] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [scanHint, setScanHint] = useState('Starting camera...');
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
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanHint('Camera unavailable — upload a QR image or enter code below');
      onErrorRef.current(
        'Camera access requires HTTPS (or localhost). Upload a QR image or enter the code below.',
      );
      return;
    }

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
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      setCameraReady(true);
    } catch (err: unknown) {
      stopCamera();
      const errName = err instanceof Error ? err.name : '';
      const errMsg = err instanceof Error ? err.message : '';
      const detail =
        errName || errMsg
          ? ` (${[errName, errMsg].filter(Boolean).join(': ')})`
          : '';
      setScanHint('Camera unavailable — upload QR or enter code below');
      onErrorRef.current(
        `Camera could not be opened${detail}. Allow Camera permission in Android App Settings, or upload a QR image instead.`,
      );
    }
  }, [stopCamera]);

  // Auto-start full-screen camera on mount and clean up on unmount
  useEffect(() => {
    void startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  // Attach MediaStream to <video> and run QR scan loop
  useEffect(() => {
    if (!cameraReady || !streamRef.current) return;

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
          setScanHint('Align QR code inside the box');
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
  }, [cameraReady, stopCamera]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        onError(
          'No QR code found in that image. Try cropping closer to the QR square or entering the code.',
        );
        return;
      }

      stopCamera();
      onDecoded(decoded);
    } catch {
      onError(
        'Could not decode that image. Try a clear PNG/JPG screenshot or enter the code.',
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 mx-auto flex h-[100dvh] max-w-md flex-col overflow-hidden bg-black text-white">
      {/* Full-Screen Live Camera Feed (hidden when stopped so Android WebView never shows its default Play icon) */}
      {cameraReady && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          poster={BLANK_POSTER}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <canvas ref={canvasRef} className="hidden" />

      {/* Center Box Scanner Overlay with Dark Scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6"
      >
        <div className="relative h-64 w-64 rounded-3xl border-4 border-violet shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]">
          <span className="absolute -left-1 -top-1 h-7 w-7 rounded-tl-2xl border-l-4 border-t-4 border-white" />
          <span className="absolute -right-1 -top-1 h-7 w-7 rounded-tr-2xl border-r-4 border-t-4 border-white" />
          <span className="absolute -bottom-1 -left-1 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-white" />
          <span className="absolute -bottom-1 -right-1 h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-white" />
        </div>
        <p className="mt-5 rounded-full bg-black/55 px-4 py-1.5 text-center text-sm font-semibold text-white backdrop-blur-sm">
          {approving ? 'Approving sign-in...' : scanHint}
        </p>
      </div>

      {/* Top Overlay Header */}
      <header className="relative z-10 flex items-center justify-between px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="Close scanner"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition active:scale-95"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <path d="M18 6L6 18" />
            <path d="M6 6l12 12" />
          </svg>
        </button>

        <h1 className="text-base font-extrabold text-white drop-shadow">
          Scan QR Code
        </h1>

        {!cameraReady && !approving ? (
          <button
            type="button"
            onClick={() => void startCamera()}
            className="rounded-full bg-white/20 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-sm transition active:scale-95"
          >
            Retry
          </button>
        ) : (
          <span className="w-10" aria-hidden="true" />
        )}
      </header>

      {/* Bottom Controls Overlay */}
      <div className="relative z-10 mt-auto space-y-3 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {approvalStatus && (
          <div
            role={approvalStatus.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl px-4 py-3 text-sm font-semibold shadow-lg ${
              approvalStatus.kind === 'error'
                ? 'bg-error-bg text-error-fg'
                : 'bg-paid-bg text-paid-fg'
            }`}
          >
            {approvalStatus.text}
          </div>
        )}

        {showManualEntry ? (
          <div className="space-y-3 rounded-2xl border border-white/15 bg-navy/95 p-4 shadow-2xl backdrop-blur-md">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-white">
                Enter OTP / Reference code
              </p>
              <button
                type="button"
                onClick={() => setShowManualEntry(false)}
                className="text-xs font-bold text-violet"
              >
                Hide
              </button>
            </div>

            <input
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="send"
              value={challengeInput}
              onChange={(e) => onChallengeInputChange(e.target.value)}
              placeholder="Paste reference code from website"
              className="h-[46px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink placeholder:text-muted/70 focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
            />

            <button
              type="button"
              disabled={approving}
              onClick={onApproveManual}
              className="h-[46px] w-full rounded-btn bg-violet px-4 text-sm font-extrabold text-violet-ink transition active:scale-[0.98] disabled:opacity-60"
            >
              {approving
                ? 'Matching with Supabase...'
                : 'Approve sign-in & clock in'}
            </button>
          </div>
        ) : null}

        {/* Choice Row: Upload QR or Enter OTP / Code */}
        <div className="grid grid-cols-2 gap-3">
          <label className="flex h-[50px] cursor-pointer items-center justify-center gap-2 rounded-full bg-white/15 px-4 text-sm font-bold text-white backdrop-blur-md transition active:scale-95">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4 shrink-0"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span>Upload QR</span>
            <input
              type="file"
              accept="image/*"
              disabled={approving}
              onChange={(e) => void handleImageUpload(e)}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowManualEntry((prev) => !prev)}
            className="flex h-[50px] items-center justify-center gap-2 rounded-full bg-violet px-4 text-sm font-extrabold text-violet-ink shadow-paylo transition active:scale-95"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4 shrink-0"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M7 10h2" />
              <path d="M11 10h2" />
              <path d="M15 10h2" />
              <path d="M7 14h10" />
            </svg>
            <span>{showManualEntry ? 'Hide code' : 'Enter code'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
