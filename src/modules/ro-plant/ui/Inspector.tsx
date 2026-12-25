'use client';
import { useState, type ReactNode } from 'react';
import { TEARDOWN_BY_MACHINE, TEARDOWN_SHEETS, machineById, pipeById } from '../data/index';
import type { Metric } from '../data/types';
import type { Plant } from './usePlant';
import { Icon } from './icons';

const MODE_NAMES: Record<string, string> = { production: 'Production', guided: 'Guided tour', backwash: 'Backwash', cip: 'CIP clean' };
const unitName = (id: string) => { const m = machineById(id); return m ? `${m.tag} ${m.shortName}` : id === 'drain' ? 'Floor drain' : id; };

const Metrics = ({ items }: { items: Metric[] }) => (
  <dl className="rop-metrics">{items.map((m) => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd><dd className="rop-sub">{m.unit}</dd></div>)}</dl>
);
const Specs = ({ rows }: { rows: [string, string][] }) => (
  <table className="rop-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
);
function Fold({ title, children, start = false }: { title: string; children: ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(start);
  return <details className="rop-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>{title}</summary>{open && children}</details>;
}

export function Inspector({ plant, onSheet, figure }: { plant: Plant; onSheet: (id: string) => void; figure?: ReactNode }) {
  const { state, run } = plant;
  const { selection: sel, telemetry: t } = state;

  if (sel.kind === 'pipe') {
    const p = pipeById(sel.id)!;
    const i = p.getInfo(t), live = p.modes.includes(state.params.plantMode), [mat, size] = p.material.split('•').map((s) => s.trim());
    return (
      <div className="rop-scroll" key={sel.id}>
        <header className="rop-insp-head">
          <p className="rop-tagline"><i className="rop-swatch" style={{ background: p.hex }} />{p.tag}</p>
          <h2>{p.name}</h2>
          <p>Carries {p.fluidType.toLowerCase()} from {unitName(p.from)} to {unitName(p.to)}.</p>
        </header>
        <Metrics items={[
          { label: 'Flow', value: live ? i.flow : 'No flow', unit: live ? 'now' : `in ${MODE_NAMES[state.params.plantMode].toLowerCase()} mode` },
          { label: 'Pressure', value: live ? i.press : '0 bar', unit: 'gauge' }, { label: 'Dissolved solids', value: i.tds, unit: 'TDS' }, { label: 'Note', value: i.extra.split('•')[0].trim(), unit: i.extra.split('•').slice(1).join(' · ').trim() },
        ]} />
        <section className="rop-block"><h3>Line data</h3>
          <Specs rows={[['Material', mat], ['Size', size || '—'], ['From', unitName(p.from)], ['To', unitName(p.to)], ['Runs in', p.modes.map((m) => MODE_NAMES[m]).join(', ')]]} />
        </section>
      </div>
    );
  }

  const m = machineById(sel.id)!;
  const link = TEARDOWN_BY_MACHINE[m.id];
  const more = (link?.also ?? []).map((r) => (typeof r === 'string' ? TEARDOWN_SHEETS.find((s) => s.id === r)! : r));
  return (
    <div className="rop-scroll" key={sel.id}>
      <header className="rop-insp-head">
        <p className="rop-tagline">{m.tag}<span>{m.stageLabel}</span></p>
        <h2>{m.name}</h2>
        <p>{m.summary}</p>
      </header>
      <Metrics items={m.getMetrics(t)} />
      <div className="rop-actions">
        <button type="button" onClick={() => run((e) => e.focus(m.id))}><Icon n="target" />Focus</button>
        <button type="button" onClick={() => run((e) => e.walkTo(m.id))}><Icon n="walk" />Walk here</button>
        <button type="button" aria-pressed={state.params.xrayMode} onClick={() => run((e) => { e.toggle('xrayMode'); if (e.params.xrayMode) e.focus(m.id); })}><Icon n="xray" />X-ray</button>
      </div>
      {figure}
      {link && (
        <section className="rop-block"><h3>Teardown sheets</h3>
          <ul className="rop-sheets">
            {[link, ...more].map((s) => <li key={s.id + s.label}><button type="button" onClick={() => onSheet(s.id)}><Icon n="sheets" size={16} />{s.label}</button></li>)}
          </ul>
        </section>
      )}
      <Fold title="How it works" start><p>{m.principle}</p></Fold>
      <Fold title="Inside, in X-ray"><p>{m.cutawayInfo}</p></Fold>
      <Fold title="Specifications" start><Specs rows={Object.entries(m.specs)} /></Fold>
      <Fold title="Maintenance"><p>{m.maintenance}</p></Fold>
    </div>
  );
}
