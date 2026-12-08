import { useCallback, useEffect, useReducer } from 'react'
import { api } from '@/lib/api'
import type { BaseInfo, Canonical, PageRule, PageRules, SourceId } from '../../shared/format'

const HISTORY_LIMIT = 200

type State = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  source: SourceId | null
  edition: string | null
  base: BaseInfo | null
  saved: Canonical | null
  past: Canonical[]
  present: Canonical | null
  future: Canonical[]
  rules: PageRules
  savedRules: PageRules
  reloadKey: number
}

type Action =
  | { type: 'loading'; source: SourceId; edition: string }
  | { type: 'loaded'; canonical: Canonical; rules: PageRules; base: BaseInfo }
  | { type: 'failed'; error: string }
  | { type: 'edit'; next: Canonical }
  | { type: 'setRules'; rules: PageRules }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved' }
  | { type: 'reload' }
  | { type: 'reset' }

const initial: State = {
  status: 'idle',
  error: null,
  source: null,
  edition: null,
  base: null,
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
        source: action.source,
        edition: action.edition,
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
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: state.past[state.past.length - 1],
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
      return { ...state, saved: state.present, savedRules: state.rules }
    case 'reload':
      return { ...state, reloadKey: state.reloadKey + 1 }
    case 'reset':
      return { ...initial }
  }
}

export function useBBoxSession(source: SourceId, edition: string | null) {
  const [state, dispatch] = useReducer(reducer, initial)

  useEffect(() => {
    if (!edition) return
    let active = true
    dispatch({ type: 'loading', source, edition })
    api.bboxes(source, edition).then(
      (data) => active && dispatch({ type: 'loaded', ...data }),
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
  }, [source, edition, state.reloadKey])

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
    if (!state.edition || !state.present) return
    await api.saveLocal(state.edition, state.present, state.rules)
    dispatch({ type: 'saved' })
  }, [state.edition, state.present, state.rules])

  const reload = useCallback(() => dispatch({ type: 'reload' }), [])

  const dirty =
    (state.present !== null && state.present !== state.saved) || state.rules !== state.savedRules

  return {
    status: state.status,
    error: state.error,
    source: state.source,
    edition: state.edition,
    base: state.base,
    canonical: state.present,
    rules: state.rules,
    dirty,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    edit,
    setRule,
    undo,
    redo,
    save,
    reload,
  }
}
