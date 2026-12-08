import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'

export type JobScope = 'ayah' | 'page' | 'quran'

export type JobState = {
  scope: JobScope
  done: number
  total: number
  running: boolean
  stopping: boolean
  startedAt: number
  finishedAt: number | null
}

const SCOPE_LABEL: Record<JobScope, string> = {
  ayah: 'the selected ayah',
  page: 'this page',
  quran: 'the whole Quran',
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

type JobDialogProps = {
  job: JobState | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onStop: () => void
}

export function JobDialog({ job, open, onOpenChange, onStop }: JobDialogProps) {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!job?.running) return
    const timer = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [job?.running])

  if (!job) return null

  const elapsed = ((job.finishedAt ?? Date.now()) - job.startedAt) / 1000
  const percent = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {job.running && <Spinner />}
            Splitting words in {SCOPE_LABEL[job.scope]}
          </DialogTitle>
          <DialogDescription>
            Each ayah is a task in a queue, processed by a worker pool. You can keep editing once it
            finishes, or stop it and keep what is done.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          <div className="flex justify-between tabular-nums">
            <span className="text-muted-foreground">Ayat processed</span>
            <span>
              {job.done} / {job.total}
            </span>
          </div>
          <Progress value={percent} />
          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>{percent}%</span>
            <span>{clock(elapsed)} elapsed</span>
          </div>
          {job.stopping && job.running && (
            <p className="text-muted-foreground">Stopping after the tasks in flight…</p>
          )}
          {!job.running && (
            <p className="text-muted-foreground">
              Finished. {job.done} ayat processed.
            </p>
          )}
        </div>

        <DialogFooter>
          {job.running ? (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Hide
              </Button>
              <Button variant="outline" onClick={onStop} disabled={job.stopping}>
                Stop
              </Button>
            </>
          ) : (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
