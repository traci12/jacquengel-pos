import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Modal } from './ui'

// Line (1D) barcodes only. QR codes and other square (2D) codes are never
// looked for, so a QR code printed next to the barcode is ignored.
const LINE_FORMATS = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf']
const SQUARE_FORMATS = new Set(['qr_code', 'micro_qr_code', 'rm_qr_code', 'data_matrix', 'aztec', 'pdf417', 'maxi_code'])

let detectorPromise
/** The phone's own barcode reader when it has one, otherwise a bundled one (iPhone). */
function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if ('BarcodeDetector' in window) {
        try {
          const supported = await window.BarcodeDetector.getSupportedFormats()
          const formats = LINE_FORMATS.filter((f) => supported.includes(f))
          if (formats.includes('code_128')) return new window.BarcodeDetector({ formats })
        } catch {
          // fall through to the bundled reader
        }
      }
      const [{ BarcodeDetector, setZXingModuleOverrides }, { default: wasmUrl }] = await Promise.all([
        import('barcode-detector/ponyfill'),
        import('zxing-wasm/reader/zxing_reader.wasm?url'),
      ])
      // Load the reader from this site (works offline), not from a CDN.
      setZXingModuleOverrides({ locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) })
      return new BarcodeDetector({ formats: LINE_FORMATS })
    })().catch((e) => {
      detectorPromise = null
      throw e
    })
  }
  return detectorPromise
}

/** Camera view that reads one line barcode and hands back its text. */
export default function BarcodeScanner({ open, onClose, onCode, title = 'Scan card barcode' }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!open) return
    let stream
    let stopped = false
    let timer
    let last = ''
    setError('')
    setReady(false)

    const start = async () => {
      try {
        const [detector, media] = await Promise.all([
          getDetector(),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false,
          }),
        ])
        stream = media
        if (stopped) return media.getTracks().forEach((t) => t.stop())
        const video = videoRef.current
        video.srcObject = media
        await video.play()
        setReady(true)

        const tick = async () => {
          if (stopped) return
          try {
            if (video.readyState >= 2) {
              const found = (await detector.detect(video)).filter((b) => !SQUARE_FORMATS.has(b.format) && b.rawValue)
              const value = found[0]?.rawValue.trim()
              // Accept a code only when two frames in a row read the same thing.
              if (value && value === last) {
                stopped = true
                navigator.vibrate?.(60)
                onCode(value)
                return
              }
              last = value || ''
            }
          } catch {
            // a bad frame; keep going
          }
          timer = setTimeout(tick, 150)
        }
        tick()
      } catch (e) {
        if (stopped) return
        setError(
          e?.name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow the camera for this app in the browser settings, then try again.'
            : e?.name === 'NotFoundError'
              ? 'No camera was found on this device.'
              : `Could not start the scanner: ${e?.message || e}`,
        )
      }
    }
    start()

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  // Rendered on top of everything, so it also works over the checkout sheet.
  return createPortal(
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="pb-2">
          <Button variant="outline" className="w-full" onClick={onClose}>
            Cancel
          </Button>
        </div>
      }
    >
      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>
      ) : (
        <>
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} className="aspect-[4/3] w-full object-cover" playsInline muted />
            {/* Card-shaped guide (85.6 × 54 mm); the whole picture is read, this only helps framing. */}
            <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-[85.6/54] w-[82%] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
              <div className="absolute inset-x-[8%] bottom-[12%] h-[18%] rounded-lg border border-dashed border-white/60" />
            </div>
            {!ready && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Starting camera…</p>}
          </div>
          <p className="mt-3 text-center text-sm text-brand-900/70">
            Fit the <b>whole card</b> in the frame. Only the barcode is read; the QR code is ignored.
          </p>
        </>
      )}
    </Modal>,
    document.body,
  )
}
