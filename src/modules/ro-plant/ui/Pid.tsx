'use client';
import { useEffect, useRef, type RefObject } from 'react';
import type { Plant } from './usePlant';
import { Schematic2D } from './schematic2d';
import { Icon } from './icons';

interface Sheet { update(dt: number, p: unknown, t: unknown, v: unknown, w: unknown): void; setHighlights(a: string | null, b: string | null, c: string | null): void; zoomBy(f: number): void; resetView(): void; dispose(): void }
const LEGEND: [string, string][] = [['#0ea5e9', 'Pre-treatment'], ['#d97706', 'Dosing'], ['#2563eb', 'HP feed'], ['#0891b2', 'Product'], ['#ea580c', 'Reject'], ['#4f46e5', 'Ozone']];

/** The P&ID, driven by the engine's frame callback so both views always show the same instant. */
export function Pid({ plant, radar, shown }: { plant: Plant; radar: RefObject<HTMLCanvasElement | null>; shown: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<Sheet | null>(null);
  const { state, run, engine } = plant;
  const ready = state.status === 'ready';
  const sel = state.selection;

  useEffect(() => {
    const e = engine.current;
    if (!ready || !e || !box.current) return;
    const s = new (Schematic2D as unknown as new (el: HTMLElement, radar: HTMLCanvasElement | null, cb: object) => Sheet)(box.current, radar.current, {
      onHoverMachine: (id: string | null) => e.setHover(id ? { kind: 'machine', id } : null),
      onHoverPipe: (id: string | null) => e.setHover(id ? { kind: 'pipe', id } : null),
      onSelectMachine: (id: string) => e.select(id, { focus: true }),
      onSelectPipe: (id: string) => e.selectPipe(id),
      onRadarTeleport: (x: number, z: number) => e.goTo(x, z),
    });
    sheet.current = s;
    let wait = 0;
    e.onFrame = (dt) => {
      wait += dt;
      if (wait < 1 / 31) return; // 30 Hz is plenty for dashes and the position marker
      s.update(wait, e.params, e.telemetry, e.viewer(), e.world);
      wait = 0;
    };
    return () => { e.onFrame = null; s.dispose(); sheet.current = null; };
  }, [ready, engine, radar]);

  useEffect(() => {
    sheet.current?.setHighlights(sel.kind === 'machine' ? sel.id : null, state.hover?.kind === 'machine' ? state.hover.id : null, state.hover?.kind === 'pipe' ? state.hover.id : sel.kind === 'pipe' ? sel.id : null);
  }, [sel, state.hover, ready]);

  return (
    <section className="rop-pid" hidden={!shown} aria-label="Process diagram">
      <header>
        <h2>Process diagram</h2>
        <ul>{LEGEND.map(([c, n]) => <li key={n}><i style={{ background: c }} />{n}</li>)}</ul>
        <div>
          <button type="button" className="rop-icon-btn" aria-label="Zoom out" onClick={() => sheet.current?.zoomBy(0.85)}><Icon n="minus" /></button>
          <button type="button" className="rop-icon-btn" aria-label="Zoom in" onClick={() => sheet.current?.zoomBy(1.18)}><Icon n="plus" /></button>
          <button type="button" className="rop-btn" onClick={() => { sheet.current?.resetView(); run((e) => e.overview()); }}>Fit</button>
        </div>
      </header>
      <div ref={box} className="rop-pid-box" />
    </section>
  );
}
