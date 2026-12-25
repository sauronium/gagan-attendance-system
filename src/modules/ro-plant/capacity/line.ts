import { FS } from './des';
import { DEFAULT_PARAMS, MODEL, computeTelemetry } from '../data/index';
import type { SimParams } from '../data/types';

/**
 * The plant as a production line, one token per cubic metre. Continuous treatment maps onto the
 * factory engine like this: a unit's cycle time is the seconds it needs per m³, planned stops
 * (backwash, change-over, cleaning) are its downtime, and the reject stream is the RO's "scrap".
 */
export interface LineStation {
  id: string; tag: string; name: string;
  /** m³/h one unit can pass */
  rate: number;
  units: number;
  basis: string;
  stop: string;
}

const H = 3600;
/** Stops rarer than this are averaged into the rate; sampling one 8 h clean in a 12-day run is just noise. */
const RARE_H = 200;
const DAYS = 12;
const availability = (d: Def) => d.everyH / (d.everyH + d.forH);
const FILTER_AREA = Math.PI * 1.05 ** 2; // Ø 2.1 m vessels
const FILTER_RATE = 19.2 * FILTER_AREA;  // 19.2 m/h from the MGF-101 data sheet

interface Def extends Omit<LineStation, 'units'> { everyH: number; forH: number; yield?: boolean }

const DEFS: Def[] = [
  { id: 'feed', tag: 'P-101', name: 'Feed pumps', rate: 68, everyH: 2000, forH: 0.05, basis: 'Data sheet: 68 m³/h duty', stop: 'Duty to standby change-over, 3 min (typical)' },
  { id: 'mgf', tag: 'MGF-101', name: 'Multimedia filter', rate: FILTER_RATE, everyH: 24, forH: 20 / 60, basis: 'Data sheet: 19.2 m/h over a Ø 2.1 m bed', stop: 'Backwash 15 min + rinse 5 min, daily (typical)' },
  { id: 'acf', tag: 'ACF-101', name: 'Carbon filter', rate: FILTER_RATE, everyH: 168, forH: 20 / 60, basis: 'Same vessel size and velocity as MGF-101', stop: 'Backwash 20 min, weekly' },
  { id: 'cf', tag: 'CF-101/102', name: 'Micron filters', rate: 7 * 4 * 2.45, everyH: 60 * 24, forH: 0.5, basis: '7 × 40″ elements at 2.45 m³/h per 10″ (typical)', stop: 'Element change, 30 min every 60 days (typical)' },
  { id: 'hpp', tag: 'HPP-101', name: 'HP pumps', rate: 68, everyH: 2000, forH: 0.05, basis: 'Matched to the P-101 duty', stop: 'Duty to standby change-over, 3 min (typical)' },
  { id: 'ro', tag: 'RO-101', name: 'RO array', rate: MODEL.feedFlowNominal, everyH: 90 * 24, forH: 8, basis: 'Design feed 66.7 m³/h; product share is the live recovery', stop: 'CIP clean, 8 h every 90 days (typical)', yield: true },
  { id: 'uv', tag: 'UV-101', name: 'UV steriliser', rate: 55, everyH: 8760, forH: 4, basis: '50 m³/h product plus 10 % margin (assumed)', stop: 'Lamp change, 4 h a year (typical)' },
];

export interface LineResult {
  perDay: number;
  bottleneck: string;
  stations: (LineStation & { busy: number; down: number; blocked: number; starved: number; effective: number })[];
}

export function lineSpec(p: SimParams, units: Record<string, number>, demand: number) {
  const producing = { ...p, plantMode: 'production' as const };
  const recovery = computeTelemetry(producing).recoveryPct / 100;
  return {
    id: 'ro-plant', title: 'RO plant water line',
    product: { name: 'm³', unit: 'm³', perToken: 1 },
    demand: { perDay: demand },
    calendar: { shifts: 3, hoursPerShift: 8, startHour: 6 },
    sizing: { targetUtil: 1 }, release: 'capacity', seed: 11,
    stations: DEFS.map((d) => ({
      id: d.id, name: d.name, machine: 'tank', ct: H / (d.rate * (d.everyH > RARE_H ? availability(d) : 1)), cv: 0.02, buffer: 2, servers: units[d.id] ?? 1,
      mtbf: d.everyH > RARE_H ? 0 : d.everyH * H, mttr: d.everyH > RARE_H ? 0 : d.forH * H, yield: d.yield ? recovery : 1, note: d.basis, stage: 'water',
    })),
  };
}

/** Run the line for twelve production days and report where the constraint sits. */
export function runLine(p: SimParams = DEFAULT_PARAMS, units: Record<string, number> = {}, demand = 1200): LineResult {
  const plan = FS.plan(lineSpec(p, units, demand));
  const sim = new FS.Sim(plan, { snapEvery: 86400 });
  sim.runUntil(0.25 * plan.daySec);
  const from = sim.shipped, t0 = sim.t, was = sim.list.map((x: unknown) => sim.totals(x));
  sim.runUntil(t0 + DAYS * plan.daySec);
  let bottleneck = '', worst = -1;
  const stations = DEFS.map((d, i) => {
    const now = sim.totals(sim.list[i]), n = units[d.id] ?? 1, a = availability(d), rare = d.everyH > RARE_H;
    const share = (k: string) => (now[k] - was[i][k]) / (DAYS * plan.daySec * n);
    // hand the averaged stops back to "down" so the bar shows them
    const run = share('busy'), busy = rare ? run * a : run, down = rare ? run * (1 - a) : share('down');
    if (busy + down > worst + 1e-6) { worst = busy + down; bottleneck = d.id; }
    return { id: d.id, tag: d.tag, name: d.name, rate: d.rate, units: n, basis: d.basis, stop: d.stop, busy, down, blocked: share('blocked'), starved: share('idle'), effective: d.rate * n * a };
  });
  return { perDay: ((sim.shipped - from) / DAYS) * plan.perToken, bottleneck, stations };
}
