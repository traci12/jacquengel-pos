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

const CARD_RATIO = 54 / 85.6 // height / width of a bank-card-sized card
const GUIDE_WIDTH = 0.82 // share of the camera view the card guide spans

/** Where a point on screen falls in the camera picture (the view is object-cover). */
function viewMap(video) {
  const r = video.getBoundingClientRect()
  const vw = video.videoWidth
  const vh = video.videoHeight
  const scale = Math.max(r.width / vw, r.height / vh)
  return {
    dw: r.width,
    dh: r.height,
    vw,
    vh,
    scale,
    ox: (r.width - vw * scale) / 2,
    oy: (r.height - vh * scale) / 2,
  }
}

/** The lower part of the card guide (where the barcode is), in camera-picture pixels. */
function barcodeArea(m) {
  const cw = m.dw * GUIDE_WIDTH
  const ch = cw * CARD_RATIO
  const left = (m.dw - cw) / 2
  const top = (m.dh - ch) / 2
  // generous: the full card width and its lower half, plus a margin
  const d = { x: left - cw * 0.06, y: top + ch * 0.45, w: cw * 1.12, h: ch * 0.65 }
  const x = Math.max(0, (d.x - m.ox) / m.scale)
  const y = Math.max(0, (d.y - m.oy) / m.scale)
  return {
    x,
    y,
    w: Math.min(m.vw - x, d.w / m.scale),
    h: Math.min(m.vh - y, d.h / m.scale),
  }
}

/** Camera view that reads one line barcode and hands back its text. */
export default function BarcodeScanner({ open, onClose, onCode, title = 'Scan card barcode' }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('starting') // starting | searching | seen | done
  const [seenValue, setSeenValue] = useState('')
  const [box, setBox] = useState(null) // highlight over the barcode, in screen pixels
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (!open) return
    let stream
    let stopped = false
    let timer
    let slowTimer
    let frame = 0
    const hits = new Map() // value -> [times seen]
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    setError('')
    setStatus('starting')
    setSeenValue('')
    setBox(null)
    setSlow(false)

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
        // Keep refocusing as the card moves, where the camera allows it.
        const track = media.getVideoTracks()[0]
        const caps = track.getCapabilities?.() || {}
        if (caps.focusMode?.includes('continuous')) {
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
        }
        const video = videoRef.current
        video.srcObject = media
        await video.play()
        setStatus('searching')
        slowTimer = setTimeout(() => !stopped && setSlow(true), 7000)

        const tick = async () => {
          if (stopped) return
          try {
            if (video.readyState >= 2 && video.videoWidth) {
              const m = viewMap(video)
              // Alternate: a zoomed-in look at the barcode area, then the whole picture.
              const zoomed = frame++ % 2 === 0
              let source = video
              let area = { x: 0, y: 0, w: m.vw, h: m.vh }
              let k = 1
              if (zoomed) {
                area = barcodeArea(m)
                k = Math.max(1, 1600 / area.w) // enlarge small bars
                canvas.width = Math.round(area.w * k)
                canvas.height = Math.round(area.h * k)
                ctx.imageSmoothingQuality = 'high'
                ctx.drawImage(video, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height)
                source = canvas
              }
              const found = (await detector.detect(source)).filter((b) => !SQUARE_FORMATS.has(b.format) && b.rawValue)
              if (stopped) return
              const hit = found[0]
              if (hit) {
                const value = hit.rawValue.trim()
                const bb = hit.boundingBox
                setBox({
                  left: m.ox + (area.x + bb.x / k) * m.scale,
                  top: m.oy + (area.y + bb.y / k) * m.scale,
                  width: (bb.width / k) * m.scale,
                  height: (bb.height / k) * m.scale,
                })
                setSeenValue(value)
                setStatus('seen')
                const now = Date.now()
                const times = (hits.get(value) || []).filter((t) => now - t < 1500)
                times.push(now)
                hits.set(value, times)
                // Accept a code once it has been read twice in a short time.
                if (times.length >= 2) {
                  stopped = true
                  setStatus('done')
                  navigator.vibrate?.(60)
                  setTimeout(() => onCode(value), 350)
                  return
                }
              } else if (frame % 6 === 0) {
                setBox(null)
                setStatus('searching')
              }
            }
          } catch {
            // a bad frame; keep going
          }
          timer = setTimeout(tick, 90)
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
      clearTimeout(slowTimer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  const tone =
    status === 'done' ? 'border-emerald-400' : status === 'seen' ? 'border-amber-300' : 'border-white/85'
  const message = {
    starting: { dot: 'bg-white/60', text: 'Starting camera…' },
    searching: { dot: 'bg-sky-400 animate-pulse', text: 'Scanning… looking for the barcode' },
    seen: { dot: 'bg-amber-300 animate-pulse', text: `Barcode found${seenValue ? `: ${seenValue}` : ''} · hold still` },
    done: { dot: 'bg-emerald-400', text: 'Got it!' },
  }[status]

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
          <style>{`@keyframes scanline{0%{top:6%}50%{top:90%}100%{top:6%}}`}</style>
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={videoRef} className="aspect-[4/3] w-full object-cover" playsInline muted />
            {/* Card-shaped guide; the barcode area inside it is also read zoomed in. */}
            <div
              className={`pointer-events-none absolute left-1/2 top-1/2 aspect-[85.6/54] w-[82%] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] transition-colors ${tone} ${status === 'done' ? 'bg-emerald-400/25' : ''}`}
            >
              <div className="absolute inset-x-[8%] bottom-[12%] h-[18%] rounded-lg border border-dashed border-white/60" />
              {(status === 'searching' || status === 'seen') && (
                <div
                  className={`absolute inset-x-0 h-0.5 shadow-[0_0_12px_2px] ${status === 'seen' ? 'bg-amber-300 shadow-amber-300/70' : 'bg-sky-400 shadow-sky-400/70'}`}
                  style={{ animation: 'scanline 2.2s ease-in-out infinite' }}
                />
              )}
            </div>
            {box && status !== 'starting' && (
              <div
                className={`pointer-events-none absolute rounded-md border-2 transition-all duration-150 ${status === 'done' ? 'border-emerald-400 bg-emerald-400/20' : 'border-amber-300 bg-amber-300/15'}`}
                style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }}
              />
            )}
            <div className="absolute inset-x-0 top-0 flex justify-center p-2">
              <span className="flex items-center gap-2 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white">
                <span className={`h-2.5 w-2.5 rounded-full ${message.dot}`} />
                {message.text}
              </span>
            </div>
          </div>
          <p className="mt-3 text-center text-sm text-brand-900/70">
            Fit the <b>whole card</b> in the frame. Only the barcode is read; the QR code is ignored.
          </p>
          {slow && status === 'searching' && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-800">
              Not reading yet? Hold the card about 15–20 cm away, keep it flat and steady, avoid glare, and add
              more light. You can also type the code instead.
            </p>
          )}
        </>
      )}
    </Modal>,
    document.body,
  )
}
