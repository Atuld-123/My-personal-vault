import { useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ZoomIn, ZoomOut } from 'lucide-react'
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export function PdfView({ blob }: { blob: Blob }) {
  const ref = useRef<HTMLDivElement>(null); const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    ;(async () => {
      try {
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
        const el = ref.current!; el.innerHTML = ''
        for (let i = 1; i <= pdf.numPages && !dead; i++) {
          const pg = await pdf.getPage(i), base = pg.getViewport({ scale: 1 })
          const vp = pg.getViewport({ scale: (el.clientWidth / base.width) * (window.devicePixelRatio || 1) })
          const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = '100%'
          c.className = 'mb-2 rounded bg-white shadow'; el.appendChild(c)
          await pg.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise
        }
      } catch { setErr('Could not render this PDF. Use Download to open it.') }
    })()
    return () => { dead = true }
  }, [blob])
  return err ? <p className="p-6 text-center text-sm text-red-500">{err}</p> : <div ref={ref} className="mx-auto max-w-3xl p-2" />
}

export function ImageView({ url }: { url: string }) {
  const [z, setZ] = useState(1)
  return <div className="relative h-full">
    <div className="h-full overflow-auto"><img src={url} alt="" style={{ width: `${z * 100}%`, maxWidth: 'none' }} className="mx-auto" /></div>
    <div className="absolute bottom-4 right-4 flex gap-2">
      <button aria-label="Zoom out" className="grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white" onClick={() => setZ(Math.max(1, z - 0.5))}><ZoomOut size={20} /></button>
      <button aria-label="Zoom in" className="grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white" onClick={() => setZ(Math.min(5, z + 0.5))}><ZoomIn size={20} /></button></div></div>
}
