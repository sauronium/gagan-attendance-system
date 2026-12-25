// @ts-nocheck
import { RO } from '../data/plant';
/**
 * schematic2d.js
 * Interactive 2D Engineering Sheet P&ID Process Schematic with Authentic Machine-Shaped Silhouettes
 * + Top-Down Drafting-Paper Floor Plan Collider Radar.
 * Bi-directionally synchronized with the 3D Three.js RO Plant, Tooltips, and First-Person Controller.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
  const INK = '#14213d';

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  // ISA bowtie valve symbol (two touching triangles) centred on (x, y)
  function bowtie(parent, x, y, vertical, open) {
    const d = vertical
      ? `M ${x - 3} ${y - 4} L ${x + 3} ${y - 4} L ${x - 3} ${y + 4} L ${x + 3} ${y + 4} Z`
      : `M ${x - 4} ${y - 3} L ${x - 4} ${y + 3} L ${x + 4} ${y - 3} L ${x + 4} ${y + 3} Z`;
    parent.appendChild(svgEl('path', { d, fill: open ? '#16a34a' : '#ffffff', stroke: INK, 'stroke-width': 0.9, 'stroke-linejoin': 'round' }));
    parent.appendChild(svgEl('rect', { x: vertical ? x + 3 : x - 2, y: vertical ? y - 2 : y - 7, width: 4, height: 4, fill: '#e0554a', stroke: INK, 'stroke-width': 0.6 }));
  }

  // Tank ladder rungs + white sight-glass tube, shared by the TK-102/103 silhouettes
  function tankAccessories(parent, rightX, topY, botY, fillTop, fluid) {
    parent.appendChild(svgEl('rect', { x: rightX + 2, y: topY, width: 3.5, height: botY - topY, rx: 1.5, fill: '#ffffff', stroke: INK, 'stroke-width': 1 }));
    parent.appendChild(svgEl('rect', { x: rightX + 2.5, y: fillTop, width: 2.5, height: botY - fillTop, fill: fluid }));
    for (let ry = topY + 2; ry < botY; ry += 5) {
      parent.appendChild(svgEl('line', { x1: -rightX - 6, y1: ry, x2: -rightX - 2, y2: ry, stroke: '#c28a14', 'stroke-width': 1.1 }));
    }
    parent.appendChild(svgEl('line', { x1: -rightX - 6, y1: topY, x2: -rightX - 6, y2: botY, stroke: '#c28a14', 'stroke-width': 1 }));
  }

  class Schematic2D {
    constructor(containerEl, radarCanvasEl, callbacks) {
      this.container = containerEl;
      this.radarCanvas = radarCanvasEl;
      this.radarCtx = radarCanvasEl ? radarCanvasEl.getContext('2d') : null;
      this.cb = callbacks || {};

      this.pipeEls = new Map();
      this.nodeEls = new Map();
      this.sensorValEls = new Map();
      this.nodeMetricEls = new Map();
      this.spinImpellerEls = [];

      // Strict 2D Zoom-In / Zoom-Out & Pan Limits
      this.minZoom = 0.85;
      this.maxZoom = 2.15;
      this.zoom = 1.0;
      this.panX = 0;
      this.panY = 0;
      this.isPanning = false;
      this.panStart = { x: 0, y: 0 };
      this.dashOffset = 0;
      this.spinAngle = 0;

      this.selectedMachineId = null;
      this.hoveredMachineId = null;
      this.hoveredPipeId = null;

      this._abort = new AbortController();
      this._buildPID();
      this._bindPanZoom();
      this._bindRadarClick();
    }

    /**
     * Build authentic custom 2D SVG silhouette shaped specifically after each RO machine
     * in the "Engineering Sheet" ink-on-paper technical illustration palette.
     * ZERO generic rectangular node cards.
     */
    _buildMachineSilhouette(m) {
      const sg = svgEl('g', { class: 'machine-silhouette' });

      switch (m.id) {
        case 'raw-tank': {
          // Plinth + Domed Vertical Equalization Tank + Reinforcing Hoops + Level Sight Tube
          sg.appendChild(svgEl('rect', { x: -26, y: 27, width: 52, height: 5, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('path', {
            d: 'M -23 27 L -23 -18 Q -23 -31 0 -31 Q 23 -31 23 -18 L 23 27 Z',
            fill: '#d9eef2', stroke: INK, 'stroke-width': 1.8
          }));
          // Raw water fill inside
          sg.appendChild(svgEl('path', {
            d: 'M -21 25 L -21 -8 Q -10 -11 0 -8 Q 10 -5 21 -8 L 21 25 Z',
            fill: '#7ec6d1', opacity: '0.72'
          }));
          // Steel hoop bands
          [-12, 1, 14].forEach((hy) => {
            sg.appendChild(svgEl('line', { x1: -23, y1: hy, x2: 23, y2: hy, stroke: INK, 'stroke-width': 1.1, opacity: '0.55' }));
          });
          // Top manway hatch & ultrasonic sensor turret
          sg.appendChild(svgEl('rect', { x: 6, y: -34, width: 10, height: 4, rx: 1, fill: '#aeb6c4', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('rect', { x: -4, y: -36, width: 8, height: 6, rx: 1, fill: '#5cc2d6', stroke: INK, 'stroke-width': 1.1 }));
          // Right sight-glass tube + bottom suction nozzle
          sg.appendChild(svgEl('rect', { x: 25, y: -16, width: 3.5, height: 36, rx: 1.5, fill: '#ffffff', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: 25.5, y: -6, width: 2.5, height: 25, fill: '#2b9eb3' }));
          sg.appendChild(svgEl('rect', { x: 22, y: 15, width: 5, height: 6, fill: '#d5dae4', stroke: INK, 'stroke-width': 1 }));
          return { sg, labelY: 43 };
        }

        case 'feed-pump': {
          // Skid Base + Finned Electric Motor + Coupling + Centrifugal Snail Volute + Top Discharge
          sg.appendChild(svgEl('rect', { x: -30, y: 16, width: 60, height: 4, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          // Finned motor body (left)
          sg.appendChild(svgEl('rect', { x: -27, y: -5, width: 22, height: 18, rx: 3, fill: '#9fc0f0', stroke: INK, 'stroke-width': 1.7 }));
          [-1, 3, 7, 11].forEach((fy) => {
            sg.appendChild(svgEl('line', { x1: -24, y1: fy, x2: -8, y2: fy, stroke: INK, 'stroke-width': 0.9, opacity: '0.45' }));
          });
          // Motor terminal box & yellow fan cowl
          sg.appendChild(svgEl('rect', { x: -20, y: -10, width: 8, height: 5, fill: '#8db3ec', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('path', { d: 'M -27 -4 L -31 -2 L -31 10 L -27 12 Z', fill: '#f2c94c', stroke: INK, 'stroke-width': 1.1 }));
          // Shaft & yellow coupling guard
          sg.appendChild(svgEl('rect', { x: -5, y: 1, width: 8, height: 6, rx: 1, fill: '#f2c94c', stroke: INK, 'stroke-width': 1.1 }));
          // Pump support foot
          sg.appendChild(svgEl('polygon', { points: '6,16 22,16 19,9 9,9', fill: '#9ba4b4', stroke: INK, 'stroke-width': 1 }));
          // Tangential vertical discharge neck & flange
          sg.appendChild(svgEl('rect', { x: 15, y: -18, width: 6, height: 18, fill: '#d5dae4', stroke: INK, 'stroke-width': 1.5 }));
          sg.appendChild(svgEl('rect', { x: 13, y: -20, width: 10, height: 3, rx: 1, fill: '#eef2f7', stroke: INK, 'stroke-width': 1.1 }));
          // Centrifugal Volute Casing + Spinning Impeller
          sg.appendChild(svgEl('circle', { cx: 14, cy: 4, r: 12, fill: '#dce5f2', stroke: INK, 'stroke-width': 1.8 }));
          const imp = svgEl('g', { transform: 'translate(14, 4)' });
          const blades = svgEl('path', { d: 'M -7 0 L 7 0 M 0 -7 L 0 7 M -5 -5 L 5 5 M -5 5 L 5 -5', stroke: '#0369a1', 'stroke-width': 1.6 });
          imp.appendChild(blades);
          imp.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 2.8, fill: '#ffffff', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(imp);
          this.spinImpellerEls.push({ el: blades, cx: 0, cy: 0 });
          return { sg, labelY: 32 };
        }

        case 'pre-dosing':
        case 'ro-dosing': {
          const c1 = m.id === 'pre-dosing' ? '#f2c94c' : '#67d4e4';
          const c2 = m.id === 'pre-dosing' ? '#e89b48' : '#c084fc';
          // Chemical Containment Bund Tray
          sg.appendChild(svgEl('path', { d: 'M -27 13 L -27 19 L 27 19 L 27 13', fill: '#e8e4d8', stroke: INK, 'stroke-width': 1.7 }));
          // Two Translucent Graduated Reagent Drums
          [[-21, c1], [3, c2]].forEach(([dx, liqCol]) => {
            sg.appendChild(svgEl('rect', { x: dx, y: -12, width: 18, height: 28, rx: 3, fill: '#ffffff', stroke: INK, 'stroke-width': 1.5 }));
            sg.appendChild(svgEl('rect', { x: dx + 2, y: -3, width: 14, height: 17, rx: 1.5, fill: liqCol, opacity: '0.82' }));
            sg.appendChild(svgEl('rect', { x: dx + 5, y: -15, width: 8, height: 3, rx: 1, fill: '#9ba4b4', stroke: INK, 'stroke-width': 1 }));
            // Solenoid Metering Pump Head on top
            sg.appendChild(svgEl('circle', { cx: dx + 9, cy: -20, r: 4.2, fill: '#eef2f7', stroke: INK, 'stroke-width': 1.5 }));
            sg.appendChild(svgEl('circle', { cx: dx + 9, cy: -20, r: 1.7, fill: '#e0554a' }));
          });
          // Common downward injection manifold quill
          sg.appendChild(svgEl('path', { d: 'M -12 -16 L -12 22 M 12 -16 L 12 22 M -12 22 L 12 22', stroke: m.color, 'stroke-width': 1.5, fill: 'none' }));
          return { sg, labelY: -30 };
        }

        case 'mmf-vessel': {
          // Tripod Legs + Domed FRP Pressure Vessel + 4 Stratified Filtration Beds + Side Manifold
          sg.appendChild(svgEl('path', { d: 'M -14 21 L -18 33 M 0 25 L 0 33 M 14 21 L 18 33', stroke: INK, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
          sg.appendChild(svgEl('line', { x1: -22, y1: 33, x2: 22, y2: 33, stroke: INK, 'stroke-width': 2.2 }));
          // Domed Vessel Body
          sg.appendChild(svgEl('path', {
            d: 'M -19 -19 A 19 9 0 0 1 19 -19 L 19 18 A 19 8 0 0 1 -19 18 Z',
            fill: '#d6e6f7', stroke: INK, 'stroke-width': 1.8
          }));
          // 4 Stratified Media Beds inside (Anthracite, Sand, Garnet, Gravel)
          sg.appendChild(svgEl('rect', { x: -17, y: -10, width: 34, height: 7, fill: '#4a5568' }));
          sg.appendChild(svgEl('rect', { x: -17, y: -3, width: 34, height: 8, fill: '#e6cc94' }));
          sg.appendChild(svgEl('rect', { x: -17, y: 5, width: 34, height: 6, fill: '#c66b5d' }));
          sg.appendChild(svgEl('rect', { x: -17, y: 11, width: 34, height: 6, fill: '#9ba4b4' }));
          [-10, -3, 5, 11].forEach((ly) => {
            sg.appendChild(svgEl('line', { x1: -17, y1: ly, x2: 17, y2: ly, stroke: INK, 'stroke-width': 0.8, opacity: '0.55' }));
          });
          // Inlet/Outlet Flanges & Mini Multi-port Valve Tree
          sg.appendChild(svgEl('rect', { x: -22, y: -22, width: 4, height: 5, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: 18, y: 13, width: 4, height: 5, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          this._fiveValveManifold(sg);
          return { sg, labelY: 45 };
        }

        case 'acf-vessel': {
          // Tripod Legs + Domed Carbon Pressure Vessel + Porous GAC Carbon Bed
          sg.appendChild(svgEl('path', { d: 'M -14 21 L -18 33 M 0 25 L 0 33 M 14 21 L 18 33', stroke: INK, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
          sg.appendChild(svgEl('line', { x1: -22, y1: 33, x2: 22, y2: 33, stroke: INK, 'stroke-width': 2.2 }));
          sg.appendChild(svgEl('path', {
            d: 'M -19 -19 A 19 9 0 0 1 19 -19 L 19 18 A 19 8 0 0 1 -19 18 Z',
            fill: '#d4ede6', stroke: INK, 'stroke-width': 1.8
          }));
          // GAC Carbon Bed + Gravel Underdrain + Adsorption Micro-Pores
          sg.appendChild(svgEl('rect', { x: -17, y: -10, width: 34, height: 21, fill: '#475569' }));
          sg.appendChild(svgEl('rect', { x: -17, y: 11, width: 34, height: 6, fill: '#9ba4b4' }));
          [[-9, -4], [0, -6], [8, -2], [-6, 4], [5, 5], [-11, 7], [10, 2]].forEach(([cx, cy]) => {
            sg.appendChild(svgEl('circle', { cx, cy, r: 1.4, fill: '#9ef0f7', opacity: '0.88' }));
          });
          sg.appendChild(svgEl('rect', { x: -22, y: -22, width: 4, height: 5, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: 18, y: 13, width: 4, height: 5, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          this._fiveValveManifold(sg);
          return { sg, labelY: 45 };
        }

        case 'cartridge-filter': {
          // Two SS316 housings in series: CF-101 (5 µm) -> CF-102 (1 µm)
          [[-14, '5µm'], [14, '1µm']].forEach(([cx, lbl]) => {
            sg.appendChild(svgEl('path', { d: `M ${cx - 7} 18 L ${cx - 9} 31 M ${cx + 7} 18 L ${cx + 9} 31`, stroke: INK, 'stroke-width': 1.5 }));
            sg.appendChild(svgEl('path', {
              d: `M ${cx - 11} -16 L ${cx + 11} -16 L ${cx + 11} 18 A 11 5 0 0 1 ${cx - 11} 18 Z`,
              fill: '#e6ebf3', stroke: INK, 'stroke-width': 1.6
            }));
            sg.appendChild(svgEl('path', { d: `M ${cx - 11} -16 A 11 7 0 0 1 ${cx + 11} -16 Z`, fill: '#dce3ee', stroke: INK, 'stroke-width': 1.3 }));
            sg.appendChild(svgEl('rect', { x: cx - 13.5, y: -17, width: 27, height: 3.2, rx: 1, fill: '#f2c94c', stroke: INK, 'stroke-width': 1 }));
            [-5, 0, 5].forEach((dx) => {
              sg.appendChild(svgEl('rect', { x: cx + dx - 1.6, y: -10, width: 3.2, height: 22, rx: 1, fill: '#ffffff', stroke: INK, 'stroke-width': 0.8 }));
            });
            sg.appendChild(svgEl('rect', { x: cx - 9, y: 2, width: 18, height: 8, rx: 1.5, fill: '#ffffff', stroke: INK, 'stroke-width': 0.9 }));
            const t = svgEl('text', { x: cx, y: 8.4, 'text-anchor': 'middle', 'font-size': 6, 'font-weight': 700, fill: INK, 'font-family': 'inherit' });
            t.textContent = lbl;
            sg.appendChild(t);
          });
          // Series jumper: CF-101 low outlet -> CF-102 high inlet
          sg.appendChild(svgEl('path', { d: 'M -3 14 L 0 14 L 0 -11 L 3 -11', fill: 'none', stroke: '#3b82f6', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }));
          return { sg, labelY: 43 };
        }

        case 'hp-pump': {
          // Vertical Multistage SS316 Pump: Cast Base + Stacked Impeller Sleeve + Top IE4 Motor
          sg.appendChild(svgEl('rect', { x: -20, y: 20, width: 40, height: 8, rx: 2, fill: '#9ba4b4', stroke: INK, 'stroke-width': 1.6 }));
          sg.appendChild(svgEl('rect', { x: -22, y: 20, width: 4, height: 8, rx: 1, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: 18, y: 20, width: 4, height: 8, rx: 1, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          // Multistage Stacked Stainless Impeller Sleeve
          sg.appendChild(svgEl('rect', { x: -8, y: -4, width: 16, height: 24, fill: '#e6ebf2', stroke: INK, 'stroke-width': 1.6 }));
          [0, 4, 8, 12, 16].forEach((sy) => {
            sg.appendChild(svgEl('line', { x1: -8, y1: sy, x2: 8, y2: sy, stroke: INK, 'stroke-width': 1.0, opacity: '0.55' }));
          });
          // Lantern Bracket + Finned Vertical Blue Motor + Yellow Top Cowl
          sg.appendChild(svgEl('polygon', { points: '-8,-4 8,-4 11,-10 -11,-10', fill: '#aeb6c4', stroke: INK, 'stroke-width': 1.2 }));
          sg.appendChild(svgEl('rect', { x: -12, y: -30, width: 24, height: 20, rx: 3, fill: '#8db3ec', stroke: INK, 'stroke-width': 1.7 }));
          [-7, -2, 3, 8].forEach((fx) => {
            sg.appendChild(svgEl('line', { x1: fx, y1: -27, x2: fx, y2: -12, stroke: INK, 'stroke-width': 0.85, opacity: '0.45' }));
          });
          sg.appendChild(svgEl('path', { d: 'M -10 -30 L -8 -35 L 8 -35 L 10 -30 Z', fill: '#f2c94c', stroke: INK, 'stroke-width': 1.2 }));
          return { sg, labelY: 40 };
        }

        case 'ro-skid': {
          // 2-Stage RO Membrane Skid: Blue Structural Frame + 3 Stacked Horizontal White FRP Vessels + End Manifolds
          sg.appendChild(svgEl('rect', { x: -56, y: 24, width: 112, height: 5, rx: 1.5, fill: '#9dbcf0', stroke: INK, 'stroke-width': 1.4 }));
          [-42, -14, 14, 42].forEach((fx) => {
            sg.appendChild(svgEl('line', { x1: fx, y1: -22, x2: fx, y2: 24, stroke: '#5b82c9', 'stroke-width': 2.5 }));
          });
          // 3 Stacked Horizontal 8" FRP Pressure Vessels (4:2 Stage Array)
          [-20, -5, 10].forEach((vy) => {
            sg.appendChild(svgEl('rect', { x: -50, y: vy, width: 100, height: 10, rx: 4, fill: '#ffffff', stroke: INK, 'stroke-width': 1.5 }));
            sg.appendChild(svgEl('rect', { x: -52, y: vy + 1, width: 4, height: 8, rx: 1, fill: '#4a5568', stroke: INK, 'stroke-width': 0.9 }));
            sg.appendChild(svgEl('rect', { x: 48, y: vy + 1, width: 4, height: 8, rx: 1, fill: '#4a5568', stroke: INK, 'stroke-width': 0.9 }));
            sg.appendChild(svgEl('line', { x1: -45, y1: vy + 5, x2: 45, y2: vy + 5, stroke: '#0284c7', 'stroke-width': 2, 'stroke-dasharray': '6 3' }));
          });
          // Right SS316 HP Feed Manifold + Left Permeate Collector + Bottom Brine Port
          sg.appendChild(svgEl('rect', { x: 53, y: -18, width: 4.5, height: 36, rx: 2, fill: '#dce3ee', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('rect', { x: -57.5, y: -18, width: 4.5, height: 34, rx: 2, fill: '#5cc2d6', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('circle', { cx: -36, cy: 29, r: 3.5, fill: '#ea580c', stroke: INK, 'stroke-width': 1.1 }));
          return { sg, labelY: 41 };
        }

        case 'plc-panel': {
          // Double-Bay Industrial SCADA Cabinet + Lit HMI Touchscreen + E-Stop + Signal Beacon
          sg.appendChild(svgEl('rect', { x: -24, y: 17, width: 48, height: 4, fill: '#9ba4b4', stroke: INK, 'stroke-width': 1.2 }));
          sg.appendChild(svgEl('rect', { x: -22, y: -17, width: 44, height: 34, rx: 2, fill: '#dfe4ed', stroke: INK, 'stroke-width': 1.7 }));
          sg.appendChild(svgEl('line', { x1: 2, y1: -17, x2: 2, y2: 17, stroke: INK, 'stroke-width': 1.1, opacity: '0.6' }));
          // Lit Dark SCADA HMI Screen (preserved dark screen per material library)
          sg.appendChild(svgEl('rect', { x: -18, y: -11, width: 16, height: 11, rx: 1, fill: '#0d1b2e', stroke: INK, 'stroke-width': 1.2 }));
          sg.appendChild(svgEl('line', { x1: -15, y1: -4, x2: -5, y2: -4, stroke: '#5ad1a0', 'stroke-width': 2 }));
          sg.appendChild(svgEl('line', { x1: -15, y1: -8, x2: -8, y2: -8, stroke: '#7de9f5', 'stroke-width': 2 }));
          // Yellow/Red E-Stop Button
          sg.appendChild(svgEl('circle', { cx: 12, cy: -4, r: 3.6, fill: '#f2c94c', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('circle', { cx: 12, cy: -4, r: 1.9, fill: '#e0554a' }));
          // Top Signal Stack Light
          sg.appendChild(svgEl('rect', { x: 11, y: -29, width: 4, height: 12, rx: 1, fill: '#d5dae4', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('circle', { cx: 13, cy: -26, r: 2.3, fill: '#16a34a' }));
          sg.appendChild(svgEl('circle', { cx: 13, cy: -21, r: 2.0, fill: '#d97706', opacity: '0.65' }));
          return { sg, labelY: 32 };
        }

        case 'cip-skid': {
          // Shared Skid + Conical-Bottom CIP Tank + CIP Pump + CIP Cartridge Guard
          sg.appendChild(svgEl('rect', { x: -32, y: 18, width: 64, height: 4, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('path', { d: 'M -25 8 L -25 18 M -5 8 L -5 18', stroke: INK, 'stroke-width': 1.8 }));
          sg.appendChild(svgEl('path', {
            d: 'M -26 -18 L -4 -18 L -4 6 L -15 16 L -26 6 Z',
            fill: '#dcf5e9', stroke: INK, 'stroke-width': 1.7
          }));
          sg.appendChild(svgEl('path', {
            d: 'M -24 -6 L -6 -6 L -6 5 L -15 14 L -24 5 Z',
            fill: '#34d399', opacity: '0.72'
          }));
          sg.appendChild(svgEl('rect', { x: 3, y: -14, width: 8, height: 22, rx: 2, fill: '#e6ebf2', stroke: INK, 'stroke-width': 1.4 }));
          sg.appendChild(svgEl('circle', { cx: 21, cy: 10, r: 7, fill: '#d2efe2', stroke: INK, 'stroke-width': 1.6 }));
          sg.appendChild(svgEl('rect', { x: 26, y: 4, width: 6, height: 4, fill: '#15803d', stroke: INK, 'stroke-width': 1 }));
          return { sg, labelY: 34 };
        }

        case 'post-treatment': {
          // Skid + extended horizontal SS316 UV-C chamber (post-UV tank removed) + small NaOH trim tank
          sg.appendChild(svgEl('rect', { x: -34, y: 16, width: 68, height: 4, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('path', { d: 'M -26 1 L -26 16 M 0 1 L 0 16 M 26 1 L 26 16', stroke: INK, 'stroke-width': 1.8 }));
          sg.appendChild(svgEl('rect', { x: -34, y: -12, width: 68, height: 13, rx: 6, fill: '#e6ebf2', stroke: INK, 'stroke-width': 1.7 }));
          sg.appendChild(svgEl('line', { x1: -30, y1: -5.5, x2: 30, y2: -5.5, stroke: '#0891b2', 'stroke-width': 4.4, 'stroke-linecap': 'round' }));
          sg.appendChild(svgEl('line', { x1: -30, y1: -5.5, x2: 30, y2: -5.5, stroke: '#cffafe', 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
          sg.appendChild(svgEl('rect', { x: 24, y: -18, width: 6, height: 6, fill: '#eef2f7', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: -14, y: -24, width: 14, height: 10, rx: 1.5, fill: '#d5dae4', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('rect', { x: 8, y: 4, width: 9, height: 11, rx: 2, fill: '#ffffff', stroke: INK, 'stroke-width': 1, opacity: '0.9' }));
          return { sg, labelY: 32 };
        }

        case 'ozone-skid': {
          // Recirculation pump (left) + venturi on the riser + ozonator + oxygen concentrator cabinets
          sg.appendChild(svgEl('rect', { x: -32, y: 16, width: 64, height: 4, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('circle', { cx: -22, cy: 8, r: 6, fill: '#dce5f2', stroke: INK, 'stroke-width': 1.5 }));
          sg.appendChild(svgEl('rect', { x: -16, y: 5, width: 9, height: 6, rx: 1.5, fill: '#8db3ec', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('path', { d: 'M -25 -18 L -19 -18 L -21 -14 L -19 -10 L -25 -10 L -23 -14 Z', fill: '#f1efe8', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: -8, y: -22, width: 18, height: 37, rx: 2, fill: '#dfe7f5', stroke: INK, 'stroke-width': 1.5 }));
          sg.appendChild(svgEl('rect', { x: -8, y: -22, width: 18, height: 5, fill: '#4338ca', stroke: INK, 'stroke-width': 1 }));
          sg.appendChild(svgEl('rect', { x: -5, y: -13, width: 12, height: 6, rx: 1, fill: '#0d1b2e' }));
          const o3 = svgEl('text', { x: 1, y: 6, 'text-anchor': 'middle', 'font-size': 6.5, 'font-weight': 700, fill: '#4338ca', 'font-family': 'inherit' });
          o3.textContent = 'O₃';
          sg.appendChild(o3);
          sg.appendChild(svgEl('rect', { x: 13, y: -16, width: 16, height: 31, rx: 2, fill: '#e9e4d6', stroke: INK, 'stroke-width': 1.5 }));
          [-8, -4, 0].forEach((ly) => sg.appendChild(svgEl('line', { x1: 16, y1: ly, x2: 26, y2: ly, stroke: INK, 'stroke-width': 0.8, opacity: '0.5' })));
          const o2 = svgEl('text', { x: 21, y: 9, 'text-anchor': 'middle', 'font-size': 6.5, 'font-weight': 700, fill: INK, 'font-family': 'inherit' });
          o2.textContent = 'O₂';
          sg.appendChild(o2);
          sg.appendChild(svgEl('line', { x1: 10, y1: -4, x2: 13, y2: -4, stroke: INK, 'stroke-width': 1.4 }));
          return { sg, labelY: 32 };
        }

        case 'permeate-tank': {
          // Sanitary SS304 Domed Tank + 0.2um Top Vent Filter + Crystal Aqua Fill + Side Booster Pump
          sg.appendChild(svgEl('rect', { x: -28, y: 27, width: 54, height: 5, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('path', {
            d: 'M -22 27 L -22 -18 Q -22 -30 0 -30 Q 22 -30 22 -18 L 22 27 Z',
            fill: '#e4f4f8', stroke: INK, 'stroke-width': 1.8
          }));
          sg.appendChild(svgEl('path', {
            d: 'M -20 25 L -20 -10 Q -10 -12 0 -10 Q 10 -8 20 -10 L 20 25 Z',
            fill: '#7dd3fc', opacity: '0.72'
          }));
          sg.appendChild(svgEl('rect', { x: -22, y: -17, width: 44, height: 4, fill: '#5cc2d6', stroke: INK, 'stroke-width': 0.9 }));
          sg.appendChild(svgEl('rect', { x: -3, y: -38, width: 6, height: 8, rx: 2, fill: '#ffffff', stroke: INK, 'stroke-width': 1.2 }));
          sg.appendChild(svgEl('circle', { cx: -27, cy: 21, r: 5.5, fill: '#8db3ec', stroke: INK, 'stroke-width': 1.4 }));
          tankAccessories(sg, 22, -16, 22, -9, '#38bdf8');
          return { sg, labelY: 43 };
        }

        case 'brine-tank':
        default: {
          // Reject tank - same size as TK-102 - HDPE shell, amber band, brine fill, ladder + sight tube
          sg.appendChild(svgEl('rect', { x: -28, y: 27, width: 54, height: 5, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.3 }));
          sg.appendChild(svgEl('path', { d: 'M -22 27 L -22 -22 L 22 -22 L 22 27 Z', fill: '#f5dfd0', stroke: INK, 'stroke-width': 1.8 }));
          sg.appendChild(svgEl('rect', { x: -24, y: -25, width: 48, height: 4, rx: 1, fill: '#c9ced9', stroke: INK, 'stroke-width': 1.1 }));
          sg.appendChild(svgEl('rect', { x: -20, y: 2, width: 40, height: 23, fill: '#eb984e', opacity: '0.78' }));
          sg.appendChild(svgEl('rect', { x: -22, y: -14, width: 44, height: 4, fill: '#f2c94c', stroke: INK, 'stroke-width': 0.9 }));
          tankAccessories(sg, 22, -16, 22, 2, '#eb984e');
          return { sg, labelY: 40 };
        }
      }
    }

    // 5 automatic valves on the vessel front: V1/V3 on the feed column, V4/V5 to drain, V2 outlet
    _fiveValveManifold(sg) {
      sg.appendChild(svgEl('path', { d: 'M -27 -14 L -27 12 M -27 -14 L -20 -14 M -27 12 L -20 12', fill: 'none', stroke: INK, 'stroke-width': 1.1 }));
      bowtie(sg, -27, -7, true, true);
      bowtie(sg, -27, 7, true, false);
      sg.appendChild(svgEl('path', { d: 'M 21 -14 L 27 -14 M 21 12 L 27 12 M 27 -14 L 27 24', fill: 'none', stroke: INK, 'stroke-width': 1.1 }));
      bowtie(sg, 24, -14, false, false);
      bowtie(sg, 24, 12, false, false);
      bowtie(sg, 12, 22, true, true);
    }

    _buildPID() {
      this.container.innerHTML = '';
      this.spinImpellerEls = [];

      const svg = svgEl('svg', {
        viewBox: '0 0 980 465',
        class: 'pid-svg',
        preserveAspectRatio: 'xMidYMid meet'
      });
      this.svg = svg;

      // Defs: subtle drafting-sheet grid + ink/cobalt contour filters
      const defs = svgEl('defs');
      const pat = svgEl('pattern', { id: 'pidGrid', width: 28, height: 28, patternUnits: 'userSpaceOnUse' });
      pat.appendChild(svgEl('path', {
        d: 'M 28 0 L 0 0 0 28',
        fill: 'none',
        stroke: 'rgba(20, 33, 61, 0.065)',
        'stroke-width': '1'
      }));
      defs.appendChild(pat);

      const mkGlowFilter = (id, color, stdDev, opacity) => {
        const f = svgEl('filter', { id, x: '-35%', y: '-35%', width: '170%', height: '170%' });
        f.appendChild(svgEl('feDropShadow', {
          dx: '0', dy: '0', stdDeviation: String(stdDev),
          'flood-color': color, 'flood-opacity': String(opacity)
        }));
        return f;
      };
      defs.appendChild(mkGlowFilter('glowSelected', '#1f4fd8', 4.2, 0.85));
      defs.appendChild(mkGlowFilter('glowHover', '#14213d', 3.0, 0.55));
      svg.appendChild(defs);

      const viewport = svgEl('g', { id: 'pidViewport' });
      this.viewport = viewport;
      svg.appendChild(viewport);

      // Subtle engineering sheet grid backdrop (no rectangular zone frames!)
      viewport.appendChild(svgEl('rect', {
        x: -300, y: -300, width: 1600, height: 1100,
        fill: 'url(#pidGrid)'
      }));

      // 1. Render All Process Pipes
      const pipesLayer = svgEl('g', { class: 'pid-pipes-layer' });
      viewport.appendChild(pipesLayer);

      RO.PIPES.forEach((p) => {
        const g = svgEl('g', { class: 'pid-pipe-group', 'data-pipe': p.id });

        const hit = svgEl('path', {
          d: p.schemPath,
          fill: 'none',
          stroke: 'transparent',
          'stroke-width': '15',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          style: 'cursor: pointer;'
        });

        const base = svgEl('path', {
          d: p.schemPath,
          fill: 'none',
          stroke: p.hex,
          'stroke-width': p.radius < 0.05 ? '3.4' : '6.0',
          'stroke-opacity': '0.26',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        });

        const flow = svgEl('path', {
          d: p.schemPath,
          fill: 'none',
          stroke: p.hex,
          'stroke-width': p.radius < 0.05 ? '2.0' : '2.8',
          'stroke-dasharray': p.radius < 0.05 ? '5 8' : '8 11',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          style: 'pointer-events: none;'
        });

        g.addEventListener('mouseenter', (ev) => {
          if (this.cb.onHoverPipe) this.cb.onHoverPipe(p.id, ev);
        });
        g.addEventListener('mousemove', (ev) => {
          if (this.cb.onMoveTooltip) this.cb.onMoveTooltip(ev);
        });
        g.addEventListener('mouseleave', () => {
          if (this.cb.onHoverPipe) this.cb.onHoverPipe(null, null);
        });
        g.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (this.cb.onSelectPipe) this.cb.onSelectPipe(p.id);
        });

        g.appendChild(base);
        g.appendChild(flow);
        g.appendChild(hit);
        if (p.drain) {
          const m = p.schemPath.match(/(-?[\d.]+) (-?[\d.]+)\s*$/);
          if (m) {
            const ex = parseFloat(m[1]);
            const ey = parseFloat(m[2]);
            g.appendChild(svgEl('path', { d: `M ${ex - 6} ${ey} L ${ex + 6} ${ey} L ${ex} ${ey + 7} Z`, fill: '#ffffff', stroke: INK, 'stroke-width': 1.1 }));
            const dt = svgEl('text', { x: ex + 9, y: ey + 6, 'font-size': 6.5, 'font-weight': 700, fill: '#8a6a3c', 'font-family': 'inherit', class: 'pid-halo' });
            dt.textContent = 'DRAIN';
            g.appendChild(dt);
          }
        }
        pipesLayer.appendChild(g);
        this.pipeEls.set(p.id, { group: g, base, flow, def: p });
      });

      // Dashed PLC signal lines from PLC-101 to HPP-101 & RO-101
      ['M 697 195 L 843 185', 'M 675 215 L 675 271'].forEach((d) => {
        viewport.appendChild(svgEl('path', {
          d,
          fill: 'none',
          stroke: '#0f766e',
          'stroke-width': '1.2',
          'stroke-dasharray': '3 3',
          opacity: '0.65'
        }));
      });

      // 2. Render All 14 Machine-Shaped Silhouettes
      const nodesLayer = svgEl('g', { class: 'pid-nodes-layer' });
      viewport.appendChild(nodesLayer);

      RO.MACHINES.forEach((m) => {
        const { x, y } = m.schemPos;
        const g = svgEl('g', {
          class: 'pid-node',
          transform: `translate(${x}, ${y})`,
          style: 'cursor: pointer;'
        });

        const { sg, labelY } = this._buildMachineSilhouette(m);
        g.appendChild(sg);

        // Clean borderless caption text outside the machine silhouette (dark ink tag + live metric)
        const tagTxt = svgEl('text', {
          x: 0,
          y: labelY,
          'text-anchor': 'middle',
          fill: INK,
          'font-size': '9.2',
          'font-weight': '700',
          'font-family': 'inherit',
          class: 'pid-halo'
        });
        tagTxt.textContent = m.tag;
        g.appendChild(tagTxt);

        // Stacked caption (tag / name / live value) keeps neighbouring units from colliding
        const nameTxt = svgEl('text', {
          x: 0,
          y: labelY + 9.5,
          'text-anchor': 'middle',
          fill: '#3d4a63',
          'font-size': '7.6',
          'font-weight': '500',
          'font-family': 'inherit',
          class: 'pid-halo'
        });
        nameTxt.textContent = m.shortName;
        g.appendChild(nameTxt);

        const metricTxt = svgEl('text', {
          x: 0,
          y: labelY + 20,
          'text-anchor': 'middle',
          fill: m.color,
          'font-size': '8.8',
          'font-weight': '700',
          'font-family': 'inherit',
          class: 'pid-halo'
        });
        metricTxt.textContent = '--';
        g.appendChild(metricTxt);
        this.nodeMetricEls.set(m.id, metricTxt);

        g.addEventListener('mouseenter', (ev) => {
          if (this.cb.onHoverMachine) this.cb.onHoverMachine(m.id, ev);
        });
        g.addEventListener('mousemove', (ev) => {
          if (this.cb.onMoveTooltip) this.cb.onMoveTooltip(ev);
        });
        g.addEventListener('mouseleave', () => {
          if (this.cb.onHoverMachine) this.cb.onHoverMachine(null, null);
        });
        g.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (this.cb.onSelectMachine) this.cb.onSelectMachine(m.id, true);
        });

        nodesLayer.appendChild(g);
        this.nodeEls.set(m.id, { group: g, shape: sg, def: m });
      });

      // 3. Render Round ISA Gauge Dials with Instrument Stems (White paper bubbles + Ink rules)
      const sensorsLayer = svgEl('g', { class: 'pid-sensors-layer' });
      viewport.appendChild(sensorsLayer);

      RO.SENSORS.forEach((s) => {
        if (s.stemTo) {
          sensorsLayer.appendChild(svgEl('line', {
            x1: s.x, y1: s.y,
            x2: s.stemTo[0], y2: s.stemTo[1],
            stroke: INK,
            'stroke-width': '1',
            'stroke-dasharray': '2.5 2.5',
            opacity: '0.45'
          }));
        }

        const g = svgEl('g', {
          transform: `translate(${s.x}, ${s.y})`,
          style: 'cursor: help;'
        });

        const dial = svgEl('circle', {
          cx: 0, cy: 0, r: 14.5,
          fill: '#ffffff',
          stroke: INK,
          'stroke-width': '1.35'
        });
        const divider = svgEl('line', {
          x1: -12.5, y1: 0, x2: 12.5, y2: 0,
          stroke: 'rgba(20, 33, 61, 0.28)',
          'stroke-width': '0.9'
        });
        const idTxt = svgEl('text', {
          x: 0, y: -3.2,
          'text-anchor': 'middle',
          fill: '#526079',
          'font-size': '6.4',
          'font-weight': '700',
          'font-family': 'inherit'
        });
        idTxt.textContent = s.id.replace('-', '');

        const valTxt = svgEl('text', {
          x: 0, y: 7.6,
          'text-anchor': 'middle',
          fill: '#1f4fd8',
          'font-size': '6.9',
          'font-weight': '700',
          'font-family': 'inherit'
        });
        valTxt.textContent = '--';

        g.appendChild(dial);
        g.appendChild(divider);
        g.appendChild(idTxt);
        g.appendChild(valTxt);

        g.addEventListener('mouseenter', (ev) => {
          if (this.cb.onHoverSensor) this.cb.onHoverSensor(s, ev);
        });
        g.addEventListener('mousemove', (ev) => {
          if (this.cb.onMoveTooltip) this.cb.onMoveTooltip(ev);
        });
        g.addEventListener('mouseleave', () => {
          if (this.cb.onHoverSensor) this.cb.onHoverSensor(null, null);
        });
        g.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (this.cb.onSelectMachine && s.machineId) this.cb.onSelectMachine(s.machineId, true);
        });

        sensorsLayer.appendChild(g);
        this.sensorValEls.set(s.id, { valTxt, def: s });
      });

      this.container.appendChild(svg);
    }

    _clampPan() {
      const rect = this.container.getBoundingClientRect();
      const maxPanX = Math.max(80, rect.width * (this.zoom - 0.55) * 0.55);
      const maxPanY = Math.max(60, rect.height * (this.zoom - 0.55) * 0.55);
      const minPanX = -Math.max(80, rect.width * (this.zoom - 0.45));
      const minPanY = -Math.max(60, rect.height * (this.zoom - 0.45));
      this.panX = Math.max(minPanX, Math.min(maxPanX, this.panX));
      this.panY = Math.max(minPanY, Math.min(maxPanY, this.panY));
    }

    _bindPanZoom() {
      this.container.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.10 : 0.91;
        const newZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
        if (Math.abs(newZoom - this.zoom) < 1e-4) return;

        const rect = this.container.getBoundingClientRect();
        const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 980;
        const my = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 465;
        this.panX = mx - ((mx - this.panX) * newZoom) / this.zoom;
        this.panY = my - ((my - this.panY) * newZoom) / this.zoom;
        this.zoom = newZoom;
        this._clampPan();
        this._applyTransform();
      }, { passive: false });

      this.container.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        this.isPanning = true;
        this.panStart.x = e.clientX - this.panX;
        this.panStart.y = e.clientY - this.panY;
      });

      window.addEventListener('mousemove', (e) => {
        if (!this.isPanning) return;
        this.panX = e.clientX - this.panStart.x;
        this.panY = e.clientY - this.panStart.y;
        this._clampPan();
        this._applyTransform();
      }, { signal: this._abort.signal });

      window.addEventListener('mouseup', () => {
        this.isPanning = false;
      }, { signal: this._abort.signal });
    }

    dispose() {
      this._abort.abort();
      this.container.replaceChildren();
    }

    resetView() {
      this.zoom = 1.0;
      this.panX = 0;
      this.panY = 0;
      this._applyTransform();
    }

    zoomBy(factor) {
      const newZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
      const cx = 490;
      const cy = 232;
      this.panX = cx - ((cx - this.panX) * newZoom) / this.zoom;
      this.panY = cy - ((cy - this.panY) * newZoom) / this.zoom;
      this.zoom = newZoom;
      this._clampPan();
      this._applyTransform();
    }

    _applyTransform() {
      if (!this.viewport) return;
      this.viewport.setAttribute(
        'transform',
        `translate(${this.panX.toFixed(1)}, ${this.panY.toFixed(1)}) scale(${this.zoom.toFixed(3)})`
      );
    }

    _bindRadarClick() {
      if (!this.radarCanvas) return;
      this.radarCanvas.addEventListener('click', (e) => {
        const rect = this.radarCanvas.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width;
        const nz = (e.clientY - rect.top) / rect.height;
        const worldX = -22 + nx * 44;
        const worldZ = -14 + nz * 28;
        if (this.cb.onRadarTeleport) {
          this.cb.onRadarTeleport(worldX, worldZ);
        }
      });
    }

    setHighlights(selectedMachineId, hoveredMachineId, hoveredPipeId) {
      this.selectedMachineId = selectedMachineId;
      this.hoveredMachineId = hoveredMachineId;
      this.hoveredPipeId = hoveredPipeId;

      this.nodeEls.forEach((entry, id) => {
        const isSel = id === selectedMachineId;
        const isHov = id === hoveredMachineId;
        if (isSel) {
          entry.shape.setAttribute('filter', 'url(#glowSelected)');
        } else if (isHov) {
          entry.shape.setAttribute('filter', 'url(#glowHover)');
        } else {
          entry.shape.removeAttribute('filter');
        }
      });

      this.pipeEls.forEach((entry, id) => {
        const isHov = id === hoveredPipeId;
        entry.base.setAttribute('stroke-opacity', isHov ? '0.68' : '0.26');
        entry.flow.setAttribute('stroke-width', isHov ? '4.2' : (entry.def.radius < 0.05 ? '2.0' : '2.8'));
      });
    }

    /**
     * Update 2D SVG flow animation, spinning pump impellers, live sensor gauges, and Radar
     */
    update(dt, simParams, telemetry, playerState, collisionWorld) {
      if (simParams.playing) {
        this.dashOffset = (this.dashOffset - dt * 36 * simParams.simSpeed) % 400;
        this.spinAngle = (this.spinAngle + dt * 220 * simParams.simSpeed) % 360;
        this.spinImpellerEls.forEach((item) => {
          item.el.setAttribute('transform', `rotate(${this.spinAngle.toFixed(1)})`);
        });
      }

      const mode = simParams.plantMode;
      const prog = simParams.flowProgress;

      this.pipeEls.forEach((entry) => {
        const p = entry.def;
        const activeInMode = p.modes.includes(mode);
        let stageReady = true;
        if (mode === 'guided') {
          stageReady = prog >= p.stageWindow[0];
        }
        const active = activeInMode && stageReady;
        entry.flow.style.display = active ? 'block' : 'none';
        if (active) {
          entry.flow.setAttribute('stroke-dashoffset', this.dashOffset.toFixed(1));
        }
      });

      RO.MACHINES.forEach((m) => {
        const txt = this.nodeMetricEls.get(m.id);
        if (!txt) return;
        const metrics = m.getMetrics(telemetry);
        if (metrics && metrics.length > 0 && txt.textContent !== metrics[0].value) {
          txt.textContent = metrics[0].value;
        }
      });

      this.sensorValEls.forEach((sEntry) => {
        const v = String(sEntry.def.getVal(telemetry));
        if (sEntry.valTxt.textContent !== v) sEntry.valTxt.textContent = v;
      });

      this._renderRadar(playerState, collisionWorld);
    }

    _renderRadar(playerState, collisionWorld) {
      const ctx = this.radarCtx;
      if (!ctx || !this.radarCanvas) return;
      // Drawn in a 248 x 158 logical space, scaled to the (2x) backing store for crisp lines
      const W = 248;
      const H = 158;
      ctx.setTransform(this.radarCanvas.width / W, 0, 0, this.radarCanvas.height / H, 0, 0);

      // Warm drafting-paper floor plan
      ctx.fillStyle = '#f6f3ea';
      ctx.fillRect(0, 0, W, H);

      const toX = (wx) => ((wx + 22) / 44) * W;
      const toY = (wz) => ((wz + 14) / 28) * H;

      // Pale teal pedestrian central walkway
      ctx.fillStyle = '#dcebe4';
      ctx.fillRect(toX(-20), toY(-2.0), toX(18) - toX(-20), toY(2.0) - toY(-2.0));

      // Catwalk footprint
      ctx.fillStyle = 'rgba(242, 201, 76, 0.35)';
      ctx.fillRect(toX(-8.9), toY(-10.4), toX(6.2) - toX(-8.9), toY(-8.8) - toY(-10.4));

      // Subtle 4m architectural grid lines
      ctx.strokeStyle = 'rgba(20, 33, 61, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = -18; gx <= 18; gx += 6) {
        ctx.beginPath(); ctx.moveTo(toX(gx), 0); ctx.lineTo(toX(gx), H); ctx.stroke();
      }

      // Platform perimeter rule
      ctx.strokeStyle = 'rgba(194, 138, 20, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(1, 1, W - 2, H - 2);

      // Equipment Bounding Boxes
      if (collisionWorld) {
        for (const col of collisionWorld.colliders) {
          if (col.category === 'pipe') continue;
          const b = col.box;
          const x1 = toX(b.min.x);
          const y1 = toY(b.min.z);
          const bw = Math.max(2, toX(b.max.x) - x1);
          const bh = Math.max(2, toY(b.max.z) - y1);
          ctx.fillStyle = col.walkableTop ? 'rgba(21, 128, 61, 0.20)' : 'rgba(31, 79, 216, 0.16)';
          ctx.strokeStyle = col.walkableTop ? '#15803d' : '#1f4fd8';
          ctx.lineWidth = 1;
          ctx.fillRect(x1, y1, bw, bh);
          ctx.strokeRect(x1, y1, bw, bh);
        }
      }

      // Selected machine target ring
      if (this.selectedMachineId) {
        const selM = RO.MACHINES.find((m) => m.id === this.selectedMachineId);
        if (selM) {
          ctx.strokeStyle = '#b4281f';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(toX(selM.pos[0]), toY(selM.pos[2]), 7.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Live Player / Camera Position & Viewing Frustum Cone
      if (playerState) {
        const px = toX(playerState.x);
        const py = toY(playerState.z);
        const yaw = playerState.yaw;
        const dirAngle = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));

        ctx.save();
        ctx.fillStyle = playerState.isFP ? 'rgba(183, 121, 31, 0.28)' : 'rgba(31, 79, 216, 0.20)';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.arc(px, py, 24, dirAngle - 0.45, dirAngle + 0.45);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = playerState.isFP ? '#b7791f' : '#1f4fd8';
        ctx.beginPath();
        ctx.arc(px, py, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  export { Schematic2D };

