import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

interface QrScannerPanelProps {
  onDecoded: (rawPayload: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

export function QrScannerPanel({
  onDecoded,
  onError,
  disabled = false,
}: QrScannerPanelProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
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
        'Camera access is unavailable in this browser/context (HTTPS or localhost required). Use Upload QR image or paste the Reference code below.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });

      streamRef.current = stream;
      setCameraOpen(true);

      // Wait a tick for <video> to mount
      window.requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play();

        const scanFrame = () => {
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || !streamRef.current) return;

          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'dontInvert',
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
      });
    } catch {
      stopCamera();
      onError(
        'Camera permission was denied or no camera was found. You can upload a QR screenshot or paste the Reference code instead.',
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
