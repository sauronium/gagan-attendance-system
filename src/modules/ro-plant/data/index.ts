import { RO } from './plant';
import type { Machine, Pipe, PlantModel, SimParams, TeardownLink, TeardownSheet, Telemetry, TourStep, UnitId } from './types';

export * from './types';

/** The 15 equipment units, in process order. */
export const MACHINES: Machine[] = RO.MACHINES;
/** Every pipe run, with 3D route and P&ID path. */
export const PIPES: Pipe[] = RO.PIPES;
/** Steps of the guided water journey. */
export const TOUR_STEPS: TourStep[] = RO.TOUR_STEPS;
/** Constants behind `computeTelemetry`. */
export const MODEL: PlantModel = RO.MODEL;
export const TEARDOWN_SHEETS: TeardownSheet[] = RO.TEARDOWN_SHEETS;
export const TEARDOWN_BY_MACHINE: Record<UnitId, TeardownLink> = RO.TEARDOWN_BY_MACHINE;

export const DEFAULT_PARAMS: SimParams = {
  feedTDS: 1500, hpPressure: 14.8, temperature: 25, plantMode: 'production', simSpeed: 1, playing: true,
  flowProgress: 1, xrayMode: false, explode3D: false, explodeAmount: 1, showLabels: false, showParticles: true,
};

/** Every reading in the plant, derived from the operator inputs. Pure, safe on the server. */
export const computeTelemetry = (p: SimParams): Telemetry => RO.computeTelemetry(p);

export const machineById = (id: string): Machine | undefined => MACHINES.find((m) => m.id === id);
export const pipeById = (id: string): Pipe | undefined => PIPES.find((p) => p.id === id);
