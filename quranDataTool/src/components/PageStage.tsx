import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { NormBBox, PageRule, Rect } from '../../shared/format'
import {
  FULL_PAGE,
  isBoxBig,
  MIN_BOX_SIZE,
  moveFrameEdge,
  type FrameEdge,
  type Selection,
} from '@/lib/bboxEdit'
import { shortIssueLabel, type Overlay } from '@/lib/overlays'

export type StageMode = 'select' | 'draw'

type Corner = 'nw' | 'ne' | 'sw' | 'se'

type Gesture =
  | { kind: 'move'; sel: Selection; start: NormBBox; x0: number; y0: number; w: number; h: number }
  | { kind: 'resize'; sel: Selection; corner: Corner; start: NormBBox; x0: number; y0: number; w: number; h: number }
  | { kind: 'draw'; x0: number; y0: number; w: number; h: number }
  | { kind: 'frame'; edge: FrameEdge; start: Rect; x0: number; y0: number; w: number; h: number }

type PageStageProps = {
  src: string
  alt: string
  overlays: Overlay[]
  selected: Selection | null
  mode: StageMode
  rule: PageRule | null
  /** Word boxes are drawn grey and translucent, with each ayah's union dashed. */
  wordView: boolean
  scaleX: number
  scaleY: number
  onSelect: (sel: Selection | null) => void
  onMoveBox: (sel: Selection, box: NormBBox) => void
  onDrawBox: (box: NormBBox) => void
  onFrameChange: (frame: Rect) => void
  /** Wheel over the page zone: factor > 1 zooms in, < 1 zooms out. */
  onZoom: (factor: number) => void
}

const LOUPE_SIZE = 180
const LOUPE_ZOOM = 4

const pct = (value: number) => `${(value * 100).toFixed(3)}%`
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const ordered = (b: NormBBox): NormBBox => ({
  top: Math.min(b.top, b.bottom),
  bottom: Math.max(b.top, b.bottom),
  left: Math.min(b.left, b.right),
  right: Math.max(b.left, b.right),
})

const flagFill = (o: Overlay) =>
  o.issue?.level === 'error'
    ? 'color-mix(in oklab, var(--destructive) 28%, transparent)'
    : o.issue
      ? 'color-mix(in oklab, oklch(0.8 0.16 80) 35%, transparent)'
      : null

const flagStroke = (o: Overlay) =>
  o.issue?.level === 'error'
    ? 'var(--destructive)'
    : o.issue
      ? 'oklch(0.72 0.16 70)'
      : null

const sameSel = (a: Selection | null, b: Selection) =>
  !!a && a.surah === b.surah && a.ayah === b.ayah && a.index === b.index

export function PageStage({
  src,
  alt,
  overlays,
  selected,
  mode,
  rule,
  wordView,
  scaleX,
  scaleY,
  onSelect,
  onMoveBox,
  onDrawBox,
  onFrameChange,
  onZoom,
}: PageStageProps) {
  const frame = rule?.frame ?? FULL_PAGE
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const latest = useRef<NormBBox | null>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [aspect, setAspect] = useState(1.5)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ sel: Selection; box: NormBBox } | null>(null)
  const [drawing, setDrawing] = useState<NormBBox | null>(null)
  const [framePreview, setFramePreview] = useState<Rect | null>(null)
  const [loupe, setLoupe] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Wheel over the page zoom; Alt+wheel keeps normal scrolling.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.altKey) return
      event.preventDefault()
      const factor = Math.min(1.2, Math.max(0.83, Math.exp(-event.deltaY * 0.0015)))
      onZoom(factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoom])

  const failed = failedSrc === src
  const width = (containerWidth * scaleX) / 100
  const height = (containerWidth * aspect * scaleY) / 100

  const startGesture = (
    e: ReactPointerEvent,
    next: (rect: DOMRect) => Gesture
  ) => {
    const stage = stageRef.current
    if (!stage) return
    e.stopPropagation()
    e.preventDefault()
    stage.setPointerCapture(e.pointerId)
    gesture.current = next(stage.getBoundingClientRect())
    latest.current = null
  }

  const onBoxPointerDown = (e: ReactPointerEvent, o: Overlay) => {
    if (mode !== 'select') return
    const sel: Selection = { surah: o.surah, ayah: o.ayah, index: o.index }
    onSelect(sel)
    const handle = (e.target as HTMLElement).dataset.handle as Corner | undefined
    startGesture(e, (rect) => ({
      kind: handle ? 'resize' : 'move',
      sel,
      corner: handle as Corner,
      start: ordered(o.box),
      x0: e.clientX,
      y0: e.clientY,
      w: rect.width,
      h: rect.height,
    }) as Gesture)
  }

  const onEdgePointerDown = (e: ReactPointerEvent, edge: FrameEdge) => {
    if (!rule) return
    startGesture(e, (rect) => {
      const x = (e.clientX - rect.left) / rect.width
      const y = (e.clientY - rect.top) / rect.height
      setLoupe({ x, y, w: rect.width, h: rect.height })
      return { kind: 'frame', edge, start: rule.frame, x0: e.clientX, y0: e.clientY, w: rect.width, h: rect.height }
    })
  }

  const onStagePointerDown = (e: ReactPointerEvent) => {
    if (mode === 'draw') {
      startGesture(e, (rect) => ({
        kind: 'draw',
        x0: (e.clientX - rect.left) / rect.width,
        y0: (e.clientY - rect.top) / rect.height,
        w: rect.width,
        h: rect.height,
      }))
      return
    }
    onSelect(null)
  }

  const onStagePointerMove = (e: ReactPointerEvent) => {
    const g = gesture.current
    if (!g) return

    if (g.kind === 'frame') {
      const rect = stageRef.current!.getBoundingClientRect()
      const x = (e.clientX - rect.left) / rect.width
      const y = (e.clientY - rect.top) / rect.height
      const value = g.edge === 'top' || g.edge === 'bottom' ? y : x
      setFramePreview(moveFrameEdge(g.start, g.edge, value))
      setLoupe({ x, y, w: rect.width, h: rect.height })
      return
    }

    if (g.kind === 'draw') {
      const rect = stageRef.current!.getBoundingClientRect()
      const x1 = clamp((e.clientX - rect.left) / rect.width, frame.left, frame.right)
      const y1 = clamp((e.clientY - rect.top) / rect.height, frame.top, frame.bottom)
      let box: NormBBox = {
        left: Math.min(g.x0, x1),
        right: Math.max(g.x0, x1),
        top: Math.min(g.y0, y1),
        bottom: Math.max(g.y0, y1),
      }
      if (rule) {
        const top = clamp(g.y0, frame.top, frame.bottom - rule.height)
        box = { ...box, top, bottom: top + rule.height }
      }
      latest.current = box
      setDrawing(box)
      return
    }

    const dx = (e.clientX - g.x0) / g.w
    const dy = (e.clientY - g.y0) / g.h
    const s = g.start
    let box: NormBBox

    if (g.kind === 'move') {
      const bw = s.right - s.left
      const bh = s.bottom - s.top
      const left = clamp(s.left + dx, frame.left, frame.right - bw)
      const top = clamp(s.top + dy, frame.top, frame.bottom - bh)
      box = { left, top, right: left + bw, bottom: top + bh }
    } else {
      box = { ...s }
      if (g.corner.includes('w')) box.left = clamp(s.left + dx, frame.left, s.right - MIN_BOX_SIZE)
      if (g.corner.includes('e')) box.right = clamp(s.right + dx, s.left + MIN_BOX_SIZE, frame.right)
      if (!rule) {
        if (g.corner.includes('n')) box.top = clamp(s.top + dy, 0, s.bottom - MIN_BOX_SIZE)
        if (g.corner.includes('s')) box.bottom = clamp(s.bottom + dy, s.top + MIN_BOX_SIZE, 1)
      }
    }

    latest.current = box
    setPreview({ sel: g.sel, box })
  }

  const endGesture = () => {
    const g = gesture.current
    const box = latest.current
    const nextFrame = framePreview
    gesture.current = null
    latest.current = null
    setPreview(null)
    setDrawing(null)
    setFramePreview(null)
    setLoupe(null)
    if (!g) return

    if (g.kind === 'frame') {
      if (nextFrame) onFrameChange(nextFrame)
      return
    }
    if (!box) return
    if (g.kind === 'draw') {
      if (isBoxBig(box)) onDrawBox(box)
      return
    }
    if (isBoxBig(box)) onMoveBox(g.sel, box)
  }

  useEffect(() => {
    if (!selected) return
    stageRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])

  return (
    <div ref={containerRef} className="w-full">
      <div
        ref={stageRef}
        className={`relative mx-auto touch-none bg-white shadow-md ring-1 ring-foreground/10 ${
          mode === 'draw' ? 'cursor-crosshair' : ''
        }`}
        style={{ width, height }}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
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
            className="pointer-events-none absolute inset-0 size-full select-none"
          />
        )}

        <div className="pointer-events-none absolute inset-0">
          {rule && (
            <div
              className="pointer-events-none absolute border border-dashed border-primary"
              style={{
                top: pct((framePreview ?? frame).top),
                left: pct((framePreview ?? frame).left),
                width: pct((framePreview ?? frame).right - (framePreview ?? frame).left),
                height: pct((framePreview ?? frame).bottom - (framePreview ?? frame).top),
              }}
            >
              {(['top', 'bottom', 'left', 'right'] as const).map((edge) => {
                const vertical = edge === 'left' || edge === 'right'
                return (
                  <span
                    key={edge}
                    data-edge={edge}
                    onPointerDown={(e) => onEdgePointerDown(e, edge)}
                    className="pointer-events-auto absolute rounded-sm bg-primary opacity-70 hover:opacity-100"
                    style={
                      vertical
                        ? {
                            top: 0,
                            bottom: 0,
                            width: 8,
                            [edge]: -4,
                            cursor: 'ew-resize',
                          }
                        : {
                            left: 0,
                            right: 0,
                            height: 8,
                            [edge]: -4,
                            cursor: 'ns-resize',
                          }
                    }
                  />
                )
              })}
            </div>
          )}
          {wordView &&
            Array.from(
              overlays.reduce((map, o) => {
                const key = `${o.surah}:${o.ayah}`
                const current = map.get(key)
                map.set(key, current ? { ...current, top: Math.min(current.top, o.box.top), left: Math.min(current.left, o.box.left), bottom: Math.max(current.bottom, o.box.bottom), right: Math.max(current.right, o.box.right) } : { ...o.box })
                return map
              }, new Map<string, NormBBox>())
            ).map(([key, box]) => (
              <div
                key={`ayah:${key}`}
                className="absolute border border-dashed border-foreground/35"
                style={{
                  top: pct(box.top),
                  left: pct(box.left),
                  width: pct(box.right - box.left),
                  height: pct(box.bottom - box.top),
                }}
              />
            ))}
          {overlays.map((o) => {
            const isSelected = sameSel(selected, o)
            const box = ordered(preview && sameSel(preview.sel, o) ? preview.box : o.box)
            return (
              <div
                key={o.key}
                data-selected={isSelected}
                onPointerDown={(e) => onBoxPointerDown(e, o)}
                className={`group pointer-events-auto absolute border-2 transition-colors ${
                  mode === 'select' ? 'cursor-move' : ''
                } ${isSelected ? 'z-30 border-foreground ring-2 ring-foreground' : o.issue ? 'z-20' : 'hover:z-10 hover:border-foreground'}`}
                style={{
                  top: pct(box.top),
                  left: pct(box.left),
                  width: pct(box.right - box.left),
                  height: pct(box.bottom - box.top),
                  minWidth: 6,
                  minHeight: 6,
                  backgroundColor: flagFill(o) ?? (wordView ? 'oklch(0.6 0 0 / 0.16)' : o.fill),
                  borderColor: flagStroke(o) ?? (wordView ? 'oklch(0.6 0 0 / 0.65)' : o.stroke),
                  boxShadow: o.issue ? `0 0 0 2px ${flagStroke(o)}` : undefined,
                }}
              >
                <span
                  className={`absolute bottom-full left-0 mb-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ${
                    o.issue
                      ? 'block bg-destructive text-white'
                      : isSelected
                        ? 'block bg-foreground text-background'
                        : 'hidden bg-foreground text-background group-hover:block'
                  }`}
                >
                  {o.label}
                  {o.issue && ` · ${shortIssueLabel(o.issue)}`}
                </span>
                {isSelected &&
                  mode === 'select' &&
                  (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <span
                      key={corner}
                      data-handle={corner}
                      onPointerDown={(e) => onBoxPointerDown(e, o)}
                      className="absolute size-3 rounded-sm border-2 border-foreground bg-background"
                      style={{
                        top: corner.includes('n') ? 0 : '100%',
                        left: corner.includes('w') ? 0 : '100%',
                        translate: '-50% -50%',
                        cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize',
                      }}
                    />
                  ))}
              </div>
            )
          })}

          {loupe && (
            <div
              className="pointer-events-none absolute z-40 size-[180px] overflow-hidden rounded-full border-2 border-foreground/70 shadow-lg"
              style={{
                left: loupe.x * loupe.w + 16 + LOUPE_SIZE > loupe.w ? loupe.x * loupe.w - LOUPE_SIZE - 16 : loupe.x * loupe.w + 16,
                top: clamp(loupe.y * loupe.h - LOUPE_SIZE / 2, 0, Math.max(0, loupe.h - LOUPE_SIZE)),
                backgroundImage: `url(${src})`,
                backgroundSize: `${width * LOUPE_ZOOM}px ${height * LOUPE_ZOOM}px`,
                backgroundPosition: `${LOUPE_SIZE / 2 - loupe.x * width * LOUPE_ZOOM}px ${LOUPE_SIZE / 2 - loupe.y * height * LOUPE_ZOOM}px`,
              }}
            >
              <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-destructive/70" />
              <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-destructive/70" />
            </div>
          )}

          {drawing && (
            <div
              className="absolute border-2 border-dashed border-foreground bg-foreground/10"
              style={{
                top: pct(drawing.top),
                left: pct(drawing.left),
                width: pct(drawing.right - drawing.left),
                height: pct(drawing.bottom - drawing.top),
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
