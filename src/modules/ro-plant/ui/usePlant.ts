'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Hover, NavMode, PlantEngine, Quality } from '../engine/engine';
import { DEFAULT_PARAMS, computeTelemetry } from '../data/index';
import type { SimParams, Telemetry, UnitId } from '../data/types';

export type Selection = { kind: 'machine' | 'pipe'; id: string };

export interface PlantState {
  status: 'loading' | 'ready' | 'failed';
  progress: number;
  params: SimParams;
  telemetry: Telemetry;
  selection: Selection;
  hover: Hover;
  nav: NavMode;
  tour: number;
  gaze: string | null;
  locked: boolean;
}

interface Options {
  quality: Quality;
  initialUnit: UnitId;
  params?: Partial<SimParams>;
  onSelect?: (s: Selection, reveal: boolean) => void;
  onReady?: (e: PlantEngine) => void;
  onTelemetry?: (t: Telemetry, p: SimParams) => void;
}

/** Owns the engine's life cycle and mirrors its state into React. three.js loads with it, on mount. */
export function usePlant(opts: Options) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<PlantEngine | null>(null);
  const latest = useRef(opts);
  useEffect(() => { latest.current = opts; });

  const [state, setState] = useState<PlantState>(() => {
    const params = { ...DEFAULT_PARAMS, ...opts.params };
    return {
      status: 'loading', progress: 0.05, params, telemetry: computeTelemetry(params),
      selection: { kind: 'machine', id: opts.initialUnit }, hover: null, nav: 'orbit', tour: -1, gaze: null, locked: false,
    };
  });

  useEffect(() => {
    let live = true;
    const put = (p: Partial<PlantState>) => { if (live) setState((s) => ({ ...s, ...p })); };
    (async () => {
      const { PlantEngine } = await import('../engine/engine');
      if (!live || !canvas.current || !host.current) return;
      const o = latest.current;
      const e = new PlantEngine(canvas.current, host.current, {
        quality: o.quality, params: o.params, initialUnit: o.initialUnit,
        on: {
          params: (params, telemetry) => { put({ params, telemetry }); latest.current.onTelemetry?.(telemetry, params); },
          hover: (hover) => put({ hover }),
          select: (selection, reveal) => { put({ selection }); latest.current.onSelect?.(selection, reveal); },
          nav: (nav) => put({ nav }),
          tour: (tour) => put({ tour }),
          gaze: (gaze) => put({ gaze }),
          lock: (locked) => put({ locked }),
        },
      });
      engine.current = e;
      if (!(await e.start((progress) => put({ progress })))) return;
      put({ status: 'ready' });
      latest.current.onReady?.(e);
      latest.current.onTelemetry?.(e.telemetry, e.params);
    })().catch((err) => { console.error('[ro-plant]', err); put({ status: 'failed' }); });
    return () => { live = false; engine.current?.dispose(); engine.current = null; };
  }, []);

  /** Run a command on the engine once it exists. */
  const run = useCallback((f: (e: PlantEngine) => void) => { if (engine.current) f(engine.current); }, []);
  return useMemo(() => ({ host, canvas, engine, state, run }), [state, run]);
}
export type Plant = ReturnType<typeof usePlant>;
