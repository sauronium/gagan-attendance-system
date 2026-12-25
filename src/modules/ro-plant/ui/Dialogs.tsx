'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MODEL as M, TEARDOWN_SHEETS } from '../data/index';
import type { SimParams, Telemetry } from '../data/types';
import { Icon } from './icons';
import { Dialog } from './parts';
import { drawing, type SheetView } from '../sheets/prebuilt';

export function SheetsDialog({ id, onChange, onClose }: { id: string | null; onChange: (id: string) => void; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [labels, setLabels] = useState(true);
  const [first, setFirst] = useState<string | null>(null);

  useEffect(() => {
    if (!id || url) return;
    let live = true;
    void drawing(id, 'exploded'); // fetched alongside the viewer, not after it
    import('../sheets/html').then(({ default: html }) => { if (live) { setFirst(id); setUrl(URL.createObjectURL(// The sheets follow the system theme by default; start them light to match this interface
      new Blob([html.replace("let mode = 'system';", "let mode = 'light';").replace('<head>', '<head><script>globalThis.TEARDOWN_PREBUILT = true;</script>')], { type: 'text/html' }))); } });
    return () => { live = false; };
  }, [id, url]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const send = useCallback((value: boolean) => frame.current?.contentWindow?.postMessage({ type: 'teardown:labels', value }, '*'), []);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data) return;
      if (e.data.type === 'teardown:need') {
        const { id: sheet, view } = e.data as { id: string; view: SheetView }, viewer = frame.current.contentWindow;
        void drawing(sheet, view).then((markup) => {
          viewer?.postMessage({ type: 'teardown:svg', id: sheet, view, markup }, '*');
          // Have the other view ready for the Exploded / Assembled switch
          void drawing(sheet, view === 'exploded' ? 'assembled' : 'exploded');
        });
      }
      if (e.data.type === 'teardown:labels-changed') setLabels(!!e.data.value);
      if (e.data.type === 'teardown:drawing') { onChange(e.data.id); if (e.data.labels !== labels) send(labels); }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [labels, onChange, send]);
  // The viewer switches drawing on hash changes, so moving between sheets never reloads it
  useEffect(() => {
    const w = frame.current?.contentWindow;
    if (id && url && w && w.location.href !== 'about:blank' && w.location.hash !== `#${id}`) w.location.hash = id;
  }, [id, url]);

  const i = TEARDOWN_SHEETS.findIndex((s) => s.id === id), n = TEARDOWN_SHEETS.length;
  const groups = useMemo(() => [...new Set(TEARDOWN_SHEETS.map((s) => s.group))], []);
  const go = (d: number) => onChange(TEARDOWN_SHEETS[(i + d + n) % n].id);
  return (
    <Dialog open={!!id} onClose={() => { setUrl(null); onClose(); }} title="Teardown sheets" wide actions={
      <div className="rop-sheet-nav">
        <button type="button" className="rop-icon-btn" aria-label="Previous sheet" onClick={() => go(-1)}><Icon n="prev" /></button>
        <select aria-label="Sheet" value={id ?? ''} onChange={(e) => onChange(e.target.value)}>
          {groups.map((g) => <optgroup key={g} label={g}>{TEARDOWN_SHEETS.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</optgroup>)}
        </select>
        <button type="button" className="rop-icon-btn" aria-label="Next sheet" onClick={() => go(1)}><Icon n="next" /></button>
        <button type="button" className="rop-tool" aria-pressed={labels} onClick={() => { setLabels(!labels); send(!labels); }}><Icon n="label" /><span>Labels</span></button>
      </div>
    }>
      {url && first ? <iframe ref={frame} className="rop-frame" title="Teardown sheet" src={`${url}#${first}`} /> : <p className="rop-frame rop-wait">Opening the sheet…</p>}
    </Dialog>
  );
}

const f1 = (v: number) => v.toFixed(1), f2 = (v: number) => v.toFixed(2);

export function FormulasDialog({ open, onClose, t, p }: { open: boolean; onClose: () => void; t: Telemetry; p: SimParams }) {
  const T = p.temperature, producing = p.plantMode === 'production' || p.plantMode === 'guided';
  const raw = M.design.recovery * (t.ndpBar / M.designNDP) * t.tcf ** M.tcfRecoveryExponent;
  const clamp = raw > M.recoveryMax ? `, capped at ${M.recoveryMax * 100}%` : raw < M.recoveryMin ? `, held at ${M.recoveryMin * 100}%` : '';
  const sub = (s: string) => <sub>{s}</sub>, sup = (s: string) => <sup>{s}</sup>;
  const rows: [string, ReactNode, ReactNode, string, string][] = [
    ['Temperature correction', <>TCF = e{sup('2640 × (1/298.15 − 1/(T + 273.15))')}</>, <>T = {T} °C</>, f2(t.tcf), 'Warm water is thinner, so the membrane passes more of it. TCF is 1.00 at 25 °C.'],
    ['Osmotic pressure', <>π = 0.00078 × TDS × 2.4 × (T + 273.15) / 298.15</>, <>0.00078 × {p.feedTDS} × 2.4 × {f2((T + 273.15) / 298.15)}</>, `${f2(t.osmoticBar)} bar`, 'About 0.78 bar per 1,000 ppm. The 2.4 allows for the feed getting saltier along the vessels.'],
    ['Net driving pressure', <>NDP = P{sub('HP')} − π − 1.4</>, <>{f1(p.hpPressure)} − {f2(t.osmoticBar)} − 1.4</>, `${f2(t.ndpBar)} bar`, 'What is left to push water through the membrane. One more bar on the pump is one more bar here.'],
    ['Recovery', <>R = 75% × (NDP / NDP{sub('design')}) × TCF{sup('0.65')}</>, <>75% × ({f2(t.ndpBar)} / {f2(M.designNDP)}) × {f2(t.tcf)}{sup('0.65')} = {f1(raw * 100)}%{clamp}</>, `${t.recoveryPct}%`, 'Scaled to the nameplate point, so the design inputs give exactly 75%.'],
    ['Permeate and reject', <>Q{sub('p')} = Q{sub('feed')} × R, Q{sub('r')} = Q{sub('feed')} − Q{sub('p')}</>, <>{t.feedFlow} × {f2(t.recoveryPct / 100)}</>, `${t.permeateFlow} / ${t.brineFlow} m³/h`, `Feed flow is fixed by the feed pump. Membrane area is ${M.membraneCount} elements × ${M.elementAreaM2} m².`],
    ['Salt passage', <>SP = 1.2% × 1.03{sup('(T − 25)')} × NDP{sub('design')} / max(4, NDP)</>, <>1.2% × {f2(1.03 ** (T - 25))} × {f2(M.designNDP)} / {f2(Math.max(4, t.ndpBar))} = {f2(t.saltPassagePct)}%</>, `${t.saltRejectionPct}% rejected`, 'Salt leaks at a rate that ignores pressure, so more pressure dilutes it.'],
    ['Permeate TDS', <>C{sub('p')} = C{sub('feed')} × (1 − rejection)</>, <>{p.feedTDS} × {(1 - t.saltRejectionPct / 100).toFixed(4)}</>, `${t.permeateTDS} ppm`, ''],
    ['Reject TDS', <>C{sub('r')} = (Q{sub('f')}C{sub('f')} − Q{sub('p')}C{sub('p')}) / Q{sub('r')}</>, producing ? <>({t.feedFlow} × {p.feedTDS} − {t.permeateFlow} × {t.permeateTDS}) / {t.brineFlow}</> : <>no separation in this mode</>, `${t.brineTDS} ppm`, 'Mass balance: salt that does not reach the product leaves with the reject.'],
    ['HP pump power', <>P = Q{sub('feed')} × P{sub('HP')} / 36 / 0.78</>, <>{t.feedFlow} × {f1(p.hpPressure)} / 36 / 0.78</>, `${t.hpPumpKW} kW`, '0.78 is pump and motor efficiency.'],
    ['Specific energy', <>all pumps and auxiliaries / Q{sub('p')}</>, <>({t.feedPumpKW} + {t.hpPumpKW} + {t.cipPumpKW} + {t.auxKW}) / {t.permeateFlow || '—'}</>, `${t.specificEnergy} kWh/m³`, 'Auxiliaries: dosing, UV, ozone and controls.'],
  ];
  return (
    <Dialog open={open} onClose={onClose} title="How the readings are calculated">
      <div className="rop-dialog-body">
        {!producing && <p className="rop-warn"><Icon n="warn" size={16} />The RO is not producing in this mode, so recovery, permeate and HP power read zero.</p>}
        <ol className="rop-fx">
          {rows.map(([name, f, w, r, note]) => (
            <li key={name}><h3>{name}</h3><output>{r}</output><p className="rop-formula">{f}</p><p className="rop-work">{w}</p>{note && <p>{note}</p>}</li>
          ))}
        </ol>
      </div>
    </Dialog>
  );
}

const KEYS: [string, string][] = [
  ['Drag', 'Orbit'], ['Right-drag', 'Pan'], ['Scroll', 'Zoom'], ['Click', 'Select a unit or pipe'], ['Double-click', 'Fly to a unit'],
  ['F', 'Walk or orbit'], ['X', 'X-ray'], ['T', 'Explode'], ['P', 'Pipe flow'], ['L', 'Name labels'], ['[ and ]', 'Previous or next tour step'],
  ['W A S D', 'Move while walking'], ['Shift', 'Walk faster'], ['Space, C', 'Jump, crouch'], ['E', 'Inspect what you face'],
];
export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Controls">
      <div className="rop-dialog-body"><dl className="rop-help">{KEYS.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl></div>
    </Dialog>
  );
}
