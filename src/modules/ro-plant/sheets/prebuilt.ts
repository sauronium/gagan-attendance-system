import type { StaticImageData } from 'next/image';

import acfVesselAssembled from './svg/acf-vessel.assembled.svg';
import acfVesselExploded from './svg/acf-vessel.exploded.svg';
import autoValveAssembled from './svg/auto-valve.assembled.svg';
import autoValveExploded from './svg/auto-valve.exploded.svg';
import cartridgeFilterAssembled from './svg/cartridge-filter.assembled.svg';
import cartridgeFilterExploded from './svg/cartridge-filter.exploded.svg';
import cipTankAssembled from './svg/cip-tank.assembled.svg';
import cipTankExploded from './svg/cip-tank.exploded.svg';
import dosingPumpAssembled from './svg/dosing-pump.assembled.svg';
import dosingPumpExploded from './svg/dosing-pump.exploded.svg';
import feedPumpAssembled from './svg/feed-pump.assembled.svg';
import feedPumpExploded from './svg/feed-pump.exploded.svg';
import flowMeterAssembled from './svg/flow-meter.assembled.svg';
import flowMeterExploded from './svg/flow-meter.exploded.svg';
import hpPumpAssembled from './svg/hp-pump.assembled.svg';
import hpPumpExploded from './svg/hp-pump.exploded.svg';
import mmfVesselAssembled from './svg/mmf-vessel.assembled.svg';
import mmfVesselExploded from './svg/mmf-vessel.exploded.svg';
import oxygenConcentratorAssembled from './svg/oxygen-concentrator.assembled.svg';
import oxygenConcentratorExploded from './svg/oxygen-concentrator.exploded.svg';
import ozoneGeneratorAssembled from './svg/ozone-generator.assembled.svg';
import ozoneGeneratorExploded from './svg/ozone-generator.exploded.svg';
import plcCabinetAssembled from './svg/plc-cabinet.assembled.svg';
import plcCabinetExploded from './svg/plc-cabinet.exploded.svg';
import pressureGaugeAssembled from './svg/pressure-gauge.assembled.svg';
import pressureGaugeExploded from './svg/pressure-gauge.exploded.svg';
import roElementAssembled from './svg/ro-element.assembled.svg';
import roElementExploded from './svg/ro-element.exploded.svg';
import roVesselAssembled from './svg/ro-vessel.assembled.svg';
import roVesselExploded from './svg/ro-vessel.exploded.svg';
import rotameterAssembled from './svg/rotameter.assembled.svg';
import rotameterExploded from './svg/rotameter.exploded.svg';
import storageTankAssembled from './svg/storage-tank.assembled.svg';
import storageTankExploded from './svg/storage-tank.exploded.svg';
import uvReactorAssembled from './svg/uv-reactor.assembled.svg';
import uvReactorExploded from './svg/uv-reactor.exploded.svg';
import venturiInjectorAssembled from './svg/venturi-injector.assembled.svg';
import venturiInjectorExploded from './svg/venturi-injector.exploded.svg';

export type SheetView = 'exploded' | 'assembled';

/** The 19 sheets in both views, drawn ahead of time. Next.js serves them as cached static files. */
const files: Record<string, StaticImageData> = {
  'acf-vessel.assembled': acfVesselAssembled,
  'acf-vessel.exploded': acfVesselExploded,
  'auto-valve.assembled': autoValveAssembled,
  'auto-valve.exploded': autoValveExploded,
  'cartridge-filter.assembled': cartridgeFilterAssembled,
  'cartridge-filter.exploded': cartridgeFilterExploded,
  'cip-tank.assembled': cipTankAssembled,
  'cip-tank.exploded': cipTankExploded,
  'dosing-pump.assembled': dosingPumpAssembled,
  'dosing-pump.exploded': dosingPumpExploded,
  'feed-pump.assembled': feedPumpAssembled,
  'feed-pump.exploded': feedPumpExploded,
  'flow-meter.assembled': flowMeterAssembled,
  'flow-meter.exploded': flowMeterExploded,
  'hp-pump.assembled': hpPumpAssembled,
  'hp-pump.exploded': hpPumpExploded,
  'mmf-vessel.assembled': mmfVesselAssembled,
  'mmf-vessel.exploded': mmfVesselExploded,
  'oxygen-concentrator.assembled': oxygenConcentratorAssembled,
  'oxygen-concentrator.exploded': oxygenConcentratorExploded,
  'ozone-generator.assembled': ozoneGeneratorAssembled,
  'ozone-generator.exploded': ozoneGeneratorExploded,
  'plc-cabinet.assembled': plcCabinetAssembled,
  'plc-cabinet.exploded': plcCabinetExploded,
  'pressure-gauge.assembled': pressureGaugeAssembled,
  'pressure-gauge.exploded': pressureGaugeExploded,
  'ro-element.assembled': roElementAssembled,
  'ro-element.exploded': roElementExploded,
  'ro-vessel.assembled': roVesselAssembled,
  'ro-vessel.exploded': roVesselExploded,
  'rotameter.assembled': rotameterAssembled,
  'rotameter.exploded': rotameterExploded,
  'storage-tank.assembled': storageTankAssembled,
  'storage-tank.exploded': storageTankExploded,
  'uv-reactor.assembled': uvReactorAssembled,
  'uv-reactor.exploded': uvReactorExploded,
  'venturi-injector.assembled': venturiInjectorAssembled,
  'venturi-injector.exploded': venturiInjectorExploded,
};

const OPEN = '<g id="geometry">';
const loaded = new Map<string, Promise<string | null>>();

async function load(src: string): Promise<string | null> {
  const res = await fetch(src);
  if (!res.ok) return null;
  const svg = await res.text();
  const start = svg.indexOf(OPEN);
  return start < 0 ? null : svg.slice(start + OPEN.length, svg.lastIndexOf('</g>'));
}

/**
 * Drawing markup of one sheet view. Downloads that sheet only, once.
 * Null when it can't be loaded: the viewer then calculates the drawing itself.
 */
export function drawing(id: string, view: SheetView): Promise<string | null> {
  const key = `${id}.${view}`, file = files[key];
  if (!file) return Promise.resolve(null);
  let markup = loaded.get(key);
  if (!markup) {
    markup = load(file.src).catch(() => null);
    loaded.set(key, markup);
    // Try again next time after a failed download
    void markup.then((m) => { if (m === null) loaded.delete(key); });
  }
  return markup;
}
