export { ROPlant, type ROPlantHandle, type ROPlantProps, type PlantView } from './ui/RoPlant';
export { VesselFigure } from './anatomy/VesselFigure';
export type { PlantEngine, Quality, Hover, NavMode, EngineStats } from './engine/engine';
export * from './data/index';

/** The renderer without React. Loads three.js on call. */
export const loadEngine = async () => (await import('./engine/engine')).PlantEngine;
