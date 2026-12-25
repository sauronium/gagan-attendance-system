'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { MACHINES, MODEL } from '../data/index';
import type { PlantMode, UnitId } from '../data/types';
import type { LineResult } from '../capacity/line';
import type { Plant } from './usePlant';
import { Icon } from './icons';
import { Slider } from './parts';

const GROUPS: { title: string; ids: UnitId[] }[] = [
  { title: 'Intake and pre-treatment', ids: ['raw-tank', 'feed-pump', 'pre-dosing', 'mmf-vessel', 'acf-vessel', 'ro-dosing', 'cartridge-filter'] },
  { title: 'Reverse osmosis', ids: ['hp-pump', 'ro-skid', 'plc-panel', 'cip-skid'] },
  { title: 'Product and reject', ids: ['post-treatment', 'ozone-skid', 'permeate-tank', 'brine-tank'] },
];

const MODES: { id: PlantMode; name: string; text: string }[] = [
  { id: 'production', name: 'Production', text: 'All stages running, product to TK-102' },
  { id: 'backwash', name: 'Filter backwash', text: 'Flow reversed through MGF-101 and ACF-101, to drain' },
  { id: 'cip', name: 'CIP clean', text: 'Cleaning solution looped through the RO vessels' },
];

type Tab = 'units' | 'operate' | 'capacity';

export function LeftPanel({ plant, radar, onFormulas }: { plant: Plant; radar: RefObject<HTMLCanvasElement | null>; onFormulas: () => void }) {
  const [tab, setTab] = useState<Tab>('units');
  const { state, run } = plant;
  const tabs: [Tab, string][] = [['units', 'Units'], ['operate', 'Operate'], ['capacity', 'Capacity']];
  return (
    <>
      <div className="rop-tabs" role="tablist" aria-label="Plant panel">
        {tabs.map(([id, name], i) => (
          <button
            key={id} role="tab" type="button" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!d) return;
              const n = tabs[(i + d + tabs.length) % tabs.length][0];
              setTab(n);
              (e.currentTarget.parentElement!.children[(i + d + tabs.length) % tabs.length] as HTMLElement).focus();
            }}
          >{name}</button>
        ))}
      </div>
      <div className="rop-scroll" role="tabpanel" aria-label={tabs.find((t) => t[0] === tab)![1]}>
        {/* The floor plan stays mounted so its canvas keeps one owner */}
        <div hidden={tab !== 'units'}>
          <UnitList plant={plant} />
          <section className="rop-block">
            <h3>Floor plan</h3>
            <canvas ref={radar} className="rop-radar" width={496} height={316} role="img" aria-label="Floor plan with your position. Click to move there." />
          </section>
        </div>
        {tab === 'operate' && (
          <>
            <section className="rop-block">
              <h3>Operating mode</h3>
              <div className="rop-modes" role="radiogroup" aria-label="Operating mode">
                {MODES.map((m) => {
                  const on = state.params.plantMode === m.id || (m.id === 'production' && state.params.plantMode === 'guided');
                  return (
                    <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => run((e) => e.set('plantMode', m.id))}>
                      <b>{m.name}</b><span>{m.text}</span>
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="rop-block">
              <h3>Process inputs</h3>
              <Slider label="Feed water TDS" unit="ppm" min={500} max={4000} step={50} value={state.params.feedTDS} design={MODEL.design.feedTDS} onChange={(v) => run((e) => e.set('feedTDS', v))} />
              <Slider label="HP pump pressure" unit="bar" min={8} max={22} step={0.1} value={state.params.hpPressure} design={MODEL.design.hpPressure} onChange={(v) => run((e) => e.set('hpPressure', v))} />
              <Slider label="Feed temperature" unit="°C" min={10} max={35} step={1} value={state.params.temperature} design={MODEL.design.temperature} onChange={(v) => run((e) => e.set('temperature', v))} />
              <button type="button" className="rop-link" onClick={onFormulas}><Icon n="fx" size={16} />See how these set every reading</button>
            </section>
            {state.telemetry.warnings.length > 0 && (
              <section className="rop-block" aria-live="polite">
                {state.telemetry.warnings.map((w) => <p key={w} className="rop-warn"><Icon n="warn" size={16} />{w}</p>)}
              </section>
            )}
          </>
        )}
        {tab === 'capacity' && <Capacity plant={plant} />}
      </div>
    </>
  );
}

function UnitList({ plant }: { plant: Plant }) {
  const { state, run } = plant;
  const list = useRef<HTMLDivElement>(null);
  const sel = state.selection.kind === 'machine' ? state.selection.id : null;
  useEffect(() => {
    const box = list.current?.closest('.rop-scroll'), row = list.current?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !row) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - b.height / 2;
  }, [sel]);
  return (
    <div ref={list}>
      {GROUPS.map((g) => (
        <section key={g.title} className="rop-units">
          <h3>{g.title}</h3>
          <ul>
            {g.ids.map((id) => {
              const m = MACHINES.find((x) => x.id === id)!;
              const v = m.getMetrics(state.telemetry)[0];
              return (
                <li key={id}>
                  <button
                    type="button" aria-current={sel === id || undefined} data-hover={state.hover?.id === id || undefined}
                    onClick={() => run((e) => e.select(id, { focus: true }))}
                    onPointerEnter={() => run((e) => e.setHover({ kind: 'machine', id }))} onPointerLeave={() => run((e) => e.setHover(null))}
                  >
                    <span className="rop-tag">{m.tag}</span>
                    <span className="rop-unit-name">{m.shortName}</span>
                    <span className="rop-unit-val" title={v.label}>{v.value}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const DEMAND = 1200;

function Capacity({ plant }: { plant: Plant }) {
  const { feedTDS, hpPressure, temperature } = plant.state.params;
  const [units, setUnits] = useState<Record<string, number>>({});
  const [demand, setDemand] = useState(DEMAND);
  const [res, setRes] = useState<LineResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // The run takes ~0.1 s, so wait for the inputs to settle before starting it
    const t = setTimeout(async () => {
      const { runLine } = await import('../capacity/line');
      if (live) setRes(runLine(plant.state.params, units, demand));
    }, 180);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedTDS, hpPressure, temperature, units, demand]);

  const neck = res?.stations.find((s) => s.id === res.bottleneck);
  const near = (v: number) => (Math.round(v / 5) * 5).toLocaleString('en-US');
  const gap = res ? res.perDay - demand : 0;
  return (
    <>
      <section className="rop-block rop-cap-head" aria-live="polite">
        <h3>Product water per day</h3>
        <p className="rop-big">{res ? `≈ ${near(res.perDay)}` : '…'} <small>m³/day</small></p>
        <label className="rop-demand">Target
          <input type="number" min={200} max={3000} step={50} value={demand} onChange={(e) => setDemand(Math.min(3000, Math.max(200, +e.target.value || DEMAND)))} /> m³/day
        </label>
        {neck && (
          <p className={gap < -4 ? 'rop-warn' : 'rop-ok'}>
            {gap < -4 ? `${near(-gap)} short of target.` : 'Target met.'} {neck.tag} sets the pace: it is working or stopped {Math.round((neck.busy + neck.down) * 100)}% of the time.
          </p>
        )}
      </section>
      <section className="rop-block">
        <h3>Where the time goes</h3>
        <div className="rop-keys"><i data-k="busy" />working<i data-k="down" />stopped<i data-k="wait" />waiting</div>
        <ul className="rop-line">
          {(res?.stations ?? []).map((s) => (
            <li key={s.id} data-neck={s.id === res!.bottleneck || undefined}>
              <button type="button" className="rop-line-main" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                <span className="rop-tag">{s.tag}</span><span>{s.name}</span>
                <span className="rop-bar" role="img" aria-label={`${Math.round(s.busy * 100)}% working, ${(s.down * 100).toFixed(1)}% stopped`}>
                  <i data-k="busy" style={{ width: `${s.busy * 100}%` }} /><i data-k="down" style={{ width: `${Math.max(s.down * 100, s.down > 0.002 ? 1.2 : 0)}%` }} />
                </span>
              </button>
              <span className="rop-step" role="group" aria-label={`${s.tag} units in parallel`}>
                <button type="button" aria-label="Remove one" disabled={s.units <= 1} onClick={() => setUnits((u) => ({ ...u, [s.id]: s.units - 1 }))}><Icon n="minus" size={14} /></button>
                <b>{s.units}</b>
                <button type="button" aria-label="Add one in parallel" disabled={s.units >= 4} onClick={() => setUnits((u) => ({ ...u, [s.id]: s.units + 1 }))}><Icon n="plus" size={14} /></button>
              </span>
              {open === s.id && <p className="rop-note">{s.rate.toFixed(1)} m³/h each. {s.basis}. {s.stop}.</p>}
            </li>
          ))}
        </ul>
        <p className="rop-note">Simulated over 12 days from the data-sheet rates and the live recovery. Figures marked typical or assumed are not from your plant; replace them before using this for sizing.</p>
      </section>
    </>
  );
}
