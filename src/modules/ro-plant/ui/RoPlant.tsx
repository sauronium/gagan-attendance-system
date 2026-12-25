'use client';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import type { PlantEngine, Quality } from '../engine/engine';
import { MACHINES } from '../data/index';
import type { PlantMode, SimParams, Telemetry, UnitId } from '../data/types';
import { BottomBar } from './BottomBar';
import { FormulasDialog, HelpDialog, SheetsDialog } from './Dialogs';
import { Inspector } from './Inspector';
import { LeftPanel } from './LeftPanel';
import { Pid } from './Pid';
import { VesselFigure } from '../anatomy/VesselFigure';
import { Icon } from './icons';
import { Segmented, Tool } from './parts';
import { usePlant, type Selection } from './usePlant';

export type PlantView = '3d' | 'split' | 'pid';

export interface ROPlantProps {
  /** Heading in the top bar. */
  title?: string;
  subtitle?: string;
  /** `full` is the whole workspace, `canvas` only the 3D view (still clickable). */
  ui?: 'full' | 'canvas';
  /** `auto` starts from the device and steps down if frames run long. */
  quality?: Quality;
  initialUnit?: UnitId;
  initialView?: PlantView;
  /** Starting inputs, for example `{ feedTDS: 2200, hpPressure: 16 }`. */
  params?: Partial<SimParams>;
  onUnitSelect?: (id: UnitId) => void;
  onPipeSelect?: (id: string) => void;
  onTelemetry?: (t: Telemetry, p: SimParams) => void;
  onReady?: (plant: ROPlantHandle) => void;
  className?: string;
  style?: CSSProperties;
}

export interface ROPlantHandle {
  select(id: UnitId, opts?: { focus?: boolean }): void;
  focus(id: UnitId): void;
  overview(): void;
  setInput(key: 'feedTDS' | 'hpPressure' | 'temperature', value: number): void;
  setMode(mode: PlantMode): void;
  setXRay(on: boolean): void;
  /** 0 is assembled, 1 fully apart. */
  setExplode(amount: number): void;
  walk(on: boolean): void;
  telemetry(): Telemetry | null;
  screenshot(): string | null;
  /** Escape hatch to the underlying engine. */
  readonly engine: PlantEngine | null;
}

export const ROPlant = forwardRef<ROPlantHandle, ROPlantProps>(function ROPlant(props, ref) {
  const { title = 'RO plant', subtitle = '50 m³/h two-stage reverse osmosis', ui = 'full', quality = 'auto', initialUnit = 'ro-skid', initialView = '3d', className, style } = props;
  const full = ui === 'full';
  const root = useRef<HTMLDivElement>(null);
  const radar = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<PlantView>(initialView);
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  const [sheet, setSheet] = useState<string | null>(null);
  const [fx, setFx] = useState(false);
  const [help, setHelp] = useState(false);
  const handle = useRef<ROPlantHandle>(null);

  // Below 1180 px the panels become drawers: close both when crossing over, open both on the way back
  const [narrow, setNarrow] = useState(false);
  const was = useRef(false);
  useEffect(() => {
    if (!root.current) return;
    const ro = new ResizeObserver(([e]) => {
      const now = e.contentRect.width < 1180;
      if (now === was.current) return;
      was.current = now;
      setNarrow(now); setLeft(!now); setRight(!now);
    });
    ro.observe(root.current);
    return () => ro.disconnect();
  }, []);

  const plant = usePlant({
    quality, initialUnit, params: props.params,
    onSelect: useCallback((s: Selection, reveal: boolean) => {
      if (reveal) { setRight(true); if (was.current) setLeft(false); }
      if (s.kind === 'machine') props.onUnitSelect?.(s.id as UnitId); else props.onPipeSelect?.(s.id);
    }, [props]),
    onTelemetry: props.onTelemetry,
    onReady: () => { if (handle.current) props.onReady?.(handle.current); },
  });
  const { state, run, engine } = plant;
  const p = state.params;

  const api = useCallback((): ROPlantHandle => ({
    select: (id, o) => run((e) => e.select(id, { focus: o?.focus ?? true })),
    focus: (id) => run((e) => e.focus(id)),
    overview: () => run((e) => e.overview()),
    setInput: (k, v) => run((e) => e.set(k, v)),
    setMode: (m) => run((e) => e.set('plantMode', m)),
    setXRay: (on) => run((e) => e.set('xrayMode', on)),
    setExplode: (k) => run((e) => { e.set('explodeAmount', Math.max(0.1, k)); e.set('explode3D', k > 0.01); }),
    walk: (on) => run((e) => e.setNav(on ? 'walk' : 'orbit')),
    telemetry: () => engine.current?.telemetry ?? null,
    screenshot: () => engine.current?.screenshot() ?? null,
    get engine() { return engine.current; },
  }), [run, engine]);
  handle.current ??= api();
  useImperativeHandle(ref, api, [api]);

  // Shortcuts act only while this component is in use, so they never steal keys from the host page
  const busy = !!sheet || fx || help;
  useEffect(() => {
    if (!full) return;
    const on = (e: KeyboardEvent) => {
      const el = root.current, at = e.target as HTMLElement;
      if (busy || !el || e.ctrlKey || e.metaKey || e.altKey || at.closest?.('input,select,textarea,[contenteditable]')) return;
      if (!el.contains(document.activeElement) && !el.matches(':hover')) return;
      const k: Record<string, () => void> = {
        KeyF: () => run((x) => x.setNav(x.nav === 'walk' ? 'orbit' : 'walk')), KeyO: () => run((x) => x.setNav('orbit')),
        KeyX: () => run((x) => x.toggle('xrayMode')), KeyT: () => run((x) => x.toggle('explode3D')), KeyL: () => run((x) => x.toggle('showLabels')), KeyP: () => run((x) => x.toggle('showParticles')),
        BracketLeft: () => run((x) => x.stepTour(-1)), BracketRight: () => run((x) => x.stepTour(1)), KeyH: () => setHelp(true),
        KeyE: () => { if (state.gaze) run((x) => x.select(state.gaze!)); },
      };
      k[e.code]?.();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [full, busy, run, state.gaze]);

  const canvas = (
    <div ref={plant.host} className="rop-stage" hidden={full && view === 'pid'}>
      <canvas ref={plant.canvas} aria-label={`${title}, interactive 3D model`} role="img" />
      {p.showLabels && (
        <div className="rop-labels" aria-hidden="true">
          {MACHINES.map((m) => <span key={m.id} data-on={state.selection.id === m.id || undefined} ref={(el) => { const e = engine.current; if (!e) return; if (el) e.labels.set(m.id, el); else e.labels.delete(m.id); }}><b>{m.tag}</b>{m.shortName}</span>)}
        </div>
      )}
      {state.status !== 'ready' && (
        <div className="rop-loading" role="status">
          {state.status === 'failed'
            ? <p>The 3D view needs WebGL 2, which this browser or device did not provide. The process diagram and data still work.</p>
            : <><p>Building the plant</p><i style={{ '--k': state.progress } as CSSProperties} /></>}
        </div>
      )}
      {state.nav === 'walk' && state.status === 'ready' && (
        <>
          <i className="rop-cross" />
          <div className="rop-pad" role="group" aria-label="Walk">
            {([['up', 0, 1, 'M12 6v12M7 11l5-5 5 5'], ['left', -1, 0, 'M18 12H6M11 7l-5 5 5 5'], ['down', 0, -1, 'M12 18V6M7 13l5 5 5-5'], ['right', 1, 0, 'M6 12h12M13 7l5 5-5 5']] as const).map(([n, x, z, d]) => (
              <button key={n} type="button" data-dir={n} aria-label={`Walk ${n === 'up' ? 'forward' : n === 'down' ? 'back' : n}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); run((q) => q.walkPad(x, z)); }} onPointerUp={() => run((q) => q.walkPad(0, 0))} onPointerCancel={() => run((q) => q.walkPad(0, 0))}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  if (!full) return <div ref={root} className={`rop rop-bare ${className ?? ''}`} style={style}>{canvas}</div>;

  return (
    <div ref={root} className={`rop ${className ?? ''}`} style={style} data-view={view} data-left={left || undefined} data-right={right || undefined} data-narrow={narrow || undefined}>
      <header className="rop-top">
        <button type="button" className="rop-icon-btn" aria-label="Plant panel" aria-expanded={left} onClick={() => { setLeft(!left); if (!left && narrow) setRight(false); }}><Icon n="panel" /></button>
        <div className="rop-title"><h1>{title}</h1><p>{subtitle}</p></div>
        <Segmented label="View" value={view} onChange={setView} options={[{ id: '3d', label: '3D' }, { id: 'split', label: 'Split' }, { id: 'pid', label: 'Diagram' }]} />
        <div className="rop-top-right">
          <button type="button" className="rop-btn" data-main disabled={state.status !== 'ready'} onClick={() => run((e) => { if (view === 'pid') setView('split'); e.set('plantMode', p.plantMode === 'guided' ? 'production' : 'guided'); })}><Icon n="route" /><span>{p.plantMode === 'guided' ? 'End tour' : 'Follow the water'}</span></button>
          <button type="button" className="rop-btn" aria-label="Teardown sheets" onClick={() => setSheet('ro-vessel')}><Icon n="sheets" /><span>Teardown sheets</span></button>
          <button type="button" className="rop-icon-btn" aria-label="Formulas" title="Formulas" onClick={() => setFx(true)}><Icon n="fx" /></button>
          <button type="button" className="rop-icon-btn" aria-label="Controls" title="Controls (H)" onClick={() => setHelp(true)}><Icon n="help" /></button>
          <button type="button" className="rop-icon-btn" aria-label="Details panel" aria-expanded={right} onClick={() => { setRight(!right); if (!right && narrow) setLeft(false); }}><Icon n="panelR" /></button>
        </div>
      </header>

      <aside className="rop-left" aria-label="Plant" inert={!left}><LeftPanel plant={plant} radar={radar} onFormulas={() => setFx(true)} /></aside>

      <main className="rop-main">
        <div className="rop-tools" role="toolbar" aria-label="3D view" hidden={view === 'pid'}>
          <Segmented label="Camera" value={state.nav} onChange={(m) => run((e) => e.setNav(m))} options={[{ id: 'orbit', label: 'Orbit', icon: 'orbit' }, { id: 'walk', label: 'Walk', icon: 'walk' }]} />
          <Tool icon="xray" label="X-ray" hint="X" on={p.xrayMode} onClick={() => run((e) => e.toggle('xrayMode'))} />
          <Tool icon="explode" label="Explode" hint="T" on={p.explode3D} onClick={() => run((e) => e.toggle('explode3D'))} />
          {p.explode3D && <input type="range" className="rop-spread" min={0.1} max={1.4} step={0.02} value={p.explodeAmount} aria-label="Explode distance" style={{ '--k': (p.explodeAmount - 0.1) / 1.3 } as CSSProperties} onChange={(e) => run((x) => x.set('explodeAmount', +e.target.value))} />}
          <Tool icon="flow" label="Flow" hint="P" on={p.showParticles} onClick={() => run((e) => e.toggle('showParticles'))} />
          <Tool icon="label" label="Labels" hint="L" on={p.showLabels} onClick={() => run((e) => e.toggle('showLabels'))} />
          <span className="rop-grow" />
          {state.nav === 'walk'
            ? <button type="button" className="rop-btn" onClick={() => run((e) => e.walkCatwalk())}>Go to catwalk</button>
            : <Tool icon="home" label="Whole plant" onClick={() => run((e) => e.overview())} />}
        </div>
        <div className="rop-views">
          {canvas}
          <Pid plant={plant} radar={radar} shown={view !== '3d'} />
        </div>
        <footer className="rop-bottom"><BottomBar plant={plant} /></footer>
      </main>

      <aside className="rop-right" aria-label="Details" inert={!right}>
        <button type="button" className="rop-icon-btn rop-right-close" aria-label="Close details" onClick={() => setRight(false)}><Icon n="close" /></button>
        <Inspector plant={plant} onSheet={setSheet} figure={state.selection.id === 'ro-skid' ? <VesselFigure telemetry={state.telemetry} /> : undefined} />
      </aside>

      <SheetsDialog id={sheet} onChange={setSheet} onClose={() => setSheet(null)} />
      <FormulasDialog open={fx} onClose={() => setFx(false)} t={state.telemetry} p={p} />
      <HelpDialog open={help} onClose={() => setHelp(false)} />
    </div>
  );
});
