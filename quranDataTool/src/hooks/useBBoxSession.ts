import { useCallback, useEffect, useReducer } from 'react'
import { api, type SourceChoice, type WorkspaceDoc } from '@/lib/api'
import type { BaseInfo, Canonical, PageRule, PageRules } from '../../shared/format'

const HISTORY_LIMIT = 200

type WorkspaceState = {
  exists: boolean
  baseChanged: boolean | null
}

type State = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  edition: string | null
  origin: SourceChoice | null
  base: BaseInfo | null
  workspace: WorkspaceState
  saved: Canonical | null
  past: Canonical[]
  present: Canonical | null
  future: Canonical[]
  rules: PageRules
  savedRules: PageRules
  reloadKey: number
}

type Action =
  | { type: 'loading'; edition: string; origin: SourceChoice }
  | {
      type: 'loaded'
      canonical: Canonical
      rules: PageRules
      base: BaseInfo
      workspace: WorkspaceState
    }
  | { type: 'failed'; error: string }
  | { type: 'edit'; next: Canonical }
  | { type: 'setRules'; rules: PageRules }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; base: BaseInfo }
  | { type: 'reload' }

const initial: State = {
  status: 'idle',
  error: null,
  edition: null,
  origin: null,
  base: null,
  workspace: { exists: false, baseChanged: null },
  saved: null,
  past: [],
  present: null,
  future: [],
  rules: {},
  savedRules: {},
  reloadKey: 0,
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loading':
      return {
        ...state,
        status: 'loading',
        error: null,
        edition: action.edition,
        origin: action.origin,
        present: null,
        saved: null,
        past: [],
        future: [],
      }
    case 'loaded':
      return {
        ...state,
        status: 'ready',
        base: action.base,
        workspace: action.workspace,
        saved: action.canonical,
        present: action.canonical,
        rules: action.rules,
        savedRules: action.rules,
        past: [],
        future: [],
      }
    case 'failed':
      return { ...state, status: 'error', error: action.error }
    case 'edit': {
      if (!state.present || action.next === state.present) return state
      const past = [...state.past, state.present].slice(-HISTORY_LIMIT)
      return { ...state, past, present: action.next, future: [] }
    }
    case 'setRules':
      return { ...state, rules: action.rules }
    case 'undo': {
      if (!state.present || state.past.length === 0) return state
      const previous = state.past[state.past.length - 1]
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
      }
    }
    case 'redo': {
      if (!state.present || state.future.length === 0) return state
      const [next, ...rest] = state.future
      return {
        ...state,
        past: [...state.past, state.present],
        present: next,
        future: rest,
      }
    }
    case 'saved':
      return {
        ...state,
        saved: state.present,
        savedRules: state.rules,
        base: action.base,
        workspace: { exists: true, baseChanged: false },
      }
    case 'reload':
      return { ...state, reloadKey: state.reloadKey + 1 }
  }
}

async function load(origin: SourceChoice, edition: string): Promise<{
  canonical: Canonical
  rules: PageRules
  base: BaseInfo
  workspace: WorkspaceState
}> {
  if (origin === 'workspace') {
    const ws: WorkspaceDoc | null = await api.workspace(edition)
    if (!ws) throw new Error(`There is no workspace copy of "${edition}" yet.`)
    return {
      canonical: ws.canonical,
      rules: ws.rules,
      base: ws.manifest.base,
      workspace: { exists: true, baseChanged: ws.baseChanged },
    }
  }

  const [data, ws] = await Promise.all([api.bboxes(origin, edition), api.workspace(edition)])
  return {
    canonical: data.canonical,
    rules: ws?.rules ?? {},
    base: data.base,
    workspace: { exists: ws !== null, baseChanged: null },
  }
}

export function useBBoxSession(origin: SourceChoice, edition: string | null) {
  const [state, dispatch] = useReducer(reducer, initial)

  useEffect(() => {
    if (!edition) return
    let active = true
    dispatch({ type: 'loading', edition, origin })
    load(origin, edition).then(
      (result) => active && dispatch({ type: 'loaded', ...result }),
      (err: unknown) =>
        active &&
        dispatch({
          type: 'failed',
          error: err instanceof Error ? err.message : String(err),
        })
    )
    return () => {
      active = false
    }
  }, [origin, edition, state.reloadKey])

  const edit = useCallback(
    (fn: (c: Canonical) => Canonical) => {
      if (!state.present) return
      dispatch({ type: 'edit', next: fn(state.present) })
    },
    [state.present]
  )

  const setRule = useCallback(
    (page: number, rule: PageRule | null) => {
      const next = { ...state.rules }
      if (rule) next[String(page)] = rule
      else delete next[String(page)]
      dispatch({ type: 'setRules', rules: next })
    },
    [state.rules]
  )

  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])

  const save = useCallback(async () => {
    if (!state.edition || !state.present || !state.base) return
    const result = await api.saveWorkspace(state.edition, state.present, state.rules, state.base)
    dispatch({ type: 'saved', base: result.manifest.base })
  }, [state.edition, state.present, state.rules, state.base])

  const discard = useCallback(async () => {
    if (!state.edition) return
    await api.discardWorkspace(state.edition)
    dispatch({ type: 'reload' })
  }, [state.edition])

  const dirty =
    (state.present !== null && state.present !== state.saved) || state.rules !== state.savedRules

  return {
    status: state.status,
    error: state.error,
    edition: state.edition,
    origin: state.origin,
    base: state.base,
    canonical: state.present,
    rules: state.rules,
    workspace: state.workspace,
    dirty,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    edit,
    setRule,
    undo,
    redo,
    save,
    discard,
  }
}
