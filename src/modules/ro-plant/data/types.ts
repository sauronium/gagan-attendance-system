export type PlantMode = 'production' | 'guided' | 'backwash' | 'cip';

export interface SimParams {
  /** Feed water TDS, ppm */
  feedTDS: number;
  /** HP pump discharge pressure, bar */
  hpPressure: number;
  /** Feed temperature, °C */
  temperature: number;
  plantMode: PlantMode;
  simSpeed: number;
  playing: boolean;
  /** 0–1 position of the guided water journey */
  flowProgress: number;
  xrayMode: boolean;
  explode3D: boolean;
  explodeAmount: number;
  showLabels: boolean;
  showParticles: boolean;
}

export interface Telemetry {
  feedFlow: number; permeateFlow: number; brineFlow: number;
  recoveryPct: number; saltRejectionPct: number; saltPassagePct: number;
  feedTDS: number; permeateTDS: number; brineTDS: number;
  osmoticBar: number; ndpBar: number; designNDP: number; hpBar: number;
  feedBar: number; mmfOutBar: number; acfOutBar: number; cfOutBar: number;
  temp: number; tcf: number;
  feedPumpKW: number; hpHydraulicKW: number; hpPumpKW: number; cipPumpKW: number; auxKW: number;
  totalKW: number; specificEnergy: number;
  rawPH: number; roPermeatePH: number; productPH: number;
  rawTurbidity: number; filteredTurbidity: number; sdi15: number;
  preChlorinePPM: number; postACFChlorinePPM: number; postSMBSChlorinePPM: number;
  warnings: string[];
}

export interface Metric { label: string; value: string; unit: string }

export type UnitId =
  | 'raw-tank' | 'feed-pump' | 'pre-dosing' | 'mmf-vessel' | 'acf-vessel' | 'ro-dosing' | 'cartridge-filter'
  | 'hp-pump' | 'ro-skid' | 'plc-panel' | 'cip-skid' | 'post-treatment' | 'ozone-skid' | 'permeate-tank' | 'brine-tank';

export interface Machine {
  id: UnitId;
  stageIndex: number;
  stageLabel: string;
  tag: string;
  name: string;
  shortName: string;
  category: string;
  color: string;
  pos: [number, number, number];
  fpStandPos: [number, number];
  fpLookTarget: [number, number, number];
  orbitOffset: [number, number, number];
  schemPos: { x: number; y: number };
  summary: string;
  principle: string;
  cutawayInfo: string;
  specs: Record<string, string>;
  maintenance: string;
  getMetrics(t: Telemetry): Metric[];
}

export interface Pipe {
  id: string; tag: string; name: string; from: string; to: string;
  stageWindow: [number, number];
  fluidType: string; material: string; color: number; hex: string; radius: number;
  modes: PlantMode[];
  points: [number, number, number][];
  schemPath: string;
  valve?: boolean; flangeStart?: boolean; flangeEnd?: boolean; endFitting?: boolean; drain?: boolean;
  getInfo(t: Telemetry): { flow: string; press: string; tds: string; extra: string };
}

export interface TourStep { progress: number; machineId: UnitId; title: string; narration: string }

export interface TeardownSheet { id: string; label: string; group: string }
export type SheetRef = string | { id: string; label: string };
export interface TeardownLink { id: string; label: string; also?: SheetRef[] }

export interface PlantModel {
  feedFlowNominal: number; feedFlowBackwash: number; osmoticCoeff: number; avgConcFactor: number; systemLossBar: number;
  design: { feedTDS: number; hpPressure: number; temperature: number; recovery: number };
  tcfConstant: number; tcfRecoveryExponent: number; recoveryMin: number; recoveryMax: number;
  baseSaltPassage: number; saltTempCoeff: number; minNDPForSalt: number;
  hpPumpEfficiency: number; feedPumpKW: number; cipPumpKW: number; auxKW: number;
  vessels: number; elementsPerVessel: number; elementAreaM2: number; membraneCount: number; membraneAreaM2: number;
  designNDP: number;
}
