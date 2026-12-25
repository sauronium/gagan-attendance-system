'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_PARAMS, MODEL, computeTelemetry } from '../data/index';
import type { Telemetry } from '../data/types';
import type { art as Art } from './art';

const DIAL_MAX = 16000;
const TRAIN = MODEL.elementsPerVessel * 2; // a drop of feed passes five elements in stage 1, then five in stage 2

/** What element `n` (1–10 along the flow) sees, if every element recovers the same share. */
export function elementAt(n: number, t: Telemetry) {
  const tds = t.feedTDS / (1 - t.recoveryPct / 100) ** ((n - 1) / TRAIN);
  const osmotic = MODEL.osmoticCoeff * tds * ((t.temp + 273.15) / 298.15);
  return { tds, osmotic, net: Math.max(0, t.hpBar - osmotic - MODEL.systemLossBar) };
}

/**
 * The feed end of one RO vessel, drawn with the anatomy kit at the true 5:1 element proportion.
 * Slide the element out of the shell; the dial reads the salinity at the chosen position.
 */
export function VesselFigure({ telemetry, className }: { telemetry?: Telemetry; className?: string }) {
  const t = useMemo(() => telemetry ?? computeTelemetry(DEFAULT_PARAMS), [telemetry]);
  const uid = useId().replace(/[^\w-]/g, '');
  const [art, setArt] = useState<typeof Art | null>(null);
  const [apart, setApart] = useState(0.7);
  const [n, setN] = useState(1);
  const svg = useRef<SVGSVGElement>(null);
  const shown = useRef({ apart: 0.7, ppm: 0 });
  const e = elementAt(n, t);
  const ppm = Math.min(DIAL_MAX, e.tds);

  useEffect(() => { let live = true; import('./art').then((m) => { if (live) setArt(m.art); }); return () => { live = false; }; }, []);

  // Parts and needle ease toward their targets; attributes are written directly, React stays out of the loop
  useEffect(() => {
    const root = svg.current;
    if (!art || !root) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = (s: string) => root.querySelector(`[data-part="${s}"]`)!;
    const parts = (['element', 'cap', 'ring'] as const).map((k) => ({ g: el(k), hold: root.querySelector(`[data-hold="${k}"]`), d: art.move[k] }));
    const needle = el('needle');
    let raf = 0, last = 0;
    const draw = () => {
      const s = shown.current;
      // The ring leaves first, then the cap, then the element, as they do on the bench
      parts.forEach((p, i) => {
        const lag = [0.24, 0.1, 0][i], k = Math.max(0, (s.apart - lag) / (1 - lag)), x = (p.d[0] * k).toFixed(2), y = (p.d[1] * k).toFixed(2);
        p.g.setAttribute('transform', `translate(${x} ${y})`);
        p.hold?.setAttribute('transform', `translate(${-x} ${-y})`);
      });
      needle.setAttribute('d', art.needle[Math.round((s.ppm / DIAL_MAX) * (art.needle.length - 1))]);
    };
    const tick = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60, s = shown.current, k = calm ? 1 : 1 - Math.exp(-dt / 0.11);
      last = now;
      s.apart += (apart - s.apart) * k; s.ppm += (ppm - s.ppm) * k;
      const done = Math.abs(apart - s.apart) < 0.0006 && Math.abs(ppm - s.ppm) < 4;
      if (done) { s.apart = apart; s.ppm = ppm; }
      draw();
      if (!done) raf = requestAnimationFrame(tick);
    };
    draw();
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [art, apart, ppm]);

  const stage = n <= MODEL.elementsPerVessel ? 1 : 2;
  return (
    <figure className={`rop-vessel ${className ?? ''}`}>
      <figcaption>Inside one vessel</figcaption>
      <svg ref={svg} viewBox="24 20 560 258" role="img" aria-label="Feed end of a reverse osmosis pressure vessel on a stand. The retaining ring, end cap and one spiral-wound element slide out along the vessel's axis onto two rollers. A dial shows the salinity at the element.">
        {art ? (
          <>
            <defs>
              <clipPath id={`${uid}e`}><path data-hold="element" d={art.clipElement} /></clipPath>
              <clipPath id={`${uid}c`}><path data-hold="cap" d={art.clipCap} /></clipPath>
            </defs>
            <g dangerouslySetInnerHTML={{ __html: art.back }} />
            <g data-part="element"><g clipPath={`url(#${uid}e)`} dangerouslySetInnerHTML={{ __html: art.element }} /></g>
            <g data-part="cap"><g clipPath={`url(#${uid}c)`} dangerouslySetInnerHTML={{ __html: art.cap }} /></g>
            <g data-part="ring" dangerouslySetInnerHTML={{ __html: art.ring }} />
            <g dangerouslySetInnerHTML={{ __html: art.front }} />
            <path data-part="needle" className="rv-needle" />
          </>
        ) : null}
      </svg>
      <label>Draw out<input type="range" min={0} max={100} value={Math.round(apart * 100)} style={{ '--k': apart } as React.CSSProperties} onChange={(ev) => setApart(+ev.target.value / 100)} /></label>
      <label>Element {n} of {TRAIN}<input type="range" min={1} max={TRAIN} value={n} aria-valuetext={`Element ${n} of ${TRAIN}, stage ${stage}`} style={{ '--k': (n - 1) / (TRAIN - 1) } as React.CSSProperties} onChange={(ev) => setN(+ev.target.value)} /></label>
      <p aria-live="polite">
        Stage {stage}: the feed side is at <b>{Math.round(e.tds / 10) * 10 >= 1000 ? (Math.round(e.tds / 10) * 10).toLocaleString('en-US') : Math.round(e.tds)} ppm</b>, which leaves <b>{e.net.toFixed(1)} bar</b> to push water through. Assumes every element recovers an equal share.
      </p>
    </figure>
  );
}
