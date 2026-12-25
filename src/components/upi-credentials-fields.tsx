"use client";

import { useRef, useState } from "react";

interface UpiCredentialsFieldsProps {
  upiId: string;
  upiNumber: string;
  upiQrData: string | null;
  onChangeUpiId: (val: string) => void;
  onChangeUpiNumber: (val: string) => void;
  onChangeUpiQrData: (val: string | null) => void;
  mode: "onboarding" | "profile";
}

const MAX_QR_DIMENSION = 420;
const MAX_DATA_URL_LEN = 260_000;

/**
 * Resizes and compresses a user-selected UPI QR code image on an offscreen
 * canvas so QR modules stay crisp & scannable while keeping the payload small
 * enough to store safely in Postgres behind Row Level Security.
 */
async function compressQrImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (PNG, JPG, or WebP).");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Image is too large (max 8 MB).");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read that image. Try another screenshot."));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_QR_DIMENSION / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas unavailable.");

    // Solid white background keeps transparent PNG QR codes scannable
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const attempts = [
      canvas.toDataURL("image/webp", 0.86),
      canvas.toDataURL("image/jpeg", 0.85),
      canvas.toDataURL("image/jpeg", 0.7),
    ];
    for (const dataUrl of attempts) {
      if (
        /^data:image\/(png|jpeg|webp);base64,/.test(dataUrl) &&
        dataUrl.length <= MAX_DATA_URL_LEN
      ) {
        return dataUrl;
      }
    }
    throw new Error("Could not compress QR image under 200 KB. Try cropping tightly around the QR code.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function UpiCredentialsFields({
  upiId,
  upiNumber,
  upiQrData,
  onChangeUpiId,
  onChangeUpiNumber,
  onChangeUpiQrData,
  mode,
}: UpiCredentialsFieldsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processingQr, setProcessingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setQrError(null);
    setProcessingQr(true);
    try {
      const compressed = await compressQrImage(file);
      onChangeUpiQrData(compressed);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : "Could not process QR image.");
    } finally {
      setProcessingQr(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-3.5 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-[var(--ink)]">
            UPI payment details{" "}
            <span className="ml-1 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
              Optional
            </span>
          </p>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {mode === "onboarding"
              ? "Skip this if you prefer — you can continue without it or add it later in Profile. Shared only with co-riders when you host a cab."
              : "Shown under Cab & Pay only to members of rides you host so co-riders can split the fare easily."}
          </p>
        </div>
      </div>

      {/* UPI ID */}
      <div>
        <label htmlFor="upi-id-input" className="block text-xs font-semibold text-[var(--ink-muted)]">
          UPI ID (optional)
        </label>
        <input
          id="upi-id-input"
          type="text"
          maxLength={80}
          value={upiId}
          onChange={(e) => onChangeUpiId(e.target.value)}
          placeholder="e.g. yourname@okaxis or 9876543210@ybl"
          className="mt-1 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base outline-none transition focus:border-[var(--accent)] sm:text-sm"
        />
      </div>

      {/* UPI Number */}
      <div>
        <label htmlFor="upi-number-input" className="block text-xs font-semibold text-[var(--ink-muted)]">
          UPI Number (optional)
        </label>
        <div className="mt-1 flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] focus-within:border-[var(--accent)]">
          <span className="pl-3.5 text-xs font-semibold text-[var(--ink-muted)]">+91</span>
          <input
            id="upi-number-input"
            type="tel"
            inputMode="numeric"
            maxLength={15}
            value={upiNumber}
            onChange={(e) => onChangeUpiNumber(e.target.value)}
            placeholder="10-digit UPI mobile number"
            className="h-11 w-full bg-transparent px-2.5 text-base outline-none sm:text-sm"
          />
        </div>
      </div>

      {/* UPI QR Code Upload */}
      <div>
        <label className="block text-xs font-semibold text-[var(--ink-muted)]">
          UPI QR Code image (optional)
        </label>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="sr-only"
          id="upi-qr-file"
        />

        {upiQrData ? (
          <div className="mt-2 flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={upiQrData}
              alt="Your uploaded UPI QR code"
              className="h-20 w-20 shrink-0 rounded-lg border border-[var(--border)] bg-white object-contain p-1"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-semibold text-[var(--success)]">QR code ready ✓</p>
              <div className="flex flex-wrap gap-2">
                <label
                  htmlFor="upi-qr-file"
                  className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  Replace
                </label>
                <button
                  type="button"
                  onClick={() => {
                    onChangeUpiQrData(null);
                    setQrError(null);
                  }}
                  className="h-8 rounded-lg px-2.5 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            htmlFor="upi-qr-file"
            className="mt-1.5 flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <span>{processingQr ? "Compressing QR image…" : "📷 Upload UPI QR code screenshot"}</span>
          </label>
        )}

        {qrError && (
          <p role="alert" className="mt-1.5 text-xs font-medium text-[var(--danger)]">
            {qrError}
          </p>
        )}
      </div>
    </div>
  );
}
