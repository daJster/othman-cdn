import { useEffect, useRef, useState } from 'react'
import type { Overlay } from '@/lib/overlays'

type PageStageProps = {
  src: string
  alt: string
  overlays: Overlay[]
  scaleX: number
  scaleY: number
}

const pct = (value: number) => `${(value * 100).toFixed(3)}%`

export function PageStage({
  src,
  alt,
  overlays,
  scaleX,
  scaleY,
}: PageStageProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [aspect, setAspect] = useState(1.5)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = failedSrc === src

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) =>
      setContainerWidth(entry.contentRect.width)
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const width = (containerWidth * scaleX) / 100
  const height = (containerWidth * aspect * scaleY) / 100

  return (
    <div ref={containerRef} className="w-full">
      <div
        className="relative mx-auto bg-white shadow-md ring-1 ring-foreground/10"
        style={{ width, height }}
      >
        {failed ? (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
            This page image could not be loaded.
          </div>
        ) : (
          <img
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(e) => {
              const { naturalWidth, naturalHeight } = e.currentTarget
              if (naturalWidth > 0) setAspect(naturalHeight / naturalWidth)
            }}
            onError={() => setFailedSrc(src)}
            className="absolute inset-0 size-full select-none"
          />
        )}

        <div className="absolute inset-0">
          {overlays.map((overlay) => (
            <div
              key={overlay.key}
              className="group absolute border-2 transition-colors hover:z-10 hover:border-foreground"
              style={{
                top: pct(overlay.box.top),
                left: pct(overlay.box.left),
                width: pct(overlay.box.right - overlay.box.left),
                height: pct(overlay.box.bottom - overlay.box.top),
                backgroundColor: overlay.fill,
                borderColor: overlay.stroke,
              }}
            >
              <span className="absolute bottom-full left-0 mb-0.5 hidden whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-xs font-medium text-background tabular-nums group-hover:block">
                {overlay.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
