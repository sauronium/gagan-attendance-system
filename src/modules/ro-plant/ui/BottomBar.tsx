'use client';
import { TOUR_STEPS, machineById, pipeById } from '../data/index';
import type { Plant } from './usePlant';
import { Icon } from './icons';

/** Live readings, or the narrated water journey while a tour runs. */
export function BottomBar({ plant }: { plant: Plant }) {
  const { state, run } = plant;
  const { params: p, telemetry: t, hover } = state;
  if (p.plantMode === 'guided') {
    const step = TOUR_STEPS[Math.max(0, state.tour)];
    return (
      <div className="rop-tour">
        <div className="rop-tour-keys">
          <button type="button" className="rop-icon-btn" aria-label="Previous step" disabled={state.tour <= 0} onClick={() => run((e) => e.stepTour(-1))}><Icon n="prev" /></button>
          <button type="button" className="rop-icon-btn" data-main aria-label={p.playing ? 'Pause' : 'Play'} onClick={() => run((e) => { if (!p.playing && p.flowProgress >= 1) e.seek(0.02); e.set('playing', !p.playing); })}><Icon n={p.playing ? 'pause' : 'play'} /></button>
          <button type="button" className="rop-icon-btn" aria-label="Next step" disabled={state.tour >= TOUR_STEPS.length - 1} onClick={() => run((e) => e.stepTour(1))}><Icon n="next" /></button>
        </div>
        <div className="rop-tour-text" aria-live="polite">
          <h3>{step.title}</h3>
          <p>{step.narration}</p>
        </div>
        <div className="rop-scrub">
          <input type="range" min={0} max={1000} value={Math.round(p.flowProgress * 1000)} aria-label="Position in the water journey" style={{ '--k': p.flowProgress } as React.CSSProperties} onChange={(e) => run((x) => x.seek(+e.target.value / 1000))} />
          <div aria-hidden="true">{TOUR_STEPS.map((s) => <i key={s.progress} data-done={p.flowProgress >= s.progress - 0.06 || undefined} style={{ left: `${s.progress * 100}%` }} />)}</div>
        </div>
        <button type="button" className="rop-btn" onClick={() => run((e) => { e.set('plantMode', 'production'); e.overview(); })}>End tour</button>
      </div>
    );
  }
  const m = hover?.kind === 'machine' ? machineById(hover.id) : null, pipe = hover?.kind === 'pipe' ? pipeById(hover.id) : null;
  const gaze = state.gaze ? machineById(state.gaze) : null;
  // The HP pumps and RO are off in backwash and CIP, so their readings mean nothing there
  const on = (v: string) => (p.plantMode === 'production' ? v : '–');
  const items: [string, string, string][] = [
    ['Feed', String(t.feedFlow), 'm³/h'], ['HP pressure', on(t.hpBar.toFixed(1)), 'bar'], ['Recovery', on(String(t.recoveryPct)), '%'], ['Product', String(t.permeateFlow), 'm³/h'],
    ['Product TDS', on(String(t.permeateTDS)), 'ppm'], ['Reject TDS', on(t.brineTDS.toLocaleString('en-US')), 'ppm'], ['Energy', on(String(t.specificEnergy)), 'kWh/m³'],
  ];
  return (
    <div className="rop-readings">
      <p className="rop-hover" data-walk={state.nav === 'walk' || undefined}>
        {state.nav === 'walk'
          ? gaze ? <><b>{gaze.tag}</b> press E to inspect</> : <span>{state.locked ? 'Esc frees the mouse' : 'WASD moves, drag to look'}</span>
          : m ? <><b>{m.tag}</b> {m.shortName}</> : pipe ? <><i className="rop-swatch" style={{ background: pipe.hex }} /><b>{pipe.tag}</b> {pipe.name}</> : <span>Point to identify</span>}
      </p>
      <dl>{items.map(([k, v, u]) => <div key={k}><dt>{k}</dt><dd>{v} <small>{u}</small></dd></div>)}</dl>
    </div>
  );
}
