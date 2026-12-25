// @ts-nocheck
/** Everything below hangs off this object; ./index.ts re-exports it with types. */
const RO: any = {};
/**
 * plantData.js
 * Complete Industrial Reverse Osmosis (RO) Water Treatment Plant Process Model,
 * Equipment Specifications, Piping Network, ISA Instrumentation, and Guided Tour Steps.
 *
 * Equipment tags and stage numbers follow the client's review sheet
 * (TK-101 … TK-103, Stage 01 … Stage 14).
 */
// Default Simulation Parameters
  RO.defaultSimParams = {
    feedTDS: 1500,        // ppm (mg/L)
    hpPressure: 14.8,     // bar
    temperature: 25,      // °C
    plantMode: 'production', // 'production' | 'guided' | 'backwash' | 'cip'
    simSpeed: 1.0,
    playing: true,
    flowProgress: 1.0,    // 0..1 across the process stages
    xrayMode: false,
    explode3D: false,
    explodeAmount: 1.0,   // 0..1.4 multiplier for 3D exploded assembly spacing
    showColliders: false,
    showLabels: false,    // name labels are opt-in so they never cover the model during demos
    showParticles: true,
    autoFollowTour: true
  };

  /**
   * Simulation model constants. Every readout in the app is derived from these numbers
   * and the three operator sliders (Feed TDS, HP pump pressure, feed temperature).
   * docs/SIMULATION_FORMULAS.md walks through each formula.
   */
  const MODEL = {
    feedFlowNominal: 66.7,      // m³/h — fixed by the feed pump duty point
    feedFlowBackwash: 42.0,     // m³/h — backwash flow through MGF/ACF
    osmoticCoeff: 0.00078,      // bar per ppm TDS (≈0.78 bar per 1,000 ppm, NaCl-equivalent)
    avgConcFactor: 2.4,         // average feed-side concentration factor along the array
    systemLossBar: 1.4,         // vessel + manifold friction & permeate back-pressure
    design: { feedTDS: 1500, hpPressure: 14.8, temperature: 25, recovery: 0.75 },
    tcfConstant: 2640,          // membrane temperature-correction constant (K)
    tcfRecoveryExponent: 0.65,  // damped temperature effect on recovery
    recoveryMin: 0.38,
    recoveryMax: 0.82,
    baseSaltPassage: 0.012,     // 1.2 % passage at design point (98.8 % rejection)
    saltTempCoeff: 1.03,        // salt passage rises ~3 % per °C
    minNDPForSalt: 4.0,         // floor that stops passage blowing up at very low NDP
    rejectionMin: 94.0,
    rejectionMax: 99.4,
    hpPumpEfficiency: 0.78,
    feedPumpKW: 9.2,
    cipPumpKW: 7.5,
    auxKW: 3.4,                 // dosing pumps + UV + ozone + controls
    vessels: 6,
    elementsPerVessel: 5,
    elementAreaM2: 37
  };
  MODEL.membraneCount = MODEL.vessels * MODEL.elementsPerVessel; // 30
  MODEL.membraneAreaM2 = MODEL.membraneCount * MODEL.elementAreaM2; // 1,110 m²

  function osmoticPressure(feedTDS, temp) {
    return MODEL.osmoticCoeff * feedTDS * MODEL.avgConcFactor * ((temp + 273.15) / 298.15);
  }

  // Net driving pressure at the design point; recovery and salt passage are scaled to it,
  // so the default sliders reproduce the 75 % / 50 m³/h nameplate exactly.
  MODEL.designNDP = MODEL.design.hpPressure
    - osmoticPressure(MODEL.design.feedTDS, MODEL.design.temperature)
    - MODEL.systemLossBar;

  RO.MODEL = MODEL;

  // 2D teardown sheets (teardown/dist/index.html#<id>, defined in teardown/drawing.json),
  // grouped for the picker in the teardown modal
  RO.TEARDOWN_SHEETS = [
    { id: 'ro-vessel', label: 'RO-101 pressure vessel', group: 'Vessels & filters' },
    { id: 'ro-element', label: 'Spiral-wound membrane element', group: 'Vessels & filters' },
    { id: 'mmf-vessel', label: 'MGF-101 media filter', group: 'Vessels & filters' },
    { id: 'acf-vessel', label: 'ACF-101 carbon filter', group: 'Vessels & filters' },
    { id: 'cartridge-filter', label: 'CF-101 cartridge housing', group: 'Vessels & filters' },
    { id: 'feed-pump', label: 'P-101 end-suction pump', group: 'Pumps & valves' },
    { id: 'hp-pump', label: 'HPP-101 multistage pump', group: 'Pumps & valves' },
    { id: 'auto-valve', label: 'Manifold butterfly valve', group: 'Pumps & valves' },
    { id: 'dosing-pump', label: 'Dosing pump & day tank', group: 'Pumps & valves' },
    { id: 'uv-reactor', label: 'UV-101 UV-C reactor', group: 'Disinfection' },
    { id: 'ozone-generator', label: 'OZ-101 ozone generator', group: 'Disinfection' },
    { id: 'oxygen-concentrator', label: 'Oxygen concentrator (PSA)', group: 'Disinfection' },
    { id: 'venturi-injector', label: 'Venturi gas injector', group: 'Disinfection' },
    { id: 'storage-tank', label: 'TK-101/102/103 storage tank', group: 'Tanks & cabinets' },
    { id: 'cip-tank', label: 'CIP-101 cleaning tank', group: 'Tanks & cabinets' },
    { id: 'plc-cabinet', label: 'PLC-101 control cabinet', group: 'Tanks & cabinets' },
    { id: 'flow-meter', label: 'FIT-101 magnetic flow meter', group: 'Instruments' },
    { id: 'pressure-gauge', label: 'Bourdon pressure gauge', group: 'Instruments' },
    { id: 'rotameter', label: 'RO panel rotameter', group: 'Instruments' }
  ];

  // Every unit opens its own sheet; `also` lists the sheets for parts it carries (instruments, valves,
  // pumps), as a sheet id or { id, label } when the unit's part needs its own name
  RO.TEARDOWN_BY_MACHINE = {
    'raw-tank': { id: 'storage-tank', label: 'TK-101 Storage Tank' },
    'feed-pump': { id: 'feed-pump', label: 'P-101 End-Suction Pump', also: ['flow-meter', 'pressure-gauge'] },
    'pre-dosing': { id: 'dosing-pump', label: 'D-101/102 Dosing Pump & Day Tank' },
    'mmf-vessel': { id: 'mmf-vessel', label: 'MGF-101 Media Filter & Manifold', also: ['auto-valve', 'pressure-gauge'] },
    'acf-vessel': { id: 'acf-vessel', label: 'ACF-101 Carbon Filter & Manifold', also: ['auto-valve', 'pressure-gauge'] },
    'ro-dosing': { id: 'dosing-pump', label: 'D-103/104 Dosing Pump & Day Tank' },
    'cartridge-filter': { id: 'cartridge-filter', label: 'CF-101 Cartridge Housing', also: ['pressure-gauge'] },
    'hp-pump': { id: 'hp-pump', label: 'HPP-101 Vertical Multistage Pump', also: ['pressure-gauge'] },
    'ro-skid': { id: 'ro-vessel', label: 'RO-101 Pressure Vessel & Elements', also: ['ro-element', 'rotameter', 'pressure-gauge'] },
    'plc-panel': { id: 'plc-cabinet', label: 'PLC-101 Control Cabinet' },
    'cip-skid': { id: 'cip-tank', label: 'CIP-101 Tank & Heater', also: [{ id: 'feed-pump', label: 'CIP pump (end-suction)' }, { id: 'cartridge-filter', label: 'CIP guard filter' }] },
    'post-treatment': { id: 'uv-reactor', label: 'UV-101 Multi-Lamp UV Reactor', also: [{ id: 'dosing-pump', label: 'pH dosing pump' }] },
    'ozone-skid': { id: 'ozone-generator', label: 'OZ-101 Ozone Generator', also: ['oxygen-concentrator', 'venturi-injector', { id: 'feed-pump', label: 'Recirculation pump (end-suction)' }] },
    'permeate-tank': { id: 'storage-tank', label: 'TK-102 Treated Water Tank', also: [{ id: 'venturi-injector', label: 'Ozone loop venturi' }, { id: 'feed-pump', label: 'Booster pump (end-suction)' }] },
    'brine-tank': { id: 'storage-tank', label: 'TK-103 Reject Water Tank' }
  };

  /**
   * Compute real-time RO plant telemetry from the current parameters.
   */
  RO.computeTelemetry = function (params) {
    const feedTDS = params.feedTDS;
    const temp = params.temperature;
    const hpBar = params.hpPressure;
    const mode = params.plantMode;
    const producing = mode === 'production' || mode === 'guided';

    // 1. Temperature Correction Factor (Arrhenius membrane permeability, 1.00 at 25 °C)
    const tcf = Math.exp(MODEL.tcfConstant * (1 / 298.15 - 1 / (temp + 273.15)));

    // 2. Average feed-side osmotic pressure (bar)
    const osmoticBar = osmoticPressure(feedTDS, temp);

    // 3. Net Driving Pressure across the polyamide membrane
    const ndp = Math.max(0.8, hpBar - osmoticBar - MODEL.systemLossBar);

    // 4. Feed is fixed by the feed pump; recovery follows NDP (water flux ∝ NDP × TCF)
    const rawFeedFlow = mode === 'cip' ? 0 : (mode === 'backwash' ? MODEL.feedFlowBackwash : MODEL.feedFlowNominal);
    const rawRecovery = Math.min(
      MODEL.recoveryMax,
      Math.max(MODEL.recoveryMin, MODEL.design.recovery * (ndp / MODEL.designNDP) * Math.pow(tcf, MODEL.tcfRecoveryExponent))
    );
    const recovery = producing ? rawRecovery : 0;

    const permeateFlow = +(rawFeedFlow * recovery).toFixed(1);
    const brineFlow = producing
      ? +(rawFeedFlow - permeateFlow).toFixed(1)
      : (mode === 'backwash' ? MODEL.feedFlowBackwash : 0);

    // 5. Salt passage: salt flux is pressure-independent, so more water flux dilutes it
    const saltPassage = MODEL.baseSaltPassage
      * Math.pow(MODEL.saltTempCoeff, temp - 25)
      * (MODEL.designNDP / Math.max(MODEL.minNDPForSalt, ndp));
    const saltRejectionPct = Math.min(MODEL.rejectionMax, Math.max(MODEL.rejectionMin, (1 - saltPassage) * 100));
    const permeateTDS = Math.max(4, Math.round(feedTDS * (1 - saltRejectionPct / 100)));

    // 6. Mass balance for concentrate TDS: Qf·Cf = Qp·Cp + Qc·Cc
    const brineTDS = brineFlow > 0.5 && producing
      ? Math.round((rawFeedFlow * feedTDS - permeateFlow * permeateTDS) / brineFlow)
      : feedTDS;

    // 7. Power: hydraulic kW = Q[m³/h] × P[bar] / 36, divided by pump efficiency
    const feedPumpKW = rawFeedFlow > 0 ? MODEL.feedPumpKW : 0;
    const hpHydraulicKW = producing ? (rawFeedFlow * hpBar) / 36 : 0;
    const hpPumpKW = +(hpHydraulicKW / MODEL.hpPumpEfficiency).toFixed(1);
    const cipPumpKW = mode === 'cip' ? MODEL.cipPumpKW : 0;
    const auxKW = MODEL.auxKW;
    const totalKW = +(feedPumpKW + hpPumpKW + cipPumpKW + auxKW).toFixed(1);
    const specificEnergy = permeateFlow > 1 ? +(totalKW / permeateFlow).toFixed(2) : 0;

    // Warnings / Process Health
    const warnings = [];
    if (hpBar < osmoticBar + 2.5 && producing) {
      warnings.push('Low net driving pressure: raise HP pump pressure for the current feed TDS.');
    }
    if (recovery > 0.79) {
      warnings.push('High recovery (>79%): elevated scaling risk in the stage-2 RO elements.');
    }
    if (hpBar > 20.5) {
      warnings.push('High feed pressure (>20.5 bar): approaching the FRP vessel rating; HPS-101 trips at 22.5 bar.');
    }

    return {
      feedFlow: rawFeedFlow,
      permeateFlow,
      brineFlow,
      recoveryPct: +(recovery * 100).toFixed(1),
      saltRejectionPct: +saltRejectionPct.toFixed(2),
      saltPassagePct: +(saltPassage * 100).toFixed(2),
      feedTDS,
      permeateTDS,
      brineTDS,
      osmoticBar: +osmoticBar.toFixed(2),
      ndpBar: +ndp.toFixed(2),
      designNDP: +MODEL.designNDP.toFixed(2),
      hpBar: +hpBar.toFixed(1),
      feedBar: rawFeedFlow > 0 ? 3.6 : 0,
      mmfOutBar: rawFeedFlow > 0 ? 3.15 : 0,
      acfOutBar: rawFeedFlow > 0 ? 2.75 : 0,
      cfOutBar: rawFeedFlow > 0 ? 2.45 : 0,
      temp,
      tcf: +tcf.toFixed(2),
      feedPumpKW,
      hpHydraulicKW: +hpHydraulicKW.toFixed(1),
      hpPumpKW,
      cipPumpKW,
      auxKW,
      totalKW,
      specificEnergy,
      rawPH: 7.6,
      roPermeatePH: 6.1,
      productPH: 7.3,
      rawTurbidity: 8.4,
      filteredTurbidity: 0.35,
      sdi15: 2.4,
      preChlorinePPM: 1.2,
      postACFChlorinePPM: 0.04,
      postSMBSChlorinePPM: 0.0,
      warnings
    };
  };

  /**
   * 15 RO Plant Equipment Units (14 client stages; Stage 12 has UV + ozone)
   * Coordinates in meters within the 44m x 28m industrial hall:
   * North Row (Z ~ -5.8): Intake & Pre-treatment (West -> East)
   * East Bridge (X ~ +13.2): High-Pressure Pump
   * South Row (Z ~ +5.5): RO Membrane Skid, PLC, CIP, Post-Treatment, Ozone & Storage (East -> West)
   */
  RO.MACHINES = [
    {
      id: 'raw-tank',
      stageIndex: 0,
      stageLabel: 'Stage 01',
      tag: 'TK-101',
      name: 'Raw Water Equalization Tank',
      shortName: 'Raw Water Tank',
      category: 'Intake & Buffering',
      color: '#0f7688',
      pos: [-15.5, 0, -6.0],
      fpStandPos: [-15.5, -1.2],
      fpLookTarget: [-15.5, 2.5, -6.0],
      orbitOffset: [5.5, 4.8, 6.5],
      schemPos: { x: 75, y: 115 },
      summary: 'Buffers incoming brackish/municipal feed water (60 m³ capacity), dampens surge fluctuations, and allows coarse sediment settling prior to pressurized pre-treatment.',
      principle: 'Gravity-fed vertical HDPE/epoxy-lined steel storage vessel equipped with ultrasonic level transmitter (LIT-101), overflow weir, caged inspection ladder, and vortex-breaker bottom suction nozzle.',
      cutawayInfo: 'X-ray shows the water column at 78% level, the inlet drop pipe ending in a diffuser ring, the overflow standpipe, and the suction elbow over a vortex-breaker plate at the outlet nozzle.',
      specs: {
        'Vessel Capacity': '60,000 Liters (60 m³)',
        'Material': 'Epoxy-Lined Carbon Steel / HDPE Liner',
        'Dimensions': 'Ø 4.2 m × 5.6 m Height',
        'Design Pressure': 'Atmospheric (Vented)',
        'Level Sensor': 'LIT-101 Ultrasonic (4–20 mA)'
      },
      maintenance: 'Inspect sediment drain quarterly; verify high/low float interlocks preventing Feed Pump dry-run.',
      getMetrics: (t) => [
        { label: 'Tank Level', value: '78.4 %', unit: '47.0 m³' },
        { label: 'Outflow Rate', value: `${t.feedFlow} m³/h`, unit: 'To P-101' },
        { label: 'Raw Water TDS', value: `${t.feedTDS} ppm`, unit: `pH ${t.rawPH}` },
        { label: 'Turbidity', value: `${t.rawTurbidity} NTU`, unit: `${t.temp} °C` }
      ]
    },
    {
      id: 'feed-pump',
      stageIndex: 1,
      stageLabel: 'Stage 02',
      tag: 'P-101A/B',
      name: 'Raw Water Feed Pump Skid',
      shortName: 'Feed Pumps',
      category: 'Low-Pressure Pumping',
      color: '#0369a1',
      pos: [-10.2, 0, -5.8],
      fpStandPos: [-10.2, -1.5],
      fpLookTarget: [-10.2, 1.1, -5.8],
      orbitOffset: [3.6, 2.8, 4.4],
      schemPos: { x: 185, y: 125 },
      summary: 'Duplex horizontal centrifugal pump skid (1 Duty + 1 Standby) pressurizing raw water to 3.6 bar to drive flow through all pre-treatment filtration stages.',
      principle: 'TEFC induction motors drive closed-impeller SS304 end-suction centrifugal pumps through guarded flexible couplings. Suction enters the centre of each pump\'s round front face from a common T-joint header; discharges rise through check valves into a common T-joint header. The Pressurized Raw Feed Header carries a digital inline flow meter (FIT-101) with a pressure gauge (PI-101) mounted directly above it.',
      cutawayInfo: 'X-ray turns the volute and motor translucent: the closed impeller (spinning on the duty pump), shaft and mechanical seal inside the casing, and the laminated stator, copper end-windings and rotor inside the motor. The FIT-101 display shows live feed flow.',
      specs: {
        'Configuration': '2 × 100% (Duty / Auto-Standby)',
        'Rated Flow / Head': '68 m³/h @ 36 mWC (3.6 bar)',
        'Motor Rating': '11.0 kW, IE3, 2900 RPM',
        'Wetted Parts': 'SS304 Impeller / Cast Iron Epoxy Casing',
        'Flow Metering': 'FIT-101 Digital Inline Flow Meter (Flanged)',
        'Protection': 'Dry-Run Interlock from LIT-101'
      },
      maintenance: 'Auto-alternates duty/standby every 24h; check mechanical seal leakage and bearing vibration monthly.',
      getMetrics: (t) => [
        { label: 'Discharge Press.', value: `${t.feedBar.toFixed(2)} bar`, unit: 'PI-101' },
        { label: 'Flow Rate', value: `${t.feedFlow} m³/h`, unit: 'FIT-101' },
        { label: 'Motor Power', value: `${t.feedPumpKW} kW`, unit: 'Duty A ON' },
        { label: 'Suction Status', value: 'Flooded OK', unit: '0.45 bar' }
      ]
    },
    {
      id: 'pre-dosing',
      stageIndex: 2,
      stageLabel: 'Stage 03',
      tag: 'D-101/102',
      name: 'Pre-Chlorination & Coagulant Skid',
      shortName: 'NaOCl / PAC Dosing',
      category: 'Pre-Treatment Chemistry',
      color: '#b45309',
      pos: [-6.5, 0, -6.2],
      fpStandPos: [-6.5, -1.5],
      fpLookTarget: [-6.5, 1.3, -6.2],
      orbitOffset: [3.2, 2.8, 4.0],
      schemPos: { x: 290, y: 48 },
      summary: 'Injects Sodium Hypochlorite (NaOCl) to eliminate biofouling bacteria/algae and Polyaluminium Chloride (PAC) coagulant to destabilize fine colloids ahead of media filtration.',
      principle: 'Microprocessor solenoid diaphragm metering pumps draw solution from UV-stabilized PE day tanks on a spill-containment bund and pulse-inject through check-valved injection quills into the turbulent feed line.',
      cutawayInfo: 'Translucent day tanks show the NaOCl and PAC levels, the suction lance down to its foot valve, and the low-level float switch; discharge tubes with check valves join at the injection tee.',
      specs: {
        'Tank 1 (Disinfectant)': '200 L PE — Sodium Hypochlorite (12%)',
        'Tank 2 (Coagulant)': '200 L PE — PAC Coagulant',
        'Metering Pumps': 'Dual Solenoid Diaphragm (0–8 L/h @ 7 bar)',
        'Target Residual Cl₂': '1.0 – 1.5 ppm (ORP ~660 mV)',
        'Containment': '110% Bunded HDPE Chemical Tray'
      },
      maintenance: 'Refill day tanks at 20% level; flush NaOCl pump head monthly to prevent off-gas vapor lock.',
      getMetrics: (t) => [
        { label: 'NaOCl Dose', value: t.feedFlow > 0 ? '1.2 ppm' : '0.0 ppm', unit: '2.4 L/h' },
        { label: 'PAC Dose', value: t.feedFlow > 0 ? '3.5 ppm' : '0.0 ppm', unit: '1.9 L/h' },
        { label: 'Feed ORP', value: '665 mV', unit: 'AIT-101' },
        { label: 'Tank Levels', value: '82% / 74%', unit: 'Bund Dry' }
      ]
    },
    {
      id: 'mmf-vessel',
      stageIndex: 3,
      stageLabel: 'Stage 04',
      tag: 'MGF-101',
      name: 'Multimedia Quartz Sand Filter',
      shortName: 'Multimedia Filter',
      category: 'Depth Filtration',
      color: '#0369a1',
      pos: [-2.2, 0, -5.8],
      fpStandPos: [-2.2, -1.4],
      fpLookTarget: [-2.2, 2.2, -5.8],
      orbitOffset: [4.2, 3.6, 4.8],
      schemPos: { x: 390, y: 115 },
      summary: 'Removes suspended solids, coagulated flocs, iron, and silt down to 10–15 microns, dropping turbidity from 8.4 NTU to <0.4 NTU.',
      principle: 'Density-graded media beds — coarse Anthracite on top, Quartz Sand, fine Garnet, then a Gravel support bed — give true top-to-bottom depth filtration. The feed enters the middle of a 5-valve automatic frontal manifold at mid height and splits into an upper and a lower branch. In service the inlet and outlet valves are open (2 open / 3 closed); backwash opens the backwash-inlet and backwash-drain valves, and rinse sends the first filtrate to drain.',
      cutawayInfo: 'X-ray reveals the top inlet distributor, the four media layers (anthracite, quartz sand, garnet, support gravel), the strainer-nozzle plate and the outlet collector beneath it. In backwash mode the bed visibly lifts and expands. Valve indicators turn green when open.',
      specs: {
        'Vessel Size': 'Ø 2.1 m × 4.6 m FRP-Lined Steel',
        'Filtration Velocity': '19.2 m/h Linear Flux',
        'Media Stratification': 'Anthracite / Quartz Sand / Garnet / Gravel',
        'Valve Manifold': '5 Automatic Valves (Box Actuators) — 2 Open / 3 Closed in Service',
        'Backwash Drain': 'Dedicated Drain Line to Floor Drain (Never to Tanks)',
        'Max ΔP Trigger': '0.80 bar (Auto Backwash)'
      },
      maintenance: 'Initiate 15-min reverse-flow backwash + 5-min rinse when differential pressure (PDT-101) exceeds 0.8 bar.',
      getMetrics: (t) => [
        { label: 'Outlet Pressure', value: `${t.mmfOutBar.toFixed(2)} bar`, unit: 'ΔP 0.45 bar' },
        { label: 'Outlet Turbidity', value: `${t.filteredTurbidity} NTU`, unit: 'From 8.4 NTU' },
        { label: 'Cut-off Rating', value: '10–15 µm', unit: 'Depth Bed' },
        { label: 'Cycle Status', value: t.brineFlow === 42 && t.permeateFlow === 0 ? 'BACKWASHING' : 'SERVICE', unit: 'PDT-101 OK' }
      ]
    },
    {
      id: 'acf-vessel',
      stageIndex: 4,
      stageLabel: 'Stage 05',
      tag: 'ACF-101',
      name: 'Activated Carbon Filter',
      shortName: 'Carbon Filter',
      category: 'Adsorption & Dechlorination',
      color: '#0e7490',
      pos: [2.4, 0, -5.8],
      fpStandPos: [2.4, -1.4],
      fpLookTarget: [2.4, 2.2, -5.8],
      orbitOffset: [4.2, 3.6, 4.8],
      schemPos: { x: 515, y: 115 },
      summary: 'Catalytically removes free chlorine (<0.05 ppm) and adsorbs dissolved organics (TOC), pesticides, taste, and odor to protect sensitive polyamide RO membranes from oxidative damage.',
      principle: 'High-iodine-number coconut-shell Granular Activated Carbon (GAC) provides >1,000 m²/g of microporous surface area. Free chlorine reacts catalytically with the carbon surface (Cl₂ + C* + H₂O → 2HCl + CO*). Same 5-valve automatic frontal manifold and dedicated backwash drain as MGF-101.',
      cutawayInfo: 'X-ray shows the top distributor, the GAC bed on its gravel support layer, the strainer-nozzle plate and outlet collector; the carbon bed expands during backwash.',
      specs: {
        'Vessel Size': 'Ø 2.1 m × 4.6 m Epoxy-Lined / FRP',
        'Media Type': '1000 Iodine Coconut-Shell GAC (8×30 mesh)',
        'Empty Bed Contact': '6.8 minutes EBCT',
        'Outlet Free Cl₂': '< 0.05 ppm',
        'Valve Manifold': '5 Automatic Valves (Box Actuators) — 2 Open / 3 Closed in Service',
        'Backwash Drain': 'Dedicated Drain Line to Floor Drain'
      },
      maintenance: 'Backwash weekly to prevent channeling and bio-growth; replace GAC media every 18–24 months.',
      getMetrics: (t) => [
        { label: 'Outlet Pressure', value: `${t.acfOutBar.toFixed(2)} bar`, unit: 'ΔP 0.40 bar' },
        { label: 'Residual Cl₂', value: `${t.postACFChlorinePPM} ppm`, unit: '96.7% Removed' },
        { label: 'TOC Reduction', value: '> 78 %', unit: 'GAC Bed' },
        { label: 'Cycle Status', value: t.brineFlow === 42 && t.permeateFlow === 0 ? 'BACKWASHING' : 'ADSORBING', unit: 'PDT-102 OK' }
      ]
    },
    {
      id: 'ro-dosing',
      stageIndex: 5,
      stageLabel: 'Stage 06',
      tag: 'D-103/104',
      name: 'Antiscalant & SMBS Dosing Skid',
      shortName: 'SMBS / Antiscalant',
      category: 'Membrane Protection Chemistry',
      color: '#7e22ce',
      pos: [6.6, 0, -6.2],
      fpStandPos: [6.6, -1.5],
      fpLookTarget: [6.6, 1.3, -6.2],
      orbitOffset: [3.2, 2.8, 4.0],
      schemPos: { x: 630, y: 48 },
      summary: 'Provides final chemical insurance for RO membranes: Sodium Metabisulfite (SMBS) neutralizes any trace chlorine to 0.00 ppm, while Polymeric Antiscalant prevents mineral scale precipitation at 75% recovery.',
      principle: 'Thin-film composite polyamide membranes suffer irreversible chain scission if exposed to >1,000 ppm·hrs of free chlorine. SMBS reacts instantaneously (Na₂S₂O₅ + 2Cl₂ + 3H₂O → 2NaHSO₄ + 4HCl). Phosphonate/polyacrylate antiscalant distorts crystal lattices of CaCO₃, CaSO₄, BaSO₄, and silica so they stay dissolved in the 4× concentrated brine.',
      cutawayInfo: 'Dual translucent day tanks (SMBS in cyan-tint, Antiscalant in violet) + inline static wafer mixer.',
      specs: {
        'Tank 1 (Dechlorinator)': '200 L PE — Sodium Metabisulfite (SMBS)',
        'Tank 2 (Scale Inhibitor)': '200 L PE — Dendrimer/Phosphonate Antiscalant',
        'ORP Interlock': 'AIT-102 Trips RO if ORP > 250 mV',
        'Antiscalant Dose': '3.0 mg/L Flow-Paced',
        'Inline Mixing': 'SS316L Helical Element Static Mixer'
      },
      maintenance: 'Prepare fresh SMBS solution weekly (oxidizes with air); verify ORP sensor AIT-102 calibration monthly.',
      getMetrics: (t) => [
        { label: 'Free Chlorine', value: `${t.postSMBSChlorinePPM.toFixed(2)} ppm`, unit: '100% Safe' },
        { label: 'Post-SMBS ORP', value: '175 mV', unit: '< 250 mV Limit' },
        { label: 'Antiscalant', value: t.feedFlow > 0 ? '3.0 ppm' : '0.0 ppm', unit: 'LSI Inhibited' },
        { label: 'Interlock', value: 'ARMED OK', unit: 'AIT-102' }
      ]
    },
    {
      id: 'cartridge-filter',
      stageIndex: 6,
      stageLabel: 'Stage 07',
      tag: 'CF-101/102',
      name: 'Micron Security Cartridge Filters (5 µm + 1 µm)',
      shortName: 'Micron Filters',
      category: 'Polishing Guard Filtration',
      color: '#1d4ed8',
      pos: [10.5, 0, -5.5],
      fpStandPos: [10.5, -1.5],
      fpLookTarget: [10.5, 1.5, -5.5],
      orbitOffset: [3.4, 2.8, 4.2],
      schemPos: { x: 735, y: 115 },
      summary: 'Two cartridge housings in series form the final particle barrier before the HP pumps: CF-101 (5 µm) catches carbon fines and silt, then CF-102 (1 µm) polishes the feed so SDI₁₅ stays below 3.0.',
      principle: 'Each polished SS316L swing-bolt housing holds 7 × 40-inch melt-blown polypropylene gradient-density elements. Staging coarse (5 µm) before fine (1 µm) spreads the dirt load, so the 1 µm elements last longer and the HP pump and membrane feed spacers stay clean.',
      cutawayInfo: 'X-ray exposes the 7 melt-blown cartridges in each housing, seated on spigots in the seat plate and held down by springs under the hold-down plate; nameplates mark 5 µm and 1 µm.',
      specs: {
        'Housings': '2 in Series — CF-101 (5 µm) → CF-102 (1 µm)',
        'Cartridges per Housing': '7 × 40" Melt-Blown PP',
        'Housing Material': 'Electropolished SS316L (Swing-Bolt Closure)',
        'Outlet SDI₁₅': '2.4 (Target < 3.0)',
        'Change-out ΔP': '1.0 bar per Housing (0.15 bar Clean)'
      },
      maintenance: 'NEVER backwash cartridges — replace disposable PP elements when ΔP reaches 0.8–1.0 bar; the 5 µm set is normally changed about twice as often as the 1 µm set.',
      getMetrics: (t) => [
        { label: 'Outlet Pressure', value: `${t.cfOutBar.toFixed(2)} bar`, unit: 'ΔP 0.30 bar' },
        { label: 'Silt Index SDI₁₅', value: `${t.sdi15}`, unit: '< 3.0 Spec' },
        { label: 'Micron Rating', value: '5 → 1 µm', unit: '2 × 7×40" PP' },
        { label: 'Element Life', value: '84 %', unit: 'PDT-103 OK' }
      ]
    },
    {
      id: 'hp-pump',
      stageIndex: 7,
      stageLabel: 'Stage 08',
      tag: 'HPP-101A/B',
      name: 'High-Pressure Vertical Multistage Pump',
      shortName: 'HP Multistage Pump',
      category: 'High-Pressure Boosting',
      color: '#2563eb',
      pos: [13.2, 0, 1.2],
      fpStandPos: [9.5, 1.2],
      fpLookTarget: [13.2, 1.2, 1.2],
      orbitOffset: [-4.2, 3.0, 3.8],
      schemPos: { x: 855, y: 200 },
      summary: `Boosts pre-treated water from 2.45 bar to ${RO.defaultSimParams.hpPressure} bar, overcoming natural osmotic pressure (~2.8 bar) to drive pure water molecules through semi-permeable RO membranes.`,
      principle: 'Vertical multistage SS316L stacked-impeller centrifugal pumps driven by VFD-controlled IE4 motors. The suction line drops from the micron filters and splits through a T-joint into the base inlet of both pumps; the discharges recombine through a top T-joint into the HP feed line. PG-101 + low-pressure switch LPS-101 guard the suction side, PG-102 + high-pressure switch HPS-101 guard the discharge side.',
      cutawayInfo: 'X-ray shows the 8 stages inside the sleeve — each a diffuser chamber with return-vane plate and an impeller on the shaft (spinning on the duty pump) — plus the motor stator, windings and rotor. Red LPS/HPS switch boxes sit next to their gauges.',
      specs: {
        'Pump Type': 'Vertical Multistage Centrifugal (SS316L)',
        'Configuration': '1 Duty + 1 Standby (VFD Speed Controlled)',
        'Operating Pressure': '8.0 – 22.0 bar Adjustable',
        'Suction Instruments': 'PG-101 Gauge + LPS-101 Low-Pressure Switch (< 1.2 bar)',
        'Discharge Instruments': 'PG-102 Gauge + HPS-101 High-Pressure Switch (> 22.5 bar)'
      },
      maintenance: 'Monitor VFD current, cartridge mechanical seal, and soft-ramp acceleration curves quarterly; function-test LPS-101 and HPS-101 every 6 months.',
      getMetrics: (t) => [
        { label: 'HP Discharge', value: `${t.hpBar} bar`, unit: `PG-102 • ${Math.round(t.hpBar * 14.504)} psi` },
        { label: 'Osmotic Press. π', value: `${t.osmoticBar} bar`, unit: `NDP ${t.ndpBar} bar` },
        { label: 'Shaft Power', value: `${t.hpPumpKW} kW`, unit: 'VFD 48.2 Hz' },
        { label: 'Suction Guard', value: `${t.cfOutBar.toFixed(2)} bar`, unit: 'PG-101 • LPS-101 OK' }
      ]
    },
    {
      id: 'ro-skid',
      stageIndex: 8,
      stageLabel: 'Stage 09',
      tag: 'RO-101',
      name: '2-Stage Reverse Osmosis Membrane Array',
      shortName: 'RO Membrane Skid',
      category: 'Hyperfiltration / Desalination',
      color: '#0369a1',
      pos: [6.5, 0, 5.5],
      fpStandPos: [6.5, 0.6],
      fpLookTarget: [6.5, 1.6, 5.5],
      orbitOffset: [0.5, 3.4, -6.2],
      schemPos: { x: 675, y: 295 },
      summary: `Heart of the RO plant: a 4:2 two-stage array of 6 × 8-inch FRP pressure vessels holding ${MODEL.membraneCount} spiral-wound TFC polyamide membranes (5 per vessel), rejecting ~98.8% of dissolved salts, heavy metals, silica, and viruses.`,
      principle: 'Under 14.8 bar hydraulic pressure (far exceeding osmotic pressure), water molecules dissolve into and diffuse across an ultra-thin polyamide barrier into the central permeate collection tube (~18 ppm TDS). Stage-1 (4 vessels, 20 elements) concentrate feeds Stage-2 (2 vessels, 10 elements) to lift total recovery to 75%, while the remaining 25% concentrated brine (~5,950 ppm) exits via motorized reject control valve FCV-101. The vessels are end-port type: the HP feed manifold feeds the 4 stage-1 vessels at the feed end, their concentrate is collected at the far end and carried back along the skid by the interstage line to feed the 2 stage-2 vessels, and permeate leaves the centre port of every vessel into a common permeate header. The enlarged front instrument panel carries the rotameters and pressure gauges.',
      cutawayInfo: `X-ray turns the FRP shells translucent to reveal the ${MODEL.membraneCount} spiral-wound elements — 5 per vessel, each in a fibreglass wrap with the wound leaves showing on its end faces — plus anti-telescoping devices, brine seals, interconnectors joining the glowing permeate tubes, and the thrust ring at the concentrate end.`,
      specs: {
        'Array Staging': '2-Stage (4 : 2 Vessel Array) — 5 Elements/Vessel',
        'Total Membranes': `${MODEL.membraneCount} × 8040 Spiral-Wound Polyamide TFC`,
        'Active Membrane Area': `${MODEL.membraneAreaM2.toLocaleString('en-US')} m² Total (${MODEL.elementAreaM2} m² per element)`,
        'Vessel Rating': '300 psi (20.7 bar) ASME Code FRP',
        'Vessel Ports': 'End-port: permeate on centre line, feed / concentrate offset below',
        'Array Piping': 'HP feed manifold → Stage 1 → interstage line → Stage 2 → FCV-101',
        'Instrument Panel': '4 Rotameters + 5 Pressure Gauges (Front Face)',
        'Nominal Recovery': '75% Permeate / 25% Brine Concentrate'
      },
      maintenance: 'Auto permeate-flush on shutdown; perform CIP cleaning when normalized permeate flow drops 10–15% or ΔP rises 15%.',
      getMetrics: (t) => [
        { label: 'Permeate Flow', value: `${t.permeateFlow} m³/h`, unit: `${t.permeateTDS} ppm TDS` },
        { label: 'Brine Reject', value: `${t.brineFlow} m³/h`, unit: `${t.brineTDS} ppm TDS` },
        { label: 'Salt Rejection', value: `${t.saltRejectionPct} %`, unit: `Recovery ${t.recoveryPct}%` },
        { label: 'Net Driving P.', value: `${t.ndpBar} bar`, unit: `TCF ${t.tcf}` }
      ]
    },
    {
      id: 'plc-panel',
      stageIndex: 8,
      stageLabel: 'Stage 10',
      tag: 'PLC-101',
      name: 'Central PLC & SCADA Control Cabinet',
      shortName: 'PLC / SCADA HMI',
      category: 'Automation & Telemetry',
      color: '#0f766e',
      pos: [11.2, 0, 5.4],
      fpStandPos: [11.2, 3.5],
      fpLookTarget: [11.2, 1.45, 5.4],
      orbitOffset: [-0.6, 2.4, -3.6],
      schemPos: { x: 675, y: 195 },
      summary: 'Industrial PLC cabinet housing VFDs, 4–20 mA / Modbus instrumentation I/O, safety interlocks, auto-flush sequencers, and touchscreen SCADA HMI. Mounted beside the RO skid so the membrane instrument panel stays in clear view.',
      principle: 'Continuously monitors tank levels, ORP chlorine guard, filter ΔPs, HP pump suction/discharge pressure switches (LPS-101 / HPS-101), and permeate conductivity, automatically diverting off-spec permeate or triggering alarms.',
      cutawayInfo: 'X-ray shows the panel build behind the live HMI: galvanised back plate, DIN rails, PLC CPU and I/O modules, power supply, VFD with heat-sink, breakers, contactors, terminal strip and slotted wiring ducts.',
      specs: {
        'Controller': 'Redundant Industrial PLC + 15" Touch HMI',
        'Enclosure Rating': 'IP65 Powder-Coated Steel Enclosure',
        'Drives Inside': 'HP Pump VFD + Feed Pump Soft-Starters',
        'Safety Interlocks': 'Low Tank, High ORP, LPS-101, HPS-101, High TDS',
        'Location': 'East Side of RO-101 Skid'
      },
      maintenance: 'Clean enclosure fan filters quarterly; test E-stop loop and sensor calibration semi-annually.',
      getMetrics: (t) => [
        { label: 'Total Power', value: `${t.totalKW} kW`, unit: `${t.specificEnergy} kWh/m³` },
        { label: 'System Mode', value: t.permeateFlow > 0 ? 'AUTO RUN' : 'AUX MODE', unit: 'PLC Healthy' },
        { label: 'Active Alarms', value: `${t.warnings.length}`, unit: t.warnings.length ? 'Check Banner' : '0 Faults' },
        { label: 'Conductivity', value: `${Math.round(t.permeateTDS * 1.95)} µS/cm`, unit: 'AE-101' }
      ]
    },
    {
      id: 'cip-skid',
      stageIndex: 9,
      stageLabel: 'Stage 11',
      tag: 'CIP-101',
      name: 'Clean-In-Place (CIP) & Flush Skid',
      shortName: 'CIP Cleaning Skid',
      category: 'Membrane Maintenance',
      color: '#15803d',
      pos: [1.0, 0, 6.6],
      fpStandPos: [1.0, 2.2],
      fpLookTarget: [1.0, 1.0, 6.6],
      orbitOffset: [0.8, 3.0, -4.6],
      schemPos: { x: 520, y: 390 },
      summary: 'Closed-loop chemical cleaning station used periodically to circulate heated low-pH citric acid (inorganic scale removal) and high-pH alkaline surfactant (organic/biofilm removal) through the RO stages.',
      principle: 'Conical-bottom 1,000 L HDPE mixing tank with immersion heater (35°C max), a horizontal end-suction centrifugal CIP pump (same family as P-101A/B), and a compact 5 µm CIP cartridge housing, connected via isolation valves to the Stage-1 and Stage-2 RO manifolds.',
      cutawayInfo: 'Translucent CIP tank shows the immersion heater U-tube, temperature probe and return dip pipe; X-ray reveals the CIP pump impeller and motor windings and the cartridges in the guard filter.',
      specs: {
        'CIP Tank Volume': '1,000 L Conical-Bottom HDPE',
        'CIP Pump': 'SS316L Horizontal Centrifugal (40 m³/h @ 3.2 bar)',
        'CIP Guard Filter': 'SS316L Cartridge Housing, 5 µm PP Elements',
        'Immersion Heater': '9 kW Thermostatically Limited (< 38 °C)',
        'Low-pH Clean': '2% Citric Acid (pH 2.5–3.0 for CaCO₃)',
        'High-pH Clean': '0.1% NaOH + Na-EDTA (pH 11.5 for Organics)'
      },
      maintenance: 'Switch Plant Mode to "CIP Membrane Cleaning" to watch the closed-loop CIP circulation.',
      getMetrics: (t) => [
        { label: 'CIP Loop', value: t.permeateFlow === 0 && t.brineFlow === 0 ? 'CIRCULATING' : 'STANDBY', unit: 'Valves Closed' },
        { label: 'Solution Temp', value: '32.0 °C', unit: 'Heater Ready' },
        { label: 'CIP Filter', value: '5 µm Clean', unit: 'ΔP 0.12 bar' },
        { label: 'Next Scheduled', value: 'In 410 hrs', unit: 'Normalized OK' }
      ]
    },
    {
      id: 'post-treatment',
      stageIndex: 10,
      stageLabel: 'Stage 12A',
      tag: 'UV-101',
      name: 'pH Adjustment, Remineralization & UV Sterilizer',
      shortName: 'pH Trim & UV',
      category: 'Permeate Conditioning',
      color: '#0e7490',
      pos: [-4.0, 0, 5.2],
      fpStandPos: [-4.0, 1.4],
      fpLookTarget: [-4.0, 1.2, 5.2],
      orbitOffset: [0.5, 2.8, -4.4],
      schemPos: { x: 370, y: 295 },
      summary: 'Corrects slightly acidic RO permeate (pH ~6.1 due to dissolved CO₂ passing the membranes) up to balanced pH 7.3, restores trace mineral alkalinity, and delivers a 40 mJ/cm² 254 nm UV disinfection barrier through an extended UV chamber.',
      principle: 'Dissolved CO₂ gas is non-ionic and passes freely through RO membranes, shifting carbonic equilibrium downward. Food-grade NaOH / mineral dosing stabilizes the Langelier Saturation Index (preventing pipe corrosion) before water flows through a long polished SS316L UV-C reactor that inactivates 99.99% of microorganisms without adding taste or chemicals.',
      cutawayInfo: 'X-ray shows four glowing low-pressure amalgam lamps, each in a quartz sleeve sealed by compression nuts at both end plates, the wiper plate on its drive rod, and the UV intensity sensor.',
      specs: {
        'pH Correction': 'Food-Grade NaOH / Mineral Dosing (pH 7.3)',
        'UV Reactor': 'Extended 2.4 m SS316L Chamber, Low-Pressure Amalgam Lamps',
        'UV Dose': '42 mJ/cm² @ 254 nm (98% UVT)',
        'Inlet → Outlet pH': 'pH 6.1 → pH 7.3 Non-Corrosive',
        'Microbial Log Red.': '4-Log (99.99% Inactivation)'
      },
      maintenance: 'Clean quartz sleeves every 6 months; replace UV amalgam lamps after 12,000 operating hours.',
      getMetrics: (t) => [
        { label: 'Inlet → Out pH', value: `${t.roPermeatePH} → ${t.productPH}`, unit: 'Balanced LSI' },
        { label: 'UV-C Dose', value: t.permeateFlow > 0 ? '42 mJ/cm²' : 'Standby', unit: '254 nm Lamp' },
        { label: 'Product TDS', value: `${t.permeateTDS + 4} ppm`, unit: 'Remineralized' },
        { label: 'Flow Rate', value: `${t.permeateFlow} m³/h`, unit: 'AT-101 OK' }
      ]
    },
    {
      id: 'ozone-skid',
      stageIndex: 10,
      stageLabel: 'Stage 12B',
      tag: 'OZ-101',
      name: 'Ozonator, Oxygen Concentrator & Recirculation Loop',
      shortName: 'Ozone Recirculation',
      category: 'Residual Disinfection',
      color: '#4338ca',
      pos: [-7.2, 0, 7.5],
      fpStandPos: [-7.0, 4.6],
      fpLookTarget: [-7.2, 1.0, 7.5],
      orbitOffset: [3.4, 2.8, -4.4],
      schemPos: { x: 315, y: 372 },
      summary: 'Keeps the stored treated water sanitized after UV: an oxygen concentrator feeds an ozonator, and a recirculation pump draws water out of TK-102, passes it through a venturi injector where ozone gas is drawn in, and returns it straight back into TK-102.',
      principle: 'Pressure-swing adsorption concentrates O₂ to ~93%, and corona discharge in the ozonator converts part of it to ozone (3O₂ → 2O₃). The venturi throat creates suction that pulls the ozone gas line into the circulating water. Ozone is a stronger oxidant than chlorine and decays back to oxygen, leaving no taste or by-product residue at these doses.',
      cutawayInfo: 'X-ray opens both cabinets: corona-discharge ozone cells, high-voltage transformer, control PCB and fan in the ozonator; two zeolite sieve columns, oil-free compressor, product tank and valve block in the O₂ concentrator. The venturi, recirculation pump and loop piping sit beside TK-102.',
      specs: {
        'Ozonator': '20 g/h Corona Discharge, Air-Cooled',
        'Oxygen Concentrator': '5 LPM @ 93% ± 3% O₂ (PSA)',
        'Recirculation Pump': '2.2 kW SS316 Horizontal Centrifugal (12 m³/h)',
        'Gas Injection': 'PVDF Venturi Injector + Gas-Line Check Valve',
        'Dissolved O₃ Target': '0.2 – 0.4 mg/L in TK-102'
      },
      maintenance: 'Check O₂ purity and the concentrator intake filter monthly; inspect the venturi and gas-line check valve quarterly; the ambient ozone monitor alarms at 0.1 ppm.',
      getMetrics: (t) => [
        { label: 'O₃ Output', value: t.permeateFlow > 0 ? '20 g/h' : 'Standby', unit: '93% O₂ Feed' },
        { label: 'Recirc. Flow', value: '12.0 m³/h', unit: 'TK-102 Loop' },
        { label: 'Dissolved O₃', value: t.permeateFlow > 0 ? '0.30 mg/L' : '0.00 mg/L', unit: 'AIT-103' },
        { label: 'Tank Turnover', value: '4.2 h', unit: '50 m³ / 12 m³/h' }
      ]
    },
    {
      id: 'permeate-tank',
      stageIndex: 11,
      stageLabel: 'Stage 13',
      tag: 'TK-102',
      name: 'Pure Permeate Storage Tank & Booster',
      shortName: 'Treated Water Tank',
      category: 'Purified Water Storage',
      color: '#0284c7',
      pos: [-10.8, 0, 5.8],
      fpStandPos: [-10.8, 1.0],
      fpLookTarget: [-10.8, 2.5, 5.8],
      orbitOffset: [4.8, 4.4, -6.2],
      schemPos: { x: 185, y: 295 },
      summary: 'Sanitary SS304 storage tank (50 m³) holding purified, pH-balanced, UV-sterilized and ozonated RO product water, with an integrated distribution booster pump delivering clean water to plant point-of-use.',
      principle: 'Equipped with a 0.2-micron hydrophobic vent breather filter, external sight-glass level tube and inspection ladder, level transmitter LIT-102 (stops the RO plant gently with a permeate flush at 95% full), the OZ-101 recirculation loop, and a plinth-mounted SS316 distribution booster fed from a bottom outlet nozzle through an isolation valve, with a check valve on its discharge.',
      cutawayInfo: 'X-ray shows the treated-water column, the inlet down-pipe, the ozone return diffuser, the vortex breaker over the booster suction, and the LIT-102 level transmitter; the white sight tube on the front shows the level.',
      specs: {
        'Capacity': '50,000 Liters (50 m³) Sanitary SS304',
        'Dimensions': 'Ø 4.0 m × 5.4 m Height (same as TK-103)',
        'Access & Level': 'Inspection Ladder + External Sight-Glass Tube',
        'Vent Protection': '0.2 µm Hydrophobic PTFE Vent Filter',
        'Product Quality': '< 25 ppm TDS, pH 7.3, 0.0 NTU',
        'Distribution Pump': '5.5 kW SS316L Sanitary Booster (4.0 bar)'
      },
      maintenance: 'Sanitize tank & inspect 0.2 µm breather filter semi-annually.',
      getMetrics: (t) => [
        { label: 'Permeate Inflow', value: `${t.permeateFlow} m³/h`, unit: `${t.recoveryPct}% Rec.` },
        { label: 'Final Water TDS', value: `${t.permeateTDS + 4} ppm`, unit: `${t.saltRejectionPct}% Rej.` },
        { label: 'Product pH', value: `${t.productPH}`, unit: 'Potable/Process' },
        { label: 'Storage Level', value: '84.2 %', unit: 'LIT-102 (42.1 m³)' }
      ]
    },
    {
      id: 'brine-tank',
      stageIndex: 11,
      stageLabel: 'Stage 14',
      tag: 'TK-103',
      name: 'Concentrate / Reject Recovery Tank',
      shortName: 'Reject Water Tank',
      category: 'Concentrate Management',
      color: '#ea580c',
      pos: [-16.3, 0, 6.2],
      fpStandPos: [-16.3, 2.3],
      fpLookTarget: [-16.3, 2.4, 6.2],
      orbitOffset: [4.8, 4.4, -6.2],
      schemPos: { x: 185, y: 398 },
      summary: 'Collects the 25% concentrated brine stream rejected by the RO membranes for greywater reuse (cooling tower makeup / toilet flushing) or ZLD evaporator feed. Filter backwash water goes to drain and never enters this tank.',
      principle: 'Receives concentrate via the overhead reject header at ~5,950 ppm TDS. Because pre-treatment removed all suspended solids, RO concentrate is particle-free and suitable for secondary utility reuse or Brine-RO recovery. Same size as TK-102, with ladder, sight-glass level tube, conductivity and level probes.',
      cutawayInfo: 'X-ray shows the concentrate column, the reject inlet down-pipe, and the conductivity and level probes; the white sight tube on the front shows the level.',
      specs: {
        'Capacity': '50,000 Liters (50 m³) Heavy-Wall HDPE',
        'Dimensions': 'Ø 4.0 m × 5.4 m Height (same as TK-102)',
        'Access & Level': 'Inspection Ladder + External Sight-Glass Tube',
        'Concentrate Share': '25% of Feed (~16.7 m³/h Nominal)',
        'Concentration Factor': '4.0× Feed Salinity (@ 75% Recovery)',
        'Reuse Pathway': 'Utility Greywater / Neutralized Discharge'
      },
      maintenance: 'Check antiscalant stability to avoid gypsum precipitation during extended stagnation.',
      getMetrics: (t) => [
        { label: 'Reject Inflow', value: `${t.brineFlow} m³/h`, unit: `${(100 - t.recoveryPct).toFixed(1)}% Stream` },
        { label: 'Brine TDS', value: `${t.brineTDS} ppm`, unit: '4.0× Concentrated' },
        { label: 'Tank Level', value: '56.0 %', unit: 'LIT-103 (28.0 m³)' },
        { label: 'Reuse Status', value: 'Active Transfer', unit: 'Utility Loop' }
      ]
    }
  ];

  /**
   * 3D & 2D Synchronized Industrial Piping Network
   * Strictly orthogonal 90-degree routing. Coordinates are world metres and mate with the
   * nozzle/manifold geometry built in machines.js.
   * `valve: false` suppresses the generic red handwheel on the first segment.
   */
  RO.PIPES = [
    {
      id: 'pipe-01',
      tag: 'RW-101-DN150',
      name: 'Raw Water Suction Header',
      from: 'raw-tank',
      to: 'feed-pump',
      stageWindow: [0.0, 0.10],
      fluidType: 'Raw Feed Water',
      material: 'uPVC Sch 80 • DN150',
      color: 0x2b9eb3,
      hex: '#2b9eb3',
      radius: 0.092,
      flangeStart: true, // bolted to the TK-101 bottom outlet nozzle
      modes: ['production', 'guided', 'backwash'],
      // Runs round the back of the skid and enters the suction T-header on the pumps' front faces
      points: [
        [-13.45, 0.60, -6.00],
        [-12.00, 0.60, -6.00],
        [-12.00, 0.60, -7.05],
        [-8.75, 0.60, -7.05],
        [-8.75, 0.60, -5.80],
        [-9.25, 0.60, -5.80]
      ],
      schemPath: 'M 102 133 L 199 133 L 199 129',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: '0.45 bar', tds: `${t.feedTDS} ppm`, extra: 'Turbidity 8.4 NTU' })
    },
    {
      id: 'pipe-02',
      tag: 'FW-101-DN125',
      name: 'Pressurized Raw Feed Header',
      from: 'feed-pump',
      to: 'mmf-vessel',
      stageWindow: [0.10, 0.28],
      fluidType: 'Coagulated & Chlorinated Feed',
      material: 'uPVC Sch 80 • DN125',
      color: 0x38bdf8,
      hex: '#38bdf8',
      radius: 0.078,
      valve: false, // FIT-101 digital flow meter + PI-101 gauge sit on the riser instead
      modes: ['production', 'guided', 'backwash'],
      points: [
        [-9.92, 1.30, -5.80],
        [-9.92, 2.10, -5.80],
        [-9.92, 2.10, -4.35],
        [-2.80, 2.10, -4.35]
      ],
      schemPath: 'M 203 105 L 203 95 L 368 95',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: `${t.feedBar.toFixed(2)} bar`, tds: `${t.feedTDS} ppm`, extra: 'FIT-101 • Cl₂ 1.2 ppm • PAC 3.5 ppm' })
    },
    {
      id: 'pipe-03',
      tag: 'CH-101-DN20',
      name: 'NaOCl & Coagulant Dosing Line',
      from: 'pre-dosing',
      to: 'mmf-vessel',
      stageWindow: [0.16, 0.24],
      fluidType: 'NaOCl + PAC Chemical Dosing',
      material: 'PVDF Tubing • DN20',
      color: 0xf59e0b,
      hex: '#f59e0b',
      radius: 0.032,
      endFitting: true, // injection quill boss on the feed header
      modes: ['production', 'guided'],
      points: [
        [-6.50, 0.92, -5.48],
        [-6.50, 2.10, -5.48],
        [-6.50, 2.10, -4.43]
      ],
      schemPath: 'M 290 70 L 290 95',
      getInfo: () => ({ flow: '4.3 L/h', press: '4.2 bar', tds: 'Reagent', extra: 'ORP Target 665 mV' })
    },
    {
      id: 'pipe-04',
      tag: 'MF-101-DN125',
      name: 'Multimedia Filtered Transfer Line',
      from: 'mmf-vessel',
      to: 'acf-vessel',
      stageWindow: [0.28, 0.42],
      fluidType: 'Depth-Filtered Water (<15 µm)',
      material: 'uPVC Sch 80 • DN125',
      color: 0x0ea5e9,
      hex: '#0ea5e9',
      radius: 0.078,
      valve: false, // the outlet valve is part of the 5-valve manifold
      modes: ['production', 'guided'],
      points: [
        [-2.20, 0.70, -3.95],
        [0.10, 0.70, -3.95],
        [0.10, 2.10, -3.95],
        [0.10, 2.10, -4.35],
        [1.80, 2.10, -4.35]
      ],
      schemPath: 'M 412 131 L 452 131 L 452 95 L 493 95',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: `${t.mmfOutBar.toFixed(2)} bar`, tds: `${t.feedTDS} ppm`, extra: `Turbidity ${t.filteredTurbidity} NTU` })
    },
    {
      id: 'pipe-05',
      tag: 'AC-101-DN125',
      name: 'Dechlorinated Pre-RO Header',
      from: 'acf-vessel',
      to: 'cartridge-filter',
      stageWindow: [0.42, 0.58],
      fluidType: 'Carbon-Treated & Antiscalant Conditioned',
      material: 'uPVC Sch 80 • DN125',
      color: 0x06b6d4,
      hex: '#06b6d4',
      radius: 0.078,
      valve: false,
      modes: ['production', 'guided'],
      points: [
        [2.40, 0.70, -3.95],
        [4.45, 0.70, -3.95],
        [4.45, 2.21, -3.95],
        [8.35, 2.21, -3.95],
        [8.35, 2.21, -5.50],
        [9.20, 2.21, -5.50]
      ],
      schemPath: 'M 537 131 L 570 131 L 570 104 L 709 104',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: `${t.acfOutBar.toFixed(2)} bar`, tds: `${t.feedTDS} ppm`, extra: 'Free Cl₂ 0.00 ppm' })
    },
    {
      id: 'pipe-06',
      tag: 'CH-102-DN20',
      name: 'SMBS & Antiscalant Injection Line',
      from: 'ro-dosing',
      to: 'cartridge-filter',
      stageWindow: [0.48, 0.56],
      fluidType: 'SMBS Dechlorinator + Antiscalant',
      material: 'PVDF Tubing • DN20',
      color: 0xa855f7,
      hex: '#a855f7',
      radius: 0.032,
      endFitting: true,
      modes: ['production', 'guided'],
      points: [
        [6.60, 0.92, -5.48],
        [6.60, 2.21, -5.48],
        [6.60, 2.21, -4.03]
      ],
      schemPath: 'M 630 70 L 630 104',
      getInfo: () => ({ flow: '2.8 L/h', press: '3.5 bar', tds: 'Inhibitor', extra: 'ORP 175 mV • Scale Guard' })
    },
    {
      id: 'pipe-07',
      tag: 'CF-101-SS316',
      name: '1µm Polished HP Suction Header (Overhead Bridge)',
      from: 'cartridge-filter',
      to: 'hp-pump',
      stageWindow: [0.58, 0.68],
      fluidType: '1µm Polished RO Feed (SDI < 3)',
      material: 'SS316L Sch 10 • DN125',
      color: 0x3b82f6,
      hex: '#3b82f6',
      radius: 0.076,
      valve: false,
      modes: ['production', 'guided'],
      // Drops straight down into the suction T-joint that feeds the base of both HP pumps
      points: [
        [11.80, 1.01, -5.50],
        [12.45, 1.01, -5.50],
        [12.45, 3.65, -5.50],
        [12.45, 3.65, 1.20],
        [12.45, 0.37, 1.20]
      ],
      schemPath: 'M 761 130 L 808 130 L 808 224 L 833 224',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: `${t.cfOutBar.toFixed(2)} bar`, tds: `${t.feedTDS} ppm`, extra: `SDI₁₅ ${t.sdi15} • PG-101 / LPS-101` })
    },
    {
      id: 'pipe-08',
      tag: 'HP-101-SS316',
      name: 'High-Pressure RO Feed Header',
      from: 'hp-pump',
      to: 'ro-skid',
      stageWindow: [0.68, 0.78],
      fluidType: 'High-Pressure RO Feed',
      material: 'SS316L Sch 40 • DN100 (300 psi)',
      color: 0x2563eb,
      hex: '#2563eb',
      radius: 0.074,
      valve: false,
      modes: ['production', 'guided'],
      points: [
        [13.82, 1.35, 1.20],
        [13.82, 3.65, 1.20],
        [13.82, 3.65, 5.50],
        [9.85, 3.65, 5.50],
        [9.85, 1.41, 5.50],
        [9.50, 1.41, 5.50]
      ],
      schemPath: 'M 877 224 L 892 224 L 892 295 L 733 295',
      getInfo: (t) => ({ flow: `${t.feedFlow} m³/h`, press: `${t.hpBar} bar`, tds: `${t.feedTDS} ppm`, extra: `NDP ${t.ndpBar} bar • PG-102 / HPS-101` })
    },
    {
      id: 'pipe-09',
      tag: 'PM-101-SS316',
      name: 'RO Permeate Header',
      from: 'ro-skid',
      to: 'post-treatment',
      stageWindow: [0.78, 0.88],
      fluidType: 'Desalinated RO Permeate',
      material: 'SS316L Sanitary • DN100',
      color: 0x0284c7,
      hex: '#0284c7',
      radius: 0.070,
      modes: ['production', 'guided'],
      points: [
        [3.30, 2.85, 5.50],
        [3.30, 3.55, 5.50],
        [-3.05, 3.55, 5.50],
        [-3.05, 3.55, 5.20],
        [-3.05, 1.50, 5.20]
      ],
      schemPath: 'M 617 289 L 401 289',
      getInfo: (t) => ({ flow: `${t.permeateFlow} m³/h`, press: '1.35 bar', tds: `${t.permeateTDS} ppm`, extra: `pH ${t.roPermeatePH} • ${t.saltRejectionPct}% Salt Rej.` })
    },
    {
      id: 'pipe-10',
      tag: 'PW-101-SS316',
      name: 'Sterilized Product Water Line',
      from: 'post-treatment',
      to: 'permeate-tank',
      stageWindow: [0.88, 0.96],
      fluidType: 'UV-Sterilized Remineralized Product Water',
      material: 'SS316L Sanitary • DN100',
      color: 0x0891b2,
      hex: '#0891b2',
      radius: 0.070,
      flangeEnd: true, // TK-102 side inlet nozzle
      modes: ['production', 'guided'],
      points: [
        [-5.05, 1.50, 5.20],
        [-6.55, 1.50, 5.20],
        [-6.55, 4.45, 5.20],
        [-6.55, 4.45, 5.80],
        [-8.85, 4.45, 5.80]
      ],
      schemPath: 'M 333 289 L 211 289',
      getInfo: (t) => ({ flow: `${t.permeateFlow} m³/h`, press: '1.10 bar', tds: `${t.permeateTDS + 4} ppm`, extra: `pH ${t.productPH} • UV 42 mJ/cm²` })
    },
    {
      id: 'pipe-11',
      tag: 'BR-101-DUPLEX',
      name: 'Concentrate / Brine Reject Overhead Header',
      from: 'ro-skid',
      to: 'brine-tank',
      stageWindow: [0.80, 1.0],
      fluidType: '4× Concentrated Brine Reject',
      material: 'Duplex SS / Sch 80 • DN80',
      color: 0xea580c,
      hex: '#ea580c',
      radius: 0.060,
      valve: false, // FCV-101 sits on this line instead
      flangeEnd: true, // TK-103 side inlet nozzle
      modes: ['production', 'guided'],
      points: [
        [3.50, 2.50, 5.50],
        [3.05, 2.50, 5.50],
        [3.05, 2.50, 8.55],
        [3.05, 3.60, 8.55],
        [-16.30, 3.60, 8.55],
        [-16.30, 3.60, 8.15]
      ],
      schemPath: 'M 639 324 L 639 436 L 244 436 L 244 405 L 209 405',
      getInfo: (t) => ({ flow: `${t.brineFlow} m³/h`, press: '1.80 bar', tds: `${t.brineTDS} ppm`, extra: '25% Reject via FCV-101' })
    },
    {
      id: 'pipe-12',
      tag: 'CIP-101-LOOP',
      name: 'CIP Chemical Cleaning Supply & Return Loop',
      from: 'cip-skid',
      to: 'ro-skid',
      stageWindow: [0.0, 1.0],
      fluidType: 'Heated Citric / Alkaline CIP Solution',
      material: 'SS316L • DN80',
      color: 0x10b981,
      hex: '#10b981',
      radius: 0.055,
      modes: ['cip'],
      points: [
        [2.14, 0.63, 6.95],
        [2.55, 0.63, 6.95],
        [2.55, 0.35, 6.95],
        [9.50, 0.35, 6.95],
        [9.50, 0.35, 5.50],
        [9.50, 0.97, 5.50]
      ],
      schemPath: 'M 552 396 L 675 396 L 675 324',
      getInfo: () => ({ flow: '38.0 m³/h', press: '2.80 bar', tds: 'CIP 2% Sol.', extra: '32 °C Closed-Loop Clean' })
    },
    {
      id: 'pipe-13',
      tag: 'BW-101-DRAIN',
      name: 'MGF-101 Backwash Drain Line',
      from: 'mmf-vessel',
      to: 'drain',
      drain: true,
      stageWindow: [0.0, 1.0],
      fluidType: 'Backwash & Rinse Effluent (to Drain)',
      material: 'uPVC Sch 80 • DN100',
      color: 0x8a6a3c,
      hex: '#8a6a3c',
      radius: 0.062,
      valve: false,
      modes: ['backwash'],
      // Leaves the manifold drain column, drops to floor level and runs behind the vessel to the floor drain
      points: [
        [-1.60, 3.20, -4.35],
        [-1.60, 0.35, -4.35],
        [-0.85, 0.35, -4.35],
        [-0.85, 0.35, -7.35],
        [-0.85, 0.10, -7.35]
      ],
      schemPath: 'M 383 141 L 383 194',
      getInfo: () => ({ flow: '42.0 m³/h', press: '1.60 bar', tds: 'Suspended Solids', extra: 'To floor drain — never to TK-103' })
    },
    {
      id: 'pipe-14',
      tag: 'BW-102-DRAIN',
      name: 'ACF-101 Backwash Drain Line',
      from: 'acf-vessel',
      to: 'drain',
      drain: true,
      stageWindow: [0.0, 1.0],
      fluidType: 'Backwash & Rinse Effluent (to Drain)',
      material: 'uPVC Sch 80 • DN100',
      color: 0x8a6a3c,
      hex: '#8a6a3c',
      radius: 0.062,
      valve: false,
      modes: ['backwash'],
      points: [
        [3.00, 3.20, -4.35],
        [3.00, 0.35, -4.35],
        [3.75, 0.35, -4.35],
        [3.75, 0.35, -7.35],
        [3.75, 0.10, -7.35]
      ],
      schemPath: 'M 508 141 L 508 194',
      getInfo: () => ({ flow: '42.0 m³/h', press: '1.60 bar', tds: 'Carbon Fines', extra: 'To floor drain — never to TK-103' })
    },
    {
      id: 'pipe-15',
      tag: 'OZ-101-SUCT',
      name: 'Ozone Loop Suction (out of TK-102)',
      from: 'permeate-tank',
      to: 'ozone-skid',
      stageWindow: [0.94, 1.0],
      fluidType: 'Stored Treated Water',
      material: 'SS316L Sanitary • DN50',
      color: 0x0891b2,
      hex: '#0891b2',
      radius: 0.045,
      valve: false,
      flangeStart: true,
      modes: ['production', 'guided'],
      points: [
        [-9.39, 0.435, 7.15],
        [-8.28, 0.435, 7.15]
      ],
      schemPath: 'M 207 318 L 226 318 L 226 380 L 287 380',
      getInfo: () => ({ flow: '12.0 m³/h', press: '0.30 bar', tds: 'Product Water', extra: 'Recirculation pump suction' })
    },
    {
      id: 'pipe-16',
      tag: 'OZ-101-RET',
      name: 'Ozonated Return (back into TK-102)',
      from: 'ozone-skid',
      to: 'permeate-tank',
      stageWindow: [0.94, 1.0],
      fluidType: 'Ozonated Treated Water',
      material: 'SS316L Sanitary • DN50',
      color: 0x4f46e5,
      hex: '#4f46e5',
      radius: 0.045,
      valve: false,
      flangeEnd: true,
      modes: ['production', 'guided'],
      points: [
        [-8.11, 0.77, 7.15],
        [-8.11, 2.90, 7.15],
        [-9.39, 2.90, 7.15]
      ],
      schemPath: 'M 293 374 L 293 300 L 207 300',
      getInfo: () => ({ flow: '12.0 m³/h', press: '1.80 bar', tds: 'O₃ 0.3 mg/L', extra: 'Through venturi injector' })
    },
    {
      id: 'pipe-17',
      tag: 'OZ-101-GAS',
      name: 'Ozone Gas Line (Ozonator → Venturi)',
      from: 'ozone-skid',
      to: 'ozone-skid',
      stageWindow: [0.94, 1.0],
      fluidType: 'Ozone Gas (O₃ in O₂)',
      material: 'PTFE Tubing • 10 mm',
      color: 0x7c3aed,
      hex: '#7c3aed',
      radius: 0.022,
      valve: false,
      modes: ['production', 'guided'],
      points: [
        [-7.45, 0.90, 7.65],
        [-7.70, 0.90, 7.65],
        [-7.70, 1.60, 7.65],
        [-7.70, 1.60, 7.15],
        [-7.98, 1.60, 7.15]
      ],
      schemPath: 'M 307 358 L 296 358',
      getInfo: () => ({ flow: '5 LPM gas', press: '0.8 bar', tds: '~6% O₃ w/w', extra: 'Drawn in by venturi suction' })
    }
  ];

  /**
   * ISA Instrumentation & Telemetry Tags (Round Gauge Bubbles with Stem Lines)
   */
  RO.SENSORS = [
    { id: 'LIT-101', name: 'Raw Tank Ultrasonic Level', x: 75, y: 50, stemTo: [75, 80], machineId: 'raw-tank', range: '0–100%', alarm: 'Low < 15% Trips P-101', getVal: () => '78%' },
    { id: 'FIT-101', name: 'Digital Inline Feed Flow Meter', x: 244, y: 66, stemTo: [244, 95], machineId: 'feed-pump', range: '0–100 m³/h', alarm: 'Low < 40 m³/h', getVal: (t) => `${t.feedFlow}` },
    { id: 'AIT-101', name: 'Pre-Filter Chlorine ORP Probe', x: 336, y: 66, stemTo: [336, 95], machineId: 'pre-dosing', range: '0–1000 mV', alarm: 'Target 650–700 mV', getVal: () => '665mV' },
    { id: 'PDT-101', name: 'Multimedia Filter Diff. Pressure', x: 390, y: 54, stemTo: [390, 86], machineId: 'mmf-vessel', range: '0.0–1.5 bar', alarm: 'Backwash > 0.80 bar', getVal: () => '0.45b' },
    { id: 'PDT-102', name: 'Carbon Filter Diff. Pressure', x: 515, y: 54, stemTo: [515, 86], machineId: 'acf-vessel', range: '0.0–1.5 bar', alarm: 'Backwash > 0.80 bar', getVal: () => '0.40b' },
    { id: 'AIT-102', name: 'RO Guard ORP / Free Cl₂ Interlock', x: 678, y: 68, stemTo: [678, 104], machineId: 'ro-dosing', range: '0–500 mV', alarm: 'TRIP RO > 250 mV', getVal: () => '175mV' },
    { id: 'PDT-103', name: 'Cartridge Housings Diff. Pressure', x: 735, y: 58, stemTo: [735, 86], machineId: 'cartridge-filter', range: '0.0–1.5 bar', alarm: 'Replace > 0.90 bar', getVal: () => '0.30b' },
    { id: 'PG-101', name: 'HP Pump Suction Pressure Gauge', x: 838, y: 152, stemTo: [808, 152], machineId: 'hp-pump', range: '0–6 bar', alarm: 'Paired with LPS-101', getVal: (t) => `${t.cfOutBar.toFixed(1)}b` },
    { id: 'LPS-101', name: 'Low Pressure Switch (Suction)', x: 870, y: 120, stemTo: [808, 128], machineId: 'hp-pump', range: 'Switch', alarm: 'Trips HP pump < 1.2 bar', getVal: (t) => (t.cfOutBar > 1.2 ? 'OK' : 'TRIP') },
    { id: 'HPS-101', name: 'High Pressure Switch (Discharge)', x: 930, y: 222, stemTo: [892, 222], machineId: 'hp-pump', range: 'Switch', alarm: 'Trips HP pump > 22.5 bar', getVal: (t) => (t.hpBar < 22.5 ? 'OK' : 'TRIP') },
    { id: 'PG-102', name: 'HP Pump Discharge Pressure Gauge', x: 930, y: 262, stemTo: [892, 262], machineId: 'hp-pump', range: '0–25 bar', alarm: 'Paired with HPS-101', getVal: (t) => `${t.hpBar}b` },
    { id: 'AE-101', name: 'Permeate TDS / Conductivity', x: 510, y: 256, stemTo: [510, 289], machineId: 'ro-skid', range: '0–200 ppm', alarm: 'Dump Valve > 65 ppm', getVal: (t) => `${t.permeateTDS}ppm` },
    { id: 'FCV-101', name: 'Motorized Brine Concentrate Valve', x: 602, y: 368, stemTo: [639, 368], machineId: 'ro-skid', range: '0–100% Open', alarm: 'Controls 75% Recovery', getVal: (t) => `${t.brineFlow}` },
    { id: 'AT-101', name: 'Product pH & UV Intensity Sensor', x: 274, y: 256, stemTo: [274, 289], machineId: 'post-treatment', range: 'pH 6.5–8.5', alarm: 'UV Low < 30 mJ/cm²', getVal: (t) => `pH${t.productPH}` },
    { id: 'AIT-103', name: 'Dissolved Ozone Sensor (TK-102 Loop)', x: 258, y: 342, stemTo: [226, 342], machineId: 'ozone-skid', range: '0–2 mg/L', alarm: 'High > 0.5 mg/L', getVal: (t) => (t.permeateFlow > 0 ? '0.30' : '0.00') },
    { id: 'LIT-102', name: 'Permeate Tank Sanitary Level', x: 118, y: 295, stemTo: [163, 295], machineId: 'permeate-tank', range: '0–100%', alarm: 'Full Stop @ 95%', getVal: () => '84%' }
  ];

  /**
   * Guided Process Walkthrough Stages (for Playable Step-by-Step Story Animation)
   */
  RO.TOUR_STEPS = [
    {
      progress: 0.08,
      machineId: 'raw-tank',
      title: '1. Raw Water Intake & Equalization',
      narration: 'Brackish feed water (1,500 ppm TDS, 8.4 NTU turbidity) enters the 60 m³ Equalization Tank (TK-101), dampening supply fluctuations and settling coarse grit.'
    },
    {
      progress: 0.16,
      machineId: 'feed-pump',
      title: '2. Low-Pressure Feed Pumping',
      narration: 'Duty centrifugal pump P-101A draws water into the centre of its front face and boosts it to 3.6 bar at 66.7 m³/h; the FIT-101 digital flow meter and PI-101 gauge on the feed header confirm the duty point.'
    },
    {
      progress: 0.24,
      machineId: 'pre-dosing',
      title: '3. Disinfection & Coagulation Dosing',
      narration: 'Metering pumps inject Sodium Hypochlorite (1.2 ppm) to prevent bio-slime and PAC coagulant (3.5 ppm) to agglomerate sub-micron colloids into filterable micro-flocs.'
    },
    {
      progress: 0.35,
      machineId: 'mmf-vessel',
      title: '4. Multimedia Depth Filtration',
      narration: 'Feed enters the middle of the MGF-101 5-valve manifold and flows down through Anthracite, Quartz Sand and Garnet beds, trapping flocs down to 10 µm and dropping turbidity below 0.4 NTU. In service, 2 valves are open and 3 closed.'
    },
    {
      progress: 0.46,
      machineId: 'acf-vessel',
      title: '5. Activated Carbon Dechlorination',
      narration: 'Granular Activated Carbon in ACF-101 catalytically strips free chlorine and adsorbs dissolved organics (TOC), shielding the downstream polyamide RO membranes from oxidation.'
    },
    {
      progress: 0.56,
      machineId: 'ro-dosing',
      title: '6. SMBS Chlorine Scavenging & Antiscalant',
      narration: 'SMBS neutralizes any trace chlorine to 0.00 ppm (verified by ORP probe AIT-102), while Polymeric Antiscalant prevents calcium and silica crystals from scaling membranes.'
    },
    {
      progress: 0.65,
      machineId: 'cartridge-filter',
      title: '7. 5 µm + 1 µm Security Cartridge Guard',
      narration: 'Two SS316 housings in series — CF-101 with 5 µm and CF-102 with 1 µm polypropylene elements — capture stray carbon fines, guaranteeing Silt Density Index SDI₁₅ < 3.0.'
    },
    {
      progress: 0.75,
      machineId: 'hp-pump',
      title: '8. High-Pressure Multistage Boosting',
      narration: 'The suction T-joint feeds the base of both HPP-101 pumps; the duty pump ramps feed pressure to 14.8 bar (215 psi), well above osmotic pressure (~2.8 bar). LPS-101 and HPS-101 guard suction and discharge.'
    },
    {
      progress: 0.85,
      machineId: 'ro-skid',
      title: '9. Two-Stage Reverse Osmosis Separation',
      narration: `Inside the 4:2 FRP pressure vessel array, ${MODEL.membraneCount} spiral-wound TFC polyamide membranes (5 per vessel) reject 98.8% of dissolved salts — splitting flow into 75% pure permeate (~18 ppm) and 25% concentrated brine.`
    },
    {
      progress: 0.92,
      machineId: 'post-treatment',
      title: '10. pH Trim & 254 nm UV Sterilization',
      narration: 'Permeate pH is balanced from 6.1 to non-corrosive 7.3 and sterilized through the extended 42 mJ/cm² SS316L UV-C reactor for 99.99% microbial safety.'
    },
    {
      progress: 0.97,
      machineId: 'ozone-skid',
      title: '11. Ozone Recirculation Loop',
      narration: 'Beside TK-102, the oxygen concentrator feeds the ozonator; the recirculation pump draws stored water out of TK-102, the venturi pulls ozone gas into it, and the water returns straight to TK-102.'
    },
    {
      progress: 1.0,
      machineId: 'permeate-tank',
      title: '12. Treated Water Storage & Reject Recovery',
      narration: 'Product water is stored in TK-102 for plant distribution, while concentrate flows overhead into the equally sized reject tank TK-103. Filter backwash goes to drain, never to the tanks.'
    }
  ];


export { RO };
