// @ts-nocheck
import { RO } from '../data/plant';
/**
 * machines.js
 * Procedural 3D Industrial Facility, Elevated Catwalk & Stairs, and all RO Plant Machines.
 * Styled in the "Engineering Sheet" Teardown language: flat matte tinted part fills, crisp dark ink
 * contour edges, real-time 3D Assembled <-> Exploded teardown offsets with dashed axis lines,
 * and explicit world Box3 colliders for First-Person traversal.
 *
 * Detailing follows the anatomy-skill rule "build it the way the real object is built": pumps get
 * pedestals, couplings, bearing brackets and flanged nozzles; housings get swing bolts, vents and
 * drains; manifolds get wafer valves with box actuators and position indicators.
 */
export function buildMachines(THREE, scene, matLib, collisionWorld) {
    const mats = matLib.mats;
    const machineGroups = new Map();
    const animatedParts = [];
    const explodableParts = [];
    const explosionLines = [];
    const highlightMeshesByMachine = new Map();
    const liveDisplays = [];
    const valveIndicators = [];
    const mediaStacks = [];
    let bedExpansion = 0;
    let bedExpansionTarget = 0;

    // Stack media layers bottom-up; expanding layers thicken by `e` (backwash fluidisation)
    function layoutMediaStack(stack, e) {
      let y = stack.y0;
      stack.beds.forEach((b) => {
        const hh = b.expands ? b.h * (1 + e) : b.h;
        b.mesh.scale.y = hh / b.h;
        b.mesh.position.y = y + hh / 2;
        y += hh;
      });
    }

    const explodeAxisMat = new THREE.LineDashedMaterial({
      color: 0x0b6e84, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0.7
    });

    // Local part materials (flat tints, same family as the material library)
    const fill = (hex) => matLib.paint(hex);
    const meterBodyMat = fill(0x2a5f9e);
    const pvdfMat = fill(0xf1efe8);
    const o2CabinetMat = fill(0xe9e4d6);
    const ozonatorMat = fill(0xdfe7f5);
    const ozonatorBandMat = fill(0x3a3f8f);
    const panelMat = fill(0xd9dcda);
    const blackMat = matLib.mats.eldmRubber;
    const valveOpenHex = 0x16a34a;
    const valveClosedHex = 0x94a3b8;


    // Helper: create mesh, compute geometry boundingBox, cast/receive shadows, attach crisp ink edges
    function mkMesh(geo, mat, castShadow = true, receiveShadow = true, inkThreshold = 26) {
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;

      return m;
    }

    // Helper: register a mesh or sub-group for live 3D Assembled <-> Exploded teardown transition
    function markExplode(obj3D, dx, dy, dz, withAxisLine = false) {
      const restPos = obj3D.position.clone();
      const offset = new THREE.Vector3(dx, dy, dz);
      let line = null;

      if (withAxisLine && obj3D.parent) {
        const pts = [restPos.clone(), restPos.clone().add(offset)];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        line = new THREE.Line(lineGeo, explodeAxisMat);
        line.computeLineDistances();
        line.visible = false;
        line.userData.noCollide = true;
        line.raycast = () => {};
        obj3D.parent.add(line);
        explosionLines.push({ line, restPos, offset });
      }

      explodableParts.push({ obj: obj3D, restPos, offset, line });
    }

    function setExplodeAmount(amount, xrayActive) {
      const k = Math.max(0, Math.min(1.5, amount || 0));
      for (let i = 0; i < explodableParts.length; i++) {
        const item = explodableParts[i];
        item.obj.position.set(
          item.restPos.x + item.offset.x * k,
          item.restPos.y + item.offset.y * k,
          item.restPos.z + item.offset.z * k
        );
      }
      const showLines = k > 0.02;
      for (let i = 0; i < explosionLines.length; i++) {
        const el = explosionLines[i];
        el.line.visible = showLines;
        if (showLines) {
          const posAttr = el.line.geometry.attributes.position;
          posAttr.setXYZ(1, el.restPos.x + el.offset.x * k, el.restPos.y + el.offset.y * k, el.restPos.z + el.offset.z * k);
          posAttr.needsUpdate = true;
          el.line.computeLineDistances();
        }
      }
    }

    // =========================================================================
    // GEOMETRY HELPERS
    // =========================================================================
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    const UP = V3(0, 1, 0);
    const AXIS = { x: V3(1, 0, 0), y: V3(0, 1, 0), z: V3(0, 0, 1) };

    // Straight pipe between two local points
    function pipeBetween(parent, a, b, r, mat = mats.ss316Polished, ink = 30) {
      const pa = Array.isArray(a) ? V3(a[0], a[1], a[2]) : a;
      const pb = Array.isArray(b) ? V3(b[0], b[1], b[2]) : b;
      const dir = new THREE.Vector3().subVectors(pb, pa);
      const len = dir.length();
      if (len < 0.005) return null;
      const m = mkMesh(new THREE.CylinderGeometry(r, r, len, 14), mat, true, true, ink);
      m.position.copy(pa).add(pb).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(UP, dir.normalize());
      m.userData.spool = { a: pa.clone(), b: pb.clone(), r }; // checked by tools/pipe-audit.js
      parent.add(m);
      return m;
    }

    /**
     * Long-radius 90° elbow at corner V between travel directions d1 → d2 (bend radius R).
     * A torus arc in its local XY plane is mapped so local +X = −d2 and local +Y = d1, which puts
     * the arc start at V − d1·R (tangent d1) and its end at V + d2·R (tangent d2).
     */
    function bend(parent, V, d1, d2, R, r, mat) {
      const X = d2.clone().negate();
      const Y = d1.clone();
      const Zb = new THREE.Vector3().crossVectors(X, Y);
      const m = mkMesh(new THREE.TorusGeometry(R, r, 10, 12, Math.PI / 2), mat, false, false, 40);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Zb));
      m.position.copy(V).addScaledVector(d1, -R).addScaledVector(d2, R);
      m.userData.fittingPart = true;
      parent.add(m);
      return m;
    }

    // Polyline of pipe: straights trimmed to meet long-radius elbows (R = 1.5 × OD) at each corner
    function pipeRun(parent, pts, r, mat = mats.ss316Polished) {
      const P = pts.map((p) => (Array.isArray(p) ? V3(p[0], p[1], p[2]) : p.clone()));
      const n = P.length;
      const dirs = [];
      const lens = [];
      for (let i = 0; i < n - 1; i++) {
        const d = new THREE.Vector3().subVectors(P[i + 1], P[i]);
        lens.push(d.length());
        dirs.push(d.lengthSq() > 0 ? d.normalize() : d);
      }
      const rb = new Array(n).fill(0);
      for (let i = 1; i < n - 1; i++) {
        if (lens[i - 1] < 1e-4 || lens[i] < 1e-4) continue;
        if (Math.abs(dirs[i - 1].dot(dirs[i])) > 0.999) continue;
        rb[i] = Math.min(3 * r, 0.45 * lens[i - 1], 0.45 * lens[i]);
      }
      for (let i = 0; i < n - 1; i++) {
        if (lens[i] < 1e-4) continue;
        const a = P[i].clone().addScaledVector(dirs[i], rb[i]);
        const b = P[i + 1].clone().addScaledVector(dirs[i], -rb[i + 1]);
        pipeBetween(parent, a, b, r, mat);
      }
      for (let i = 1; i < n - 1; i++) {
        if (rb[i] > 0) bend(parent, P[i], dirs[i - 1], dirs[i], rb[i], r, mat);
      }
    }

    // Tee / elbow fitting body (slightly oversized sphere reads as a cast fitting)
    function fitting(parent, p, r, mat = mats.ss316Polished) {
      const m = mkMesh(new THREE.SphereGeometry(r * 1.32, 14, 10), mat, false, false, false);
      m.position.set(p[0], p[1], p[2]);
      m.userData.fittingPart = true;
      parent.add(m);
      return m;
    }

    // Disc oriented along an axis (flanges, end plates)
    function disc(parent, p, axis, r, t, mat = mats.ss316Polished, ink = 30) {
      const m = mkMesh(new THREE.CylinderGeometry(r, r, t, 18), mat, false, false, ink);
      m.position.set(p[0], p[1], p[2]);
      m.quaternion.setFromUnitVectors(UP, AXIS[axis]);
      m.userData.fittingPart = true;
      parent.add(m);
      if (r >= 0.085) {
        const n = r > 0.2 ? 12 : 8;
        for (let b = 0; b < n; b++) {
          const a = ((b + 0.5) / n) * Math.PI * 2;
          const bolt = mkMesh(new THREE.CylinderGeometry(0.0085, 0.0085, t + 0.026, 6), mats.ss316Polished);
          bolt.position.set(p[0], p[1], p[2]).add(V3(Math.cos(a) * r * 0.84, 0, Math.sin(a) * r * 0.84).applyQuaternion(m.quaternion));
          bolt.quaternion.copy(m.quaternion);
          bolt.userData.noCollide = true;
          bolt.userData.shown = true;
          parent.add(bolt);
        }
      }
      return m;
    }

    // Interior part: hidden by its shell until X-ray, never collides, no ink edges (keeps X-ray calm)
    function inner(geo, mat, ink = false) {
      const m = mkMesh(geo, mat, false, false, ink);
      m.userData.noCollide = true;
      m.userData.interior = true;
      return m;
    }

    // Electric motor internals along local X: laminated stator, copper end-windings, rotor, shaft
    function motorInternals(parent, x0, x1, cy, rStator) {
      const len = x1 - x0;
      const g = new THREE.Group();
      const stator = inner(new THREE.CylinderGeometry(rStator, rStator, len * 0.62, 24, 1, true), mats.lamination);
      stator.rotation.z = Math.PI / 2;
      stator.position.set((x0 + x1) / 2, cy, 0);
      const rotor = inner(new THREE.CylinderGeometry(rStator * 0.48, rStator * 0.48, len * 0.6, 18), mats.lamination);
      rotor.rotation.z = Math.PI / 2;
      rotor.position.copy(stator.position);
      [-1, 1].forEach((sgn) => {
        const w = inner(new THREE.TorusGeometry(rStator * 0.72, rStator * 0.2, 8, 20), mats.copperWinding);
        w.rotation.y = Math.PI / 2;
        w.position.set((x0 + x1) / 2 + sgn * len * 0.34, cy, 0);
        g.add(w);
      });
      const shaft = inner(new THREE.CylinderGeometry(rStator * 0.12, rStator * 0.12, len * 1.05, 10), mats.ss316Polished);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.copy(stator.position);
      g.add(stator, rotor, shaft);
      parent.add(g);
      return g;
    }

    // Valves, meters and similar inline bodies are allowed to sit on a spool's centre line
    function markInline(group) {
      group.traverse((o) => { if (o.isMesh) o.userData.fittingPart = true; });
      return group;
    }

    // Canvas-texture nameplates and live displays
    function makeCanvas(w, h) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return { canvas, ctx, tex };
    }

    function addPlate(parent, text, o) {
      const pxPerM = 900;
      const cw = Math.max(64, Math.round(o.w * pxPerM));
      const ch = Math.max(32, Math.round(o.h * pxPerM));
      const { ctx, tex } = makeCanvas(cw, ch);
      ctx.fillStyle = o.bg || '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = o.border || '#14213d';
      ctx.lineWidth = Math.max(2, ch * 0.06);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, cw - ctx.lineWidth, ch - ctx.lineWidth);
      ctx.fillStyle = o.fg || '#14213d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let size = Math.round(ch * (o.fontScale || 0.58));
      const family = 'Arial, sans-serif';
      ctx.font = `700 ${size}px ${family}`;
      while (ctx.measureText(text).width > cw * 0.88 && size > 8) {
        size -= 1;
        ctx.font = `700 ${size}px ${family}`;
      }
      ctx.fillText(text, cw / 2, ch / 2 + size * 0.04);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.1 });
      mat.userData.keepUv = true;
      const plane = mkMesh(new THREE.PlaneGeometry(o.w, o.h), mat, false, false, false);
      plane.position.set(o.x, o.y, o.z);
      plane.rotation.y = o.rotY || 0;
      plane.userData.noCollide = true;
      plane.userData.shown = true;
      parent.add(plane);
      return plane;
    }

    function addLiveDisplay(parent, o, draw) {
      const pxPerM = 900;
      const cw = Math.round(o.w * pxPerM);
      const ch = Math.round(o.h * pxPerM);
      const disp = makeCanvas(cw, ch);
      const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: disp.tex, roughness: 0.2 });
      mat.userData.keepUv = true;
      const plane = mkMesh(new THREE.PlaneGeometry(o.w, o.h), mat, false, false, false);
      plane.position.set(o.x, o.y, o.z);
      plane.rotation.y = o.rotY || 0;
      plane.userData.noCollide = true;
      plane.userData.shown = true;
      parent.add(plane);
      const entry = { ctx: disp.ctx, tex: disp.tex, w: cw, h: ch, draw };
      liveDisplays.push(entry);
      return entry;
    }

    function drawLcd(ctx, w, h, big, small, accent = '#7CFFB2') {
      ctx.fillStyle = '#0d1b2e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#16304d';
      ctx.fillRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(h * 0.42)}px Arial, sans-serif`;
      ctx.fillText(big, w / 2, h * 0.44);
      ctx.fillStyle = '#9fd9ff';
      ctx.font = `600 ${Math.round(h * 0.2)}px Arial, sans-serif`;
      ctx.fillText(small, w / 2, h * 0.8);
    }

    // Small analog pressure gauge with stem (bottom-mount); face looks along local +Z
    function addGauge(parent, x, y, z, rotY = 0, s = 1) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;
      g.scale.setScalar(s);
      const stem = mkMesh(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 8), mats.ss316Polished, false, false, false);
      stem.position.y = 0.06;
      const socket = mkMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), mats.ss316Polished, false, false, false);
      socket.position.y = 0.035;
      const body = mkMesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 18), mats.ss316Polished, false, false, 30);
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.15;
      const bezel = mkMesh(new THREE.TorusGeometry(0.083, 0.008, 6, 20), mats.ss316Polished, false, false, false);
      bezel.position.set(0, 0.15, 0.021);
      const face = mkMesh(new THREE.CircleGeometry(0.076, 18), mats.gaugeFace, false, false, false);
      face.position.set(0, 0.15, 0.022);
      g.add(stem, socket, body, bezel, face);
      parent.add(g);
      return g;
    }

    // Compact red pressure switch (sized like the gauge) with a clear label; face looks along +Z
    function addPressureSwitch(parent, x, y, z, rotY, label) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;
      const stem = mkMesh(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 8), mats.ss316Polished, false, false, false);
      stem.position.y = 0.05;
      const hexNut = mkMesh(new THREE.CylinderGeometry(0.026, 0.026, 0.025, 6), mats.ss316Polished, false, false, false);
      hexNut.position.y = 0.09;
      const body = mkMesh(new THREE.BoxGeometry(0.13, 0.16, 0.09), mats.valveRed, false, false, 26);
      body.position.y = 0.18;
      const lid = mkMesh(new THREE.BoxGeometry(0.14, 0.02, 0.1), mats.valveRed, false, false, 26);
      lid.position.y = 0.27;
      const gland = mkMesh(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 8), blackMat, false, false, false);
      gland.position.set(0.045, 0.3, 0);
      g.add(stem, hexNut, body, lid, gland);
      addPlate(g, label, { x: 0, y: 0.185, z: 0.0465, w: 0.11, h: 0.055, bg: '#ffffff', fontScale: 0.62 });
      parent.add(g);
      return g;
    }

    // Automatic wafer butterfly valve with box actuator + position indicator
    function addAutoValve(parent, p, axis, pipeR, actuatorDir, role) {
      const g = new THREE.Group();
      g.position.set(p[0], p[1], p[2]);
      const wafer = mkMesh(new THREE.CylinderGeometry(pipeR * 1.75, pipeR * 1.75, 0.07, 18), mats.castIronDark, false, false, 30);
      wafer.quaternion.setFromUnitVectors(UP, AXIS[axis]);
      g.add(wafer);
      [-1, 1].forEach((sgn) => {
        const fl = mkMesh(new THREE.CylinderGeometry(pipeR * 1.95, pipeR * 1.95, 0.022, 18), mats.ss316Polished, false, false, 30);
        fl.quaternion.setFromUnitVectors(UP, AXIS[axis]);
        fl.position.copy(AXIS[axis]).multiplyScalar(0.05 * sgn);
        g.add(fl);
      });
      const dir = AXIS[actuatorDir.replace('-', '')].clone().multiplyScalar(actuatorDir.startsWith('-') ? -1 : 1);
      const neck = mkMesh(new THREE.CylinderGeometry(0.024, 0.024, 0.12, 8), mats.ss316Polished, false, false, false);
      neck.position.copy(dir).multiplyScalar(pipeR * 1.75 + 0.05);
      neck.quaternion.setFromUnitVectors(UP, dir);
      const act = mkMesh(new THREE.BoxGeometry(0.22, 0.16, 0.16), mats.valveRed, false, false, 26);
      act.position.copy(dir).multiplyScalar(pipeR * 1.75 + 0.18);
      const indMat = new THREE.MeshBasicMaterial({ color: valveClosedHex });
      const ind = mkMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.035, 14), indMat, false, false, false);
      ind.position.copy(dir).multiplyScalar(pipeR * 1.75 + 0.28);
      ind.quaternion.setFromUnitVectors(UP, dir);
      g.add(neck, act, ind);
      parent.add(markInline(g));
      valveIndicators.push({ mat: indMat, role });
      return g;
    }

    // Manual quarter-turn isolation valve with lever handle (no red handwheel)
    // Stem goes up on horizontal pipes and out toward +Z on vertical pipes; the lever lies
    // along the pipe (open position), perpendicular to the stem.
    function addLeverValve(parent, p, axis, pipeR) {
      const g = new THREE.Group();
      g.position.set(p[0], p[1], p[2]);
      const body = mkMesh(new THREE.CylinderGeometry(pipeR * 1.6, pipeR * 1.6, 0.08, 16), mats.castIronDark, false, false, 30);
      body.quaternion.setFromUnitVectors(UP, AXIS[axis]);
      const stemDir = axis === 'y' ? AXIS.z : AXIS.y;
      const stem = mkMesh(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 8), mats.ss316Polished, false, false, false);
      stem.quaternion.setFromUnitVectors(UP, stemDir);
      stem.position.copy(stemDir).multiplyScalar(pipeR * 1.6 + 0.04);
      const lever = mkMesh(new THREE.BoxGeometry(0.03, 0.02, 0.24), mats.safetyYellow, false, false, 26);
      // Lever runs parallel to the pipe axis, offset along it like a real quarter-turn handle
      lever.quaternion.setFromUnitVectors(AXIS.z, AXIS[axis]);
      lever.position.copy(stemDir).multiplyScalar(pipeR * 1.6 + 0.09).addScaledVector(AXIS[axis], 0.09);
      g.add(body, stem, lever);
      parent.add(markInline(g));
      return g;
    }

    // Swing-type non-return (check) valve body
    function addCheckValve(parent, p, axis, pipeR) {
      const g = new THREE.Group();
      g.position.set(p[0], p[1], p[2]);
      const body = mkMesh(new THREE.CylinderGeometry(pipeR * 1.45, pipeR * 1.45, 0.12, 16), mats.castIronDark, false, false, 30);
      body.quaternion.setFromUnitVectors(UP, AXIS[axis]);
      const bonnet = mkMesh(new THREE.BoxGeometry(0.09, 0.05, 0.09), mats.castIronDark, false, false, 26);
      bonnet.position.z = pipeR * 1.45 + 0.02;
      g.add(body, bonnet);
      parent.add(markInline(g));
      return g;
    }

    // Protective corner safety bollard
    function addBollard(parent, x, z) {
      const b = mkMesh(new THREE.CylinderGeometry(0.075, 0.085, 0.95, 12), mats.safetyYellow);
      b.position.set(x, 0.475, z);
      parent.add(b);
      collisionWorld.addBox([x - 0.1, 0, z - 0.1], [x + 0.1, 0.96, z + 0.1], { label: 'Safety Bollard', category: 'structure' });
    }

    // Floor drain: slotted grate + funnel receiving a drain line
    function addFloorDrain(parent, x, z) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const grate = mkMesh(new THREE.BoxGeometry(0.46, 0.02, 0.46), mats.castIronDark, false, true, 26);
      grate.position.y = 0.01;
      g.add(grate);
      for (let i = -2; i <= 2; i++) {
        const slot = mkMesh(new THREE.BoxGeometry(0.36, 0.006, 0.025), blackMat, false, false, false);
        slot.position.set(0, 0.022, i * 0.07);
        g.add(slot);
      }
      const funnel = mkMesh(new THREE.CylinderGeometry(0.13, 0.075, 0.1, 16, 1, true), mats.castIronDark, false, false, 30);
      funnel.position.y = 0.075;
      g.add(funnel);
      parent.add(g);
      addPlate(g, 'DRAIN', { x: 0, y: 0.024, z: 0.3, w: 0.3, h: 0.08, rotY: 0, bg: '#f2c94c' }).rotation.x = -Math.PI / 2;
      return g;
    }

    // =========================================================================
    // REUSABLE EQUIPMENT BUILDERS
    // =========================================================================

    /**
     * Horizontal end-suction centrifugal pump (Stage 02 family).
     * Built at unit scale: motor on -X, volute on +X, axial suction into the centre of the
     * round front face (+X), radial discharge up. Returns local nozzle points (unscaled).
     */
    function buildEndSuctionPump(s, spin) {
      const p = new THREE.Group();
      p.scale.setScalar(s);

      const ped = mkMesh(new THREE.BoxGeometry(1.25, 0.1, 0.42), mats.structuralSteel);
      ped.position.set(-0.1, 0.05, 0);
      const motorFeet = mkMesh(new THREE.BoxGeometry(0.5, 0.08, 0.38), mats.motorBlue);
      motorFeet.position.set(-0.45, 0.14, 0);

      const motorAssy = new THREE.Group();
      const motor = mkMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.72, 22), mats.motorShell);
      motor.rotation.z = Math.PI / 2;
      motor.position.set(-0.45, 0.42, 0);
      motorAssy.add(motor);
      motorInternals(motorAssy, -0.8, -0.1, 0.42, 0.2);
      for (let i = 0; i < 6; i++) {
        const rib = mkMesh(new THREE.TorusGeometry(0.245, 0.01, 6, 24), mats.motorShell, false, false, false);
        rib.rotation.y = Math.PI / 2;
        rib.position.set(-0.72 + i * 0.1, 0.42, 0);
        motorAssy.add(rib);
      }
      const terminalBox = mkMesh(new THREE.BoxGeometry(0.2, 0.14, 0.18), mats.motorBlue);
      terminalBox.position.set(-0.45, 0.7, 0);
      const endShield = mkMesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 20), mats.motorShell, false, false, 30);
      endShield.rotation.z = -Math.PI / 2;
      endShield.position.set(-0.06, 0.42, 0);
      motorAssy.add(terminalBox, endShield);

      const cowl = mkMesh(new THREE.CylinderGeometry(0.22, 0.24, 0.1, 20), mats.structuralSteel, false, false, 30);
      cowl.rotation.z = Math.PI / 2;
      cowl.position.set(-0.86, 0.42, 0);
      const fan = mkMesh(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 8), mats.safetyYellow, false, false);
      fan.rotation.z = Math.PI / 2;
      fan.position.set(-0.92, 0.42, 0);
      if (spin) animatedParts.push({ type: 'spinX', mesh: fan, speed: 14 });

      const guard = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12), mats.safetyYellow);
      guard.rotation.z = Math.PI / 2;
      guard.position.set(0.06, 0.42, 0);
      const bracket = mkMesh(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 14), mats.castIronDark);
      bracket.rotation.z = -Math.PI / 2;
      bracket.position.set(0.22, 0.42, 0);

      const voluteAssy = new THREE.Group();
      const volute = mkMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 24), mats.castIronShell);
      volute.rotation.z = Math.PI / 2;
      volute.position.set(0.38, 0.42, 0);
      const scroll = mkMesh(new THREE.BoxGeometry(0.2, 0.16, 0.2), mats.castIronShell);

      // Closed impeller inside the volute: back shroud, swept vanes, front shroud with eye, hub
      const impeller = new THREE.Group();
      impeller.position.set(0.37, 0.42, 0);
      const backShroud = inner(new THREE.CylinderGeometry(0.21, 0.21, 0.014, 24), mats.ss316Polished);
      backShroud.rotation.z = Math.PI / 2;
      backShroud.position.x = -0.045;
      const frontShroud = inner(new THREE.CylinderGeometry(0.1, 0.21, 0.03, 24, 1, true), mats.ss316Polished);
      frontShroud.rotation.z = Math.PI / 2;
      frontShroud.position.x = 0.04;
      const hub = inner(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 12), mats.ss316Polished);
      hub.rotation.z = Math.PI / 2;
      impeller.add(backShroud, frontShroud, hub);
      for (let v = 0; v < 6; v++) {
        const vane = inner(new THREE.BoxGeometry(0.075, 0.13, 0.012), mats.ss316Polished);
        const a = (v / 6) * Math.PI * 2;
        vane.position.set(0, Math.cos(a) * 0.13, Math.sin(a) * 0.13);
        vane.rotation.x = a + 0.45;
        impeller.add(vane);
      }
      if (spin) animatedParts.push({ type: 'spinX', mesh: impeller, speed: 14 });
      // Shaft through the bearing bracket and the mechanical seal behind the impeller
      const pShaft = inner(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 10), mats.ss316Polished);
      pShaft.rotation.z = Math.PI / 2;
      pShaft.position.set(0.12, 0.42, 0);
      const sealFace = inner(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), mats.eldmRubber);
      sealFace.rotation.z = Math.PI / 2;
      sealFace.position.set(0.3, 0.42, 0);
      const sealSpring = inner(new THREE.TorusGeometry(0.045, 0.008, 6, 16), mats.copperWinding);
      sealSpring.rotation.y = Math.PI / 2;
      sealSpring.position.set(0.32, 0.42, 0);
      scroll.position.set(0.38, 0.62, 0.12);
      const coverBolts = new THREE.Group();
      for (let b = 0; b < 8; b++) {
        const a = (b / 8) * Math.PI * 2;
        const bolt = mkMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6), mats.ss316Polished, false, false, false);
        bolt.rotation.z = Math.PI / 2;
        bolt.position.set(0.49, 0.42 + Math.sin(a) * 0.23, Math.cos(a) * 0.23);
        coverBolts.add(bolt);
      }
      const voluteFoot = mkMesh(new THREE.BoxGeometry(0.18, 0.18, 0.3), mats.castIronDark);
      voluteFoot.position.set(0.38, 0.14, 0);
      // Axial suction nozzle into the centre of the round front face
      const suctionNozzle = mkMesh(new THREE.CylinderGeometry(0.09, 0.1, 0.1, 16), mats.castIronDark, false, false, 30);
      suctionNozzle.rotation.z = Math.PI / 2;
      suctionNozzle.position.set(0.53, 0.42, 0);
      const suctionFlange = mkMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 18), mats.castIronDark, false, false, 30);
      suctionFlange.rotation.z = Math.PI / 2;
      suctionFlange.position.set(0.59, 0.42, 0);
      // Radial top discharge nozzle
      const dischNozzle = mkMesh(new THREE.CylinderGeometry(0.08, 0.09, 0.16, 16), mats.castIronDark, false, false, 30);
      dischNozzle.position.set(0.38, 0.76, 0);
      const dischFlange = mkMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 18), mats.castIronDark, false, false, 30);
      dischFlange.position.set(0.38, 0.85, 0);
      voluteAssy.add(volute, scroll, coverBolts, voluteFoot, suctionNozzle, suctionFlange, dischNozzle, dischFlange, impeller, sealFace, sealSpring);

      p.add(ped, motorFeet, motorAssy, cowl, fan, guard, bracket, voluteAssy, pShaft);

      markExplode(fan, -0.4, 0, 0, false);
      markExplode(cowl, -0.32, 0, 0, false);
      markExplode(motorAssy, -0.22, 0.18, 0, true);
      markExplode(guard, 0, 0.36, 0, false);
      markExplode(voluteAssy, 0.26, 0.06, 0, false);

      return { group: p, suction: V3(0.605, 0.42, 0), discharge: V3(0.38, 0.865, 0) };
    }

    /**
     * Industrial vertical multistage pump (CR-style): oval base with side inlet, stacked
     * chamber sleeve with tie rods, pump head with discharge, coupling lantern, finned motor.
     * Inlet port at local (-0.36, 0.17, 0); discharge port at (+0.36, 1.15, 0).
     */
    function buildVerticalMultistagePump(spin) {
      const p = new THREE.Group();

      const foot = mkMesh(new THREE.BoxGeometry(0.56, 0.08, 0.4), mats.castIronDark);
      foot.position.y = 0.04;
      const baseChamber = mkMesh(new THREE.CylinderGeometry(0.2, 0.22, 0.18, 22), mats.castIronDark);
      baseChamber.position.y = 0.17;
      const inletNozzle = mkMesh(new THREE.CylinderGeometry(0.07, 0.075, 0.16, 14), mats.castIronDark, false, false, 30);
      inletNozzle.rotation.z = Math.PI / 2;
      inletNozzle.position.set(-0.28, 0.17, 0);
      const inletFlange = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16), mats.castIronDark, false, false, 30);
      inletFlange.rotation.z = Math.PI / 2;
      inletFlange.position.set(-0.36, 0.17, 0);
      const drainPlug = mkMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 6), mats.ss316Polished, false, false, false);
      drainPlug.rotation.x = Math.PI / 2;
      drainPlug.position.set(0, 0.14, 0.22);

      const stackAssy = new THREE.Group();
      const sleeve = mkMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.84, 24), mats.sleeveShell);
      sleeve.position.y = 0.66;
      stackAssy.add(sleeve);
      for (let i = 0; i < 8; i++) {
        const ring = mkMesh(new THREE.TorusGeometry(0.152, 0.007, 6, 24), mats.sleeveShell, false, false, false);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.30 + i * 0.105;
        stackAssy.add(ring);
      }
      // Inside the sleeve: 8 stages, each a diffuser chamber with return-vane plate and an impeller
      const stageShaft = inner(new THREE.CylinderGeometry(0.018, 0.018, 1.22, 10), mats.ss316Polished);
      stageShaft.position.y = 0.8;
      stackAssy.add(stageShaft);
      const impellerStack = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const y0 = 0.26 + i * 0.105;
        const chamber = inner(new THREE.CylinderGeometry(0.138, 0.138, 0.095, 22, 1, true), mats.lamination);
        chamber.position.y = y0 + 0.05;
        const returnPlate = inner(new THREE.CylinderGeometry(0.136, 0.136, 0.01, 22), mats.structuralSteel);
        returnPlate.position.y = y0 + 0.002;
        stackAssy.add(chamber, returnPlate);
        const impDisc = inner(new THREE.CylinderGeometry(0.105, 0.105, 0.012, 20), mats.ss316Polished);
        impDisc.position.y = y0 + 0.03;
        const impEye = inner(new THREE.CylinderGeometry(0.045, 0.105, 0.03, 20, 1, true), mats.ss316Polished);
        impEye.position.y = y0 + 0.055;
        impellerStack.add(impDisc, impEye);
      }
      stackAssy.add(impellerStack);
      if (spin) animatedParts.push({ type: 'spinY', mesh: impellerStack, speed: 18 });
      for (let r = 0; r < 4; r++) {
        const a = (r / 4) * Math.PI * 2 + Math.PI / 4;
        const rod = mkMesh(new THREE.CylinderGeometry(0.013, 0.013, 0.96, 8), mats.structuralSteel, false, false, false);
        rod.position.set(Math.cos(a) * 0.2, 0.68, Math.sin(a) * 0.2);
        stackAssy.add(rod);
        const nut = mkMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.025, 6), mats.ss316Polished, false, false, false);
        nut.position.set(Math.cos(a) * 0.2, 1.17, Math.sin(a) * 0.2);
        stackAssy.add(nut);
      }

      const headAssy = new THREE.Group();
      const head = mkMesh(new THREE.CylinderGeometry(0.2, 0.22, 0.14, 22), mats.castIronDark);
      head.position.y = 1.15;
      const dischNozzle = mkMesh(new THREE.CylinderGeometry(0.07, 0.075, 0.16, 14), mats.castIronDark, false, false, 30);
      dischNozzle.rotation.z = Math.PI / 2;
      dischNozzle.position.set(0.28, 1.15, 0);
      const dischFlange = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16), mats.castIronDark, false, false, 30);
      dischFlange.rotation.z = Math.PI / 2;
      dischFlange.position.set(0.36, 1.15, 0);
      const ventPlug = mkMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 6), mats.ss316Polished, false, false, false);
      ventPlug.position.set(-0.12, 1.24, 0.1);
      headAssy.add(head, dischNozzle, dischFlange, ventPlug);

      const lanternAssy = new THREE.Group();
      [-1, 1].forEach((sgn) => {
        const leg = mkMesh(new THREE.BoxGeometry(0.06, 0.24, 0.1), mats.castIronDark, false, false, 26);
        leg.position.set(sgn * 0.14, 1.34, 0);
        lanternAssy.add(leg);
      });
      const lanternTop = mkMesh(new THREE.CylinderGeometry(0.2, 0.18, 0.04, 20), mats.castIronDark, false, false, 30);
      lanternTop.position.y = 1.47;
      const coupling = mkMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 14), mats.safetyYellow, false, false, 30);
      coupling.position.y = 1.34;
      const shaft = mkMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 10), mats.ss316Polished, false, false, false);
      shaft.position.y = 1.34;
      lanternAssy.add(lanternTop, coupling, shaft);

      const motorAssy = new THREE.Group();
      const motorFlange = mkMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 22), mats.motorShell, false, false, 30);
      motorFlange.position.y = 1.515;
      const motor = mkMesh(new THREE.CylinderGeometry(0.21, 0.21, 0.6, 24), mats.motorShell);
      motor.position.y = 1.84;
      motorAssy.add(motorFlange, motor);
      const vMotorInside = new THREE.Group();
      motorInternals(vMotorInside, -0.28, 0.28, 0, 0.17);
      vMotorInside.rotation.z = Math.PI / 2;
      vMotorInside.position.y = 1.84;
      motorAssy.add(vMotorInside);
      for (let f = 0; f < 12; f++) {
        const a = (f / 12) * Math.PI * 2;
        const fin = mkMesh(new THREE.BoxGeometry(0.02, 0.5, 0.045), mats.motorShell, false, false, false);
        fin.position.set(Math.cos(a) * 0.225, 1.84, Math.sin(a) * 0.225);
        fin.rotation.y = -a;
        motorAssy.add(fin);
      }
      const tBox = mkMesh(new THREE.BoxGeometry(0.1, 0.16, 0.15), mats.motorBlue);
      tBox.position.set(-0.27, 1.9, 0);
      motorAssy.add(tBox);
      addPlate(motorAssy, 'IE4', { x: -0.3215, y: 1.9, z: 0, w: 0.1, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });

      const cowl = mkMesh(new THREE.CylinderGeometry(0.19, 0.215, 0.12, 22), mats.safetyYellow);
      cowl.position.y = 2.2;
      if (spin) animatedParts.push({ type: 'spinY', mesh: cowl, speed: 18 });

      p.add(foot, baseChamber, inletNozzle, inletFlange, drainPlug, stackAssy, headAssy, lanternAssy, motorAssy, cowl);

      markExplode(stackAssy, 0, 0.22, 0, false);
      markExplode(headAssy, 0, 0.42, 0, false);
      markExplode(lanternAssy, 0, 0.62, 0, false);
      markExplode(motorAssy, 0, 0.9, 0, true);
      markExplode(cowl, 0, 1.24, 0, false);

      return { group: p, inlet: V3(-0.375, 0.17, 0), outlet: V3(0.375, 1.15, 0) };
    }

    /**
     * Stage-07 style SS316 cartridge housing: tripod legs, body, bolted flange with swing bolts,
     * domed lid with vent & gauge, inlet (−X, high) / outlet (+X, low) nozzles, drain, 7 cartridges.
     * Unit scale: inlet at y 2.05, outlet at y 0.85, body radius 0.42.
     */
    function buildCartridgeHousing(label, s) {
      const h = new THREE.Group();
      h.scale.setScalar(s);

      for (let a = 0; a < 3; a++) {
        const ang = (a / 3) * Math.PI * 2 + Math.PI / 2;
        const leg = mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 10), mats.ss316Polished);
        leg.position.set(Math.cos(ang) * 0.34, 0.31, Math.sin(ang) * 0.34);
        const pad = mkMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10), mats.ss316Polished, false, false, false);
        pad.position.set(Math.cos(ang) * 0.34, 0.01, Math.sin(ang) * 0.34);
        h.add(leg, pad);
      }

      const body = mkMesh(new THREE.CylinderGeometry(0.42, 0.42, 1.65, 26), mats.ss316Shell);
      body.position.y = 1.42;
      const botDome = mkMesh(new THREE.SphereGeometry(0.42, 22, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mats.ss316Shell);
      botDome.position.y = 0.6;
      botDome.scale.y = 0.35;
      const flange = mkMesh(new THREE.CylinderGeometry(0.49, 0.49, 0.08, 26), mats.ss316Polished);
      flange.position.y = 2.24;

      const lidAssy = new THREE.Group();
      const lidFlange = mkMesh(new THREE.CylinderGeometry(0.49, 0.49, 0.05, 26), mats.ss316Polished, false, false, 30);
      lidFlange.position.y = 2.305;
      const dome = mkMesh(new THREE.SphereGeometry(0.42, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mats.ss316Shell);
      dome.position.y = 2.33;
      dome.scale.y = 0.5;
      const liftLug = mkMesh(new THREE.TorusGeometry(0.06, 0.014, 6, 14), mats.ss316Polished, false, false, false);
      liftLug.position.set(0, 2.6, 0);
      const vent = mkMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), mats.ss316Polished, false, false, false);
      vent.position.set(-0.16, 2.55, 0);
      const ventKnob = mkMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), mats.valveRed, false, false, false);
      ventKnob.position.set(-0.16, 2.61, 0);
      lidAssy.add(lidFlange, dome, liftLug, vent, ventKnob);
      addGauge(lidAssy, 0.17, 2.47, 0.04, 0, 1);

      const boltsAssy = new THREE.Group();
      for (let b = 0; b < 8; b++) {
        const ang = (b / 8) * Math.PI * 2 + Math.PI / 8;
        const bolt = mkMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), mats.safetyYellow, false, false, false);
        bolt.position.set(Math.cos(ang) * 0.46, 2.27, Math.sin(ang) * 0.46);
        const knob = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6), mats.ss316Polished, false, false, false);
        knob.position.set(Math.cos(ang) * 0.46, 2.38, Math.sin(ang) * 0.46);
        boltsAssy.add(bolt, knob);
      }

      // Inlet (high, −X) and outlet (low, +X) nozzles with flanges
      const nozzles = new THREE.Group();
      pipeBetween(nozzles, [-0.38, 2.05, 0], [-0.6, 2.05, 0], 0.075);
      disc(nozzles, [-0.6, 2.05, 0], 'x', 0.12, 0.03);
      pipeBetween(nozzles, [0.38, 0.85, 0], [0.6, 0.85, 0], 0.075);
      disc(nozzles, [0.6, 0.85, 0], 'x', 0.12, 0.03);
      // Bottom drain valve
      pipeBetween(nozzles, [0, 0.47, 0], [0, 0.34, 0], 0.025);
      addLeverValve(nozzles, [0, 0.3, 0], 'y', 0.025);

      h.add(body, botDome, flange, lidAssy, boltsAssy, nozzles);

      // Nameplate on the aisle side
      addPlate(body, label, { x: 0, y: 0.18, z: 0.425, w: 0.42, h: 0.2, bg: '#ffffff', fontScale: 0.6 });

      // Internal 7 × 40-inch melt-blown PP cartridges
      const cartOffsets = [[0, 0]];
      for (let c = 0; c < 6; c++) {
        const ang = (c / 6) * Math.PI * 2 + 0.26;
        cartOffsets.push([Math.cos(ang) * 0.22, Math.sin(ang) * 0.22]);
      }
      // Seat plate: dirty side above, clean chamber below; each cartridge seals on a spigot
      const seatPlate = inner(new THREE.CylinderGeometry(0.405, 0.405, 0.03, 26), mats.ss316Polished, 30);
      seatPlate.position.y = 0.70;
      h.add(seatPlate);
      cartOffsets.forEach(([cx, cz], idx) => {
        const cart = new THREE.Group();
        cart.position.set(cx, 1.42, cz);
        const elem = mkMesh(new THREE.CylinderGeometry(0.055, 0.055, 1.32, 14), mats.ppCartridge, false, false);
        elem.userData.noCollide = true;
        const core = inner(new THREE.CylinderGeometry(0.022, 0.022, 1.34, 8), mats.strainerPP);
        cart.add(elem, core);
        [-0.675, 0.675].forEach((dy) => {
          const cap = inner(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 14), mats.strainerPP, 30);
          cap.position.y = dy;
          cart.add(cap);
        });
        const spigot = inner(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10), mats.ss316Polished);
        spigot.position.set(cx, 0.735, cz);
        h.add(cart, spigot);
        markExplode(cart, cx * 0.85, idx === 0 ? 0.62 : 0.46, cz * 0.85, false);
      });
      // Hold-down plate with a spring over every cartridge keeps them seated against the flow
      const holdDown = new THREE.Group();
      const hdPlate = inner(new THREE.CylinderGeometry(0.39, 0.39, 0.02, 26), mats.ss316Polished, 30);
      hdPlate.position.y = 2.175;
      holdDown.add(hdPlate);
      cartOffsets.forEach(([cx, cz]) => {
        [2.115, 2.135, 2.155].forEach((yy) => {
          const coil = inner(new THREE.TorusGeometry(0.03, 0.005, 6, 14), mats.copperWinding);
          coil.rotation.x = Math.PI / 2;
          coil.position.set(cx, yy, cz);
          holdDown.add(coil);
        });
      });
      h.add(holdDown);
      markExplode(holdDown, 0, 1.0, 0, false);

      markExplode(body, 0, 0.25, -1.05, true);
      markExplode(flange, 0, 0.92, -1.05, false);
      markExplode(boltsAssy, 0, 1.15, 0, false);
      markExplode(lidAssy, 0, 1.42, 0, true);

      return { group: h, inlet: V3(-0.615, 2.05, 0), outlet: V3(0.615, 0.85, 0) };
    }

    // Stiles, stand-off brackets and safety cage for a rung ladder standing off a round tank at (x, z)
    function addLadderFrame(parent, x, z, rotY, top) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      // local +Z points away from the tank
      g.rotation.y = Math.atan2(x, z);
      const part = (geo, px, py, pz, rx = 0, rz = 0) => {
        const m = mkMesh(geo, mats.safetyYellow);
        m.position.set(px, py, pz);
        m.rotation.set(rx, 0, rz);
        m.userData.noCollide = true;
        m.userData.shown = true;
        g.add(m);
      };
      const hoopBase = 2.3;
      [-0.235, 0.235].forEach((sx) => {
        part(new THREE.BoxGeometry(0.022, top + 0.75, 0.065), sx, (top + 0.75) / 2 + 0.22, 0);
        for (let y = 0.9; y < top; y += 1.5) part(new THREE.BoxGeometry(0.02, 0.04, 0.2), sx, y, -0.12);
      });
      for (let y = hoopBase; y <= top + 0.8; y += 0.86) {
        const hoop = mkMesh(new THREE.TorusGeometry(0.36, 0.011, 8, 28, Math.PI * 1.26), mats.safetyYellow);
        hoop.rotation.set(Math.PI / 2, 0, -Math.PI * 0.13);
        hoop.position.set(0, y, 0.27);
        hoop.userData.noCollide = true;
        hoop.userData.shown = true;
        g.add(hoop);
      }
      const cageH = Math.floor((top + 0.8 - hoopBase) / 0.86) * 0.86;
      [-0.12, 0.2, 0.5, 0.8, 1.12].forEach((k) => {
        const a = k * Math.PI;
        part(new THREE.BoxGeometry(0.03, cageH + 0.03, 0.006), Math.cos(a) * 0.36, hoopBase + cageH / 2, 0.27 + Math.sin(a) * 0.36);
      });
      parent.add(g);
    }

    // Caged-ladder rungs + white sight-glass level tube in the same style as TK-101
    function addTankLadderAndSightGlass(g, opts) {
      const sightAssy = new THREE.Group();
      const tubeLen = opts.top - opts.bottom;
      const sightTube = mkMesh(new THREE.CylinderGeometry(0.045, 0.045, tubeLen, 12), mats.chemTankTranslucent, false, false, 30);
      sightTube.position.set(opts.sight[0], (opts.top + opts.bottom) / 2, opts.sight[1]);
      const fluidLen = tubeLen * opts.level;
      const sightFluid = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, fluidLen, 10), opts.fluidMat, false, false, false);
      sightFluid.position.set(opts.sight[0], opts.bottom + fluidLen / 2, opts.sight[1]);
      [opts.bottom, opts.top].forEach((yy) => {
        const valve = mkMesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), mats.structuralSteel, false, false, 26);
        valve.position.set(opts.sight[0], yy, opts.sight[1]);
        sightAssy.add(valve);
      });
      sightAssy.add(sightTube, sightFluid);
      g.add(sightAssy);

      const ladderAssy = new THREE.Group();
      for (let ly = 0.5; ly <= opts.ladderTop; ly += 0.35) {
        const rung = mkMesh(new THREE.BoxGeometry(0.45, 0.03, 0.03), mats.safetyYellow, false, false, false);
        rung.position.set(opts.ladder[0], ly, opts.ladder[1]);
        rung.rotation.y = opts.ladderRot;
        ladderAssy.add(rung);
      }
      addLadderFrame(ladderAssy, opts.ladder[0], opts.ladder[1], opts.ladderRot, opts.ladderTop);
      g.add(ladderAssy);
      return { sightAssy, ladderAssy };
    }

    // =========================================================================
    // 2. ELEVATED INSPECTION CATWALK & CLIMBABLE STAIRCASE (First-Person Ready!)
    // =========================================================================
    const catwalkGroup = new THREE.Group();
    catwalkGroup.name = 'InspectionCatwalk';
    scene.add(catwalkGroup);

    const deckY = 2.16;
    const deckThick = 0.12;
    const deckMesh = mkMesh(new THREE.BoxGeometry(12.4, deckThick, 1.6), mats.catwalkGrating, true, true);
    deckMesh.position.set(0, deckY - deckThick / 2, -9.6);
    catwalkGroup.add(deckMesh);
    collisionWorld.addBox([-6.2, deckY - deckThick, -10.4], [6.2, deckY, -8.8], {
      label: 'Elevated Inspection Catwalk Deck', category: 'walkway', walkableTop: true
    });

    [-6.0, -2.0, 2.0, 6.0].forEach((cx) => {
      [-10.3, -8.9].forEach((cz) => {
        const leg = mkMesh(new THREE.BoxGeometry(0.14, deckY, 0.14), mats.structuralSteel);
        leg.position.set(cx, deckY / 2, cz);
        catwalkGroup.add(leg);
        collisionWorld.addBox([cx - 0.08, 0, cz - 0.08], [cx + 0.08, deckY - 0.02, cz + 0.08], {
          label: 'Catwalk Support Post', category: 'structure'
        });
      });
    });

    const railHeight = 1.1;
    const buildRail = (x1, z1, x2, z2, label) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const midX = (x1 + x2) / 2;
      const midZ = (z1 + z2) / 2;
      const ang = Math.atan2(z2 - z1, x2 - x1);

      const topBar = mkMesh(new THREE.BoxGeometry(len, 0.05, 0.05), mats.safetyYellow, false, false);
      topBar.position.set(midX, deckY + railHeight, midZ);
      topBar.rotation.y = -ang;
      const midBar = mkMesh(new THREE.BoxGeometry(len, 0.04, 0.04), mats.safetyYellow, false, false);
      midBar.position.set(midX, deckY + railHeight * 0.52, midZ);
      midBar.rotation.y = -ang;
      const toeBoard = mkMesh(new THREE.BoxGeometry(len, 0.14, 0.04), mats.safetyYellow, false, false);
      toeBoard.position.set(midX, deckY + 0.07, midZ);
      toeBoard.rotation.y = -ang;
      catwalkGroup.add(topBar, midBar, toeBoard);

      const posts = Math.max(2, Math.round(len / 2.0) + 1);
      for (let i = 0; i < posts; i++) {
        const t = i / (posts - 1);
        const post = mkMesh(new THREE.BoxGeometry(0.05, railHeight, 0.05), mats.safetyYellow, false, false);
        post.position.set(x1 + (x2 - x1) * t, deckY + railHeight / 2, z1 + (z2 - z1) * t);
        catwalkGroup.add(post);
      }

      collisionWorld.addBox(
        [Math.min(x1, x2) - 0.05, deckY + 0.01, Math.min(z1, z2) - 0.05],
        [Math.max(x1, x2) + 0.05, deckY + railHeight, Math.max(z1, z2) + 0.05],
        { label, category: 'walkway', walkableTop: false }
      );
    };

    buildRail(-6.2, -10.42, 6.2, -10.42, 'Catwalk North Safety Rail');
    buildRail(-6.2, -8.78, 6.2, -8.78, 'Catwalk South Overlook Rail');
    buildRail(6.22, -10.42, 6.22, -8.78, 'Catwalk East End Rail');

    const numSteps = 9;
    const stepRise = deckY / numSteps;
    const stepRun = 2.70 / numSteps;
    for (let s = 0; s < numSteps; s++) {
      const sx1 = -8.90 + s * stepRun;
      const sx2 = sx1 + stepRun + 0.02;
      const syTop = (s + 1) * stepRise;
      const stepMesh = mkMesh(new THREE.BoxGeometry(stepRun + 0.02, 0.08, 1.4), mats.catwalkGrating);
      stepMesh.position.set((sx1 + sx2) / 2, syTop - 0.04, -9.6);
      catwalkGroup.add(stepMesh);
      // Tread frame: nosing, back bar and end plates carry the grating
      [[-stepRun / 2, 0.03, 1.4, 0], [stepRun / 2, 0.02, 1.4, 0]].forEach(([ox, tw, tl]) => {
        const bar = mkMesh(new THREE.BoxGeometry(tw, 0.09, tl), mats.structuralSteel);
        bar.position.set((sx1 + sx2) / 2 + ox, syTop - 0.045, -9.6);
        bar.userData.noCollide = true; bar.userData.shown = true;
        catwalkGroup.add(bar);
      });
      collisionWorld.addBox([sx1, Math.max(0, syTop - stepRise - 0.05), -10.3], [sx2, syTop, -8.9], {
        label: `Catwalk Stair Step ${s + 1}`, category: 'walkway', walkableTop: true
      });
    }
    [-10.35, -8.85].forEach((sz) => {
      const stringerLen = Math.hypot(2.7, deckY);
      const stringer = mkMesh(new THREE.BoxGeometry(stringerLen, 0.16, 0.06), mats.safetyYellow);
      stringer.position.set(-7.55, deckY / 2 + 0.85, sz);
      stringer.rotation.z = Math.atan2(deckY, 2.7);
      catwalkGroup.add(stringer);
      collisionWorld.addBox([-8.9, 0, sz - 0.05], [-6.2, deckY + 1.05, sz + 0.05], {
        label: 'Stair Handrail', category: 'walkway', walkableTop: false
      });
    });

    // =========================================================================
    // 3. BUILD ALL INDUSTRIAL RO MACHINES
    // =========================================================================
    function createMachineRoot(machineData) {
      const g = new THREE.Group();
      g.name = machineData.id;
      g.position.set(machineData.pos[0], machineData.pos[1], machineData.pos[2]);
      g.userData.machineId = machineData.id;
      scene.add(g);
      machineGroups.set(machineData.id, g);
      return g;
    }

    function tagGroupMeshes(root, machineId) {
      const meshes = [];
      root.traverse((child) => {
        if (child.isMesh) {
          child.userData.machineId = machineId;
          meshes.push(child);
        }
      });
      highlightMeshesByMachine.set(machineId, meshes);
    }

    const machineById = (id) => RO.MACHINES.find((m) => m.id === id);

    // --- STAGE 01: RAW WATER TANK (TK-101) — approved as-is ---
    {
      const mData = machineById('raw-tank');
      const g = createMachineRoot(mData);

      const pad = mkMesh(new THREE.CylinderGeometry(2.25, 2.3, 0.22, 28), mats.structuralSteel);
      pad.position.y = 0.11;
      g.add(pad);

      const shellAssy = new THREE.Group();
      const shell = mkMesh(new THREE.CylinderGeometry(2.05, 2.05, 5.1, 32), mats.rawTankShell);
      shell.position.y = 2.77;
      shellAssy.add(shell);
      [1.2, 2.5, 3.8, 5.0].forEach((ry) => {
        const ring = mkMesh(new THREE.TorusGeometry(2.07, 0.04, 10, 36), mats.structuralSteel, true, true, false);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = ry;
        shellAssy.add(ring);
      });
      g.add(shellAssy);

      const roofAssy = new THREE.Group();
      const dome = mkMesh(new THREE.SphereGeometry(2.05, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.35), mats.rawTankShell);
      dome.position.y = 4.44;
      dome.scale.y = 0.45;
      const manway = mkMesh(new THREE.CylinderGeometry(0.38, 0.38, 0.28, 18), mats.structuralSteel);
      manway.position.set(0.6, 5.45, 0.5);
      const litSensor = mkMesh(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 14), mats.valveCyan);
      litSensor.position.set(-0.7, 5.52, 0.6);
      roofAssy.add(dome, manway, litSensor);
      g.add(roofAssy);

      const waterCol = mkMesh(new THREE.CylinderGeometry(1.94, 1.94, 3.9, 24), mats.waterRaw, false, false, false);
      waterCol.position.y = 2.2;
      waterCol.userData.noCollide = true;
      g.add(waterCol);
      animatedParts.push({ type: 'liquid', mesh: waterCol, baseY: 2.2, amp: 0.04, speed: 1.4 });

      // Internals (X-ray): inlet drop pipe ending in a diffuser ring, suction elbow over a vortex
      // breaker at the outlet nozzle (pipe-01), and an overflow standpipe
      const tk1Inner = new THREE.Group();
      const dropPipe = inner(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 12), mats.ss316Polished, 30);
      dropPipe.position.set(-0.9, 4.1, -0.9);
      const diffuser = inner(new THREE.TorusGeometry(0.22, 0.03, 8, 20), mats.ss316Polished);
      diffuser.rotation.x = Math.PI / 2;
      diffuser.position.set(-0.9, 2.8, -0.9);
      const suction = inner(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 12), mats.ss316Polished, 30);
      suction.rotation.z = Math.PI / 2;
      suction.position.set(1.85, 0.6, 0);
      const suctionDown = inner(new THREE.CylinderGeometry(0.09, 0.09, 0.25, 12), mats.ss316Polished, 30);
      suctionDown.position.set(1.66, 0.48, 0);
      const vortexBreaker = inner(new THREE.CylinderGeometry(0.26, 0.26, 0.02, 18), mats.ss316Polished, 30);
      vortexBreaker.position.set(1.66, 0.3, 0);
      const overflow = inner(new THREE.CylinderGeometry(0.06, 0.06, 4.2, 10), mats.ss316Polished, 30);
      overflow.position.set(-1.7, 2.4, -0.6);
      tk1Inner.add(dropPipe, diffuser, suction, suctionDown, vortexBreaker, overflow);
      g.add(tk1Inner);

      const sightAssy = new THREE.Group();
      const sightTube = mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 4.2, 12), mats.chemTankTranslucent, false, false, 30);
      sightTube.position.set(0, 2.8, 2.16);
      const sightFluid = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 3.3, 10), mats.waterRaw, false, false, false);
      sightFluid.position.set(0, 2.35, 2.16);
      sightAssy.add(sightTube, sightFluid);
      g.add(sightAssy);

      const ladderAssy = new THREE.Group();
      for (let ly = 0.5; ly <= 5.3; ly += 0.35) {
        const rung = mkMesh(new THREE.BoxGeometry(0.45, 0.03, 0.03), mats.safetyYellow, false, false, false);
        rung.position.set(-1.6, ly, 1.55);
        rung.rotation.y = -Math.PI / 4;
        ladderAssy.add(rung);
      }
      addLadderFrame(ladderAssy, -1.6, 1.55, -Math.PI / 4, 5.3);
      g.add(ladderAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(shellAssy, 0, 1.15, -1.65, true);
      markExplode(roofAssy, 0, 2.35, 0, true);
      markExplode(sightAssy, 0, 0, 0.55, false);
      markExplode(ladderAssy, -0.45, 0, 0.45, false);
    }

    // --- STAGE 02: RAW WATER FEED PUMP SKID (P-101A/B) ---
    {
      const mData = machineById('feed-pump');
      const g = createMachineRoot(mData);

      const base = mkMesh(new THREE.BoxGeometry(2.6, 0.18, 1.85), mats.skidDark);
      base.position.y = 0.09;
      g.add(base);

      // Duty A (z −0.48) & Standby B (z +0.48); pump origin on the skid top (y 0.18)
      const PZ = [-0.48, 0.48];
      PZ.forEach((pz, idx) => {
        const pump = buildEndSuctionPump(1, idx === 0);
        pump.group.position.set(-0.1, 0.18, pz);
        g.add(pump.group);
      });
      // Pump nozzle points in skid coordinates
      const suctionX = -0.1 + 0.605;   // 0.505 — front-face flange
      const axisY = 0.18 + 0.42;       // 0.60
      const dischX = -0.1 + 0.38;      // 0.28
      const dischTopY = 0.18 + 0.865;  // 1.045

      const pipingAssy = new THREE.Group();
      // Suction T-header on the pumps' front side; pipe-01 enters its centre from +X
      const sHdrX = 0.95;
      pipeBetween(pipingAssy, [sHdrX, axisY, PZ[0]], [sHdrX, axisY, PZ[1]], 0.09);
      fitting(pipingAssy, [sHdrX, axisY, 0], 0.09);
      PZ.forEach((pz) => {
        fitting(pipingAssy, [sHdrX, axisY, pz], 0.09);
        pipeBetween(pipingAssy, [sHdrX, axisY, pz], [suctionX, axisY, pz], 0.09);
        disc(pipingAssy, [suctionX + 0.02, axisY, pz], 'x', 0.14, 0.03);
        addLeverValve(pipingAssy, [0.76, axisY, pz], 'x', 0.09);
      });
      // Discharge risers with check valves into the discharge T-header
      const dHdrY = 1.30;
      PZ.forEach((pz) => {
        pipeBetween(pipingAssy, [dischX, dischTopY, pz], [dischX, dHdrY, pz], 0.08);
        addCheckValve(pipingAssy, [dischX, 1.15, pz], 'y', 0.08);
        fitting(pipingAssy, [dischX, dHdrY, pz], 0.085);
      });
      pipeBetween(pipingAssy, [dischX, dHdrY, PZ[0]], [dischX, dHdrY, PZ[1]], 0.085);
      fitting(pipingAssy, [dischX, dHdrY, 0], 0.085);
      g.add(pipingAssy);

      // FIT-101 digital inline flow meter (flanged) on the Pressurized Raw Feed Header riser
      const meterAssy = new THREE.Group();
      meterAssy.userData.inlineFor = ['pipe-02'];
      disc(meterAssy, [dischX, 1.44, 0], 'y', 0.14, 0.03, mats.castIronDark);
      disc(meterAssy, [dischX, 1.78, 0], 'y', 0.14, 0.03, mats.castIronDark);
      const meterBody = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 20), meterBodyMat);
      meterBody.position.set(dischX, 1.61, 0);
      meterAssy.add(meterBody);
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * Math.PI * 2;
        [1.44, 1.78].forEach((by) => {
          const bolt = mkMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6), mats.ss316Polished, false, false, false);
          bolt.position.set(dischX + Math.cos(a) * 0.115, by, Math.sin(a) * 0.115);
          meterAssy.add(bolt);
        });
      }
      const neck = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 10), meterBodyMat, false, false, false);
      neck.rotation.x = Math.PI / 2;
      neck.position.set(dischX, 1.61, 0.15);
      const head = mkMesh(new THREE.BoxGeometry(0.28, 0.2, 0.1), meterBodyMat);
      head.position.set(dischX, 1.61, 0.24);
      const headCap = mkMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8), blackMat, false, false, false);
      headCap.position.set(dischX + 0.1, 1.5, 0.24);
      meterAssy.add(neck, head, headCap);
      addLiveDisplay(meterAssy, { x: dischX, y: 1.62, z: 0.2905, w: 0.23, h: 0.15 }, (ctx, w, h, t) => {
        drawLcd(ctx, w, h, `${t.feedFlow.toFixed(1)}`, 'm³/h  FIT-101');
      });
      // PI-101 pressure gauge directly above the flow meter on the same header pipe
      pipeBetween(meterAssy, [dischX, 1.95, 0], [dischX, 1.95, 0.16], 0.018, mats.ss316Polished, false);
      addGauge(meterAssy, dischX, 1.95, 0.16, 0, 1.15);
      addPlate(meterAssy, 'PI-101', { x: dischX, y: 1.9, z: 0.075, w: 0.12, h: 0.045, fontScale: 0.62 });
      g.add(meterAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });
      addBollard(scene, -11.6, -4.6);

      markExplode(pipingAssy, 0.32, 0.4, 0, true);
      markExplode(meterAssy, 0.32, 0.9, 0.3, false);
    }

    // --- HELPER FOR DUAL CHEMICAL DOSING SKIDS (Stage 03 & Stage 06) — approved as-is ---
    function buildDosingSkid(mData, liquidHex1, liquidHex2) {
      const g = createMachineRoot(mData);

      const bund = mkMesh(new THREE.BoxGeometry(2.2, 0.24, 1.45), mats.skidDark);
      bund.position.y = 0.12;
      const bundRim = mkMesh(new THREE.BoxGeometry(2.24, 0.06, 1.49), mats.safetyYellow);
      bundRim.position.y = 0.24;
      g.add(bund, bundRim);

      const liqMat1 = matLib.liquid(liquidHex1, 0.78);
      const liqMat2 = matLib.liquid(liquidHex2, 0.78);

      [[-0.55, liqMat1], [0.55, liqMat2]].forEach(([tx, lMat], idx) => {
        const tank = mkMesh(new THREE.CylinderGeometry(0.38, 0.38, 1.15, 22), mats.chemTankTranslucent);
        tank.position.set(tx, 0.82, -0.12);
        const cap = mkMesh(new THREE.CylinderGeometry(0.4, 0.4, 0.06, 22), mats.skidDark);
        cap.position.set(tx, 1.42, -0.12);
        const fluid = mkMesh(new THREE.CylinderGeometry(0.35, 0.35, 0.85, 18), lMat, false, false, false);
        fluid.position.set(tx, 0.68, -0.12);
        fluid.userData.noCollide = true;
        fluid.userData.shown = true;

        const stand = mkMesh(new THREE.BoxGeometry(0.28, 0.55, 0.28), mats.ss316Polished);
        stand.position.set(tx, 0.52, 0.44);

        const meterAssy = new THREE.Group();
        const pumpBody = mkMesh(new THREE.BoxGeometry(0.2, 0.22, 0.24), mats.valveCyan);
        pumpBody.position.set(tx, 0.9, 0.44);
        const strokeHead = mkMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 12), mats.valveRed, false, false);
        strokeHead.rotation.x = Math.PI / 2;
        strokeHead.position.set(tx, 0.92, 0.59);
        animatedParts.push({ type: 'pulseZ', mesh: strokeHead, baseZ: 0.59, amp: 0.025, speed: 7 + idx * 2 });
        meterAssy.add(pumpBody, strokeHead);

        g.add(tank, cap, fluid, stand, meterAssy);

        // Suction lance out through the tank cap, over to the top of the metering pump
        pipeRun(g, [[tx, 1.45, -0.02], [tx, 1.56, -0.02], [tx, 1.56, 0.40], [tx, 1.01, 0.40]], 0.014, pvdfMat);
        // Inside the day tank: lance down to a foot valve with strainer, and a low-level float switch
        const lance = inner(new THREE.CylinderGeometry(0.014, 0.014, 1.06, 8), pvdfMat);
        lance.position.set(tx, 0.92, -0.02);
        const footValve = inner(new THREE.CylinderGeometry(0.032, 0.032, 0.07, 10), mats.castIronDark, 30);
        footValve.position.set(tx, 0.36, -0.02);
        const floatSw = inner(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 10), mats.valveRed);
        floatSw.position.set(tx + 0.12, 0.5, -0.12);
        const floatCable = inner(new THREE.CylinderGeometry(0.005, 0.005, 0.9, 4), blackMat);
        floatCable.position.set(tx + 0.12, 0.98, -0.12);
        g.add(lance, footValve, floatSw, floatCable);

        markExplode(tank, 0, 0.45, -0.25, false);
        markExplode(cap, 0, 0.88, -0.25, true);
        markExplode(meterAssy, 0, 0.32, 0.28, false);
      });

      // Discharge tubes from both pump heads to a common tee; the injection line (RO.PIPES) rises from it
      const dischargeAssy = new THREE.Group();
      [-0.55, 0.55].forEach((tx) => {
        pipeRun(dischargeAssy, [[tx, 0.92, 0.66], [tx, 0.92, 0.72], [0, 0.92, 0.72]], 0.018, pvdfMat);
        const check = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 10), pvdfMat, false, false, 30);
        check.rotation.z = Math.PI / 2;
        check.position.set(tx * 0.5, 0.92, 0.72);
        check.userData.fittingPart = true;
        dischargeAssy.add(check);
      });
      fitting(dischargeAssy, [0, 0.92, 0.72], 0.024, pvdfMat);
      g.add(dischargeAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });
    }

    // --- STAGE 03: PRE-CHLORINATION & COAGULANT DOSING (D-101/102) ---
    buildDosingSkid(machineById('pre-dosing'), 0xeab308, 0xd97706);

    /**
     * STAGES 04 & 05 — vertical media pressure vessels with a 5-valve automatic frontal manifold.
     * Manifold plane z = 1.45 (vessel front). Feed enters the left column at mid height (y 2.1)
     * and splits up (V1 inlet → top nozzle) and down (V3 backwash inlet → bottom nozzle).
     * V4 (top) and V5 (bottom) lead to the drain column; V2 is the service outlet.
     */
    function buildMediaFilterVessel(mData, shellMat, bedSpec) {
      const g = createMachineRoot(mData);

      const pad = mkMesh(new THREE.BoxGeometry(2.5, 0.16, 2.5), mats.skidDark);
      pad.position.y = 0.08;
      g.add(pad);

      for (let a = 0; a < 3; a++) {
        const ang = (a / 3) * Math.PI * 2 + Math.PI / 6;
        const leg = mkMesh(new THREE.BoxGeometry(0.18, 0.95, 0.18), mats.structuralSteel);
        leg.position.set(Math.cos(ang) * 0.88, 0.55, Math.sin(ang) * 0.88);
        g.add(leg);
      }

      const cyl = mkMesh(new THREE.CylinderGeometry(1.04, 1.04, 2.85, 28), shellMat);
      cyl.position.y = 2.25;
      const topDome = mkMesh(new THREE.SphereGeometry(1.04, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
      topDome.position.y = 3.67;
      topDome.scale.y = 0.58;
      const botDome = mkMesh(new THREE.SphereGeometry(1.04, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), shellMat);
      botDome.position.y = 0.83;
      botDome.scale.y = 0.55;
      const manhole = mkMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 18), mats.structuralSteel);
      manhole.position.set(0, 4.25, 0);
      const airRelease = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), mats.ss316Polished, false, false, false);
      airRelease.position.set(0.3, 4.24, 0.2);
      g.add(cyl, topDome, botDome, manhole, airRelease);

      // Media beds: each layer sits in its own explode group so backwash expansion and the
      // exploded view combine (the group explodes, the mesh inside rises and thickens)
      const bedEntries = [];
      bedSpec.layers.forEach((L) => {
        const holder = new THREE.Group();
        const bed = mkMesh(new THREE.CylinderGeometry(0.96, 0.96, L.h, 24), L.mat, false, false);
        bed.userData.noCollide = true;
        holder.add(bed);
        g.add(holder);
        markExplode(holder, 0, L.lift, 0, false);
        bedEntries.push({ mesh: bed, h: L.h, expands: L.expands });
      });
      mediaStacks.push({ y0: bedSpec.y0, beds: bedEntries });
      layoutMediaStack(mediaStacks[mediaStacks.length - 1], 0);

      // Underdrain: nozzle plate with 13 slotted strainer nozzles; filtered water collects below it
      const nozzlePlate = inner(new THREE.CylinderGeometry(0.97, 0.97, 0.03, 28), mats.ss316Polished, 30);
      nozzlePlate.position.y = 0.915;
      g.add(nozzlePlate);
      const strainerAt = [[0, 0]];
      for (let k = 0; k < 6; k++) strainerAt.push([Math.cos(k * Math.PI / 3) * 0.38, Math.sin(k * Math.PI / 3) * 0.38]);
      for (let k = 0; k < 6; k++) strainerAt.push([Math.cos(k * Math.PI / 3 + Math.PI / 6) * 0.72, Math.sin(k * Math.PI / 3 + Math.PI / 6) * 0.72]);
      strainerAt.forEach(([sx, sz]) => {
        const stem = inner(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 8), mats.strainerPP);
        stem.position.set(sx, 0.9, sz);
        const cap = inner(new THREE.CylinderGeometry(0.038, 0.038, 0.045, 12), mats.strainerPP, 30);
        cap.position.set(sx, 0.955, sz);
        g.add(stem, cap);
      });
      // Outlet collector: from the bottom nozzle down under the nozzle plate
      pipeRun(g, [[0, 1.25, 0.95], [0, 1.25, 0.55], [0, 0.86, 0.55], [0, 0.86, -0.55]], 0.04);
      // Top inlet distributor: hub fed by the top nozzle, three slotted arms spread the feed
      pipeBetween(g, [0, 3.2, 0.92], [0, 3.2, 0.08], 0.05);
      const distHub = inner(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 14), mats.ss316Polished, 30);
      distHub.position.set(0, 3.2, 0);
      g.add(distHub);
      [[0.8, 0], [-0.8, 0], [0, -0.8]].forEach(([ax, az2]) => {
        pipeBetween(g, [0, 3.2, 0], [ax, 3.2, az2], 0.03);
        for (let k = 1; k <= 3; k++) {
          const slot = inner(new THREE.BoxGeometry(ax ? 0.05 : 0.012, 0.012, ax ? 0.012 : 0.05), mats.eldmRubber);
          slot.position.set(ax * k / 4, 3.17, az2 * k / 4);
          g.add(slot);
        }
      });

      const Z = 1.45;
      const R = 0.072;
      const xL = -0.6;
      const xR = 0.6;
      const yTop = 3.2;
      const yBot = 1.25;
      const yIn = 2.1;
      const manifoldTree = new THREE.Group();
      // The drain line (pipe-13 / pipe-14) starts on this manifold and tees into its bottom header
      manifoldTree.userData.inlineFor = mData.id === 'mmf-vessel' ? ['pipe-13'] : ['pipe-14'];

      // Vessel nozzles (top and bottom) with shell flanges
      pipeBetween(manifoldTree, [0, yTop, 0.92], [0, yTop, Z], R);
      disc(manifoldTree, [0, yTop, 1.05], 'z', R * 2, 0.035);
      pipeBetween(manifoldTree, [0, yBot, 0.95], [0, yBot, Z], R);
      disc(manifoldTree, [0, yBot, 1.07], 'z', R * 2, 0.035);
      // Upper & lower headers, left feed column, tees and elbows
      pipeBetween(manifoldTree, [xL, yTop, Z], [xR, yTop, Z], R);
      pipeBetween(manifoldTree, [xL, yBot, Z], [xR, yBot, Z], R);
      pipeBetween(manifoldTree, [xL, yBot, Z], [xL, yTop, Z], R);
      [[xL, yTop], [xL, yBot], [0, yTop], [0, yBot], [xL, yIn], [xR, yTop], [xR, yBot]].forEach(([fx, fy]) => {
        fitting(manifoldTree, [fx, fy, Z], R);
      });
      // Service outlet: down from the bottom tee, then forward to the transfer line
      pipeRun(manifoldTree, [[0, yBot, Z], [0, 0.7, Z], [0, 0.7, Z + 0.4]], R);

      // Five automatic valves (box actuators): 2 open / 3 closed in service
      addAutoValve(manifoldTree, [xL, 2.68, Z], 'y', R, 'z', 'inlet');      // V1 inlet → top
      addAutoValve(manifoldTree, [xL, 1.62, Z], 'y', R, 'z', 'bwIn');       // V3 backwash inlet → bottom
      addAutoValve(manifoldTree, [0.32, yTop, Z], 'x', R, 'y', 'bwOut');    // V4 backwash outlet → drain
      addAutoValve(manifoldTree, [0.32, yBot, Z], 'x', R, 'y', 'rinse');    // V5 rinse → drain
      addAutoValve(manifoldTree, [0, 0.98, Z], 'y', R, 'z', 'outlet');      // V2 service outlet

      // Inlet and outlet pressure gauges (PDT pair)
      addGauge(manifoldTree, -0.3, yTop + R, Z, 0, 1.1);
      addGauge(manifoldTree, 0, 0.7 + R, Z + 0.25, 0, 1.1);
      g.add(manifoldTree);
      // Vessel nameplate on the shell, framed by the manifold headers
      addPlate(cyl, mData.tag, { x: 0, y: 0.32, z: 1.045, w: 0.46, h: 0.14, fontScale: 0.6 });

      // Floor drain behind the vessel that receives the backwash drain line
      addFloorDrain(g, 1.35, -1.55);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(cyl, 0, 0.55, -1.75, true);
      markExplode(topDome, 0, 1.95, 0, true);
      markExplode(manhole, 0, 2.25, 0, false);
      markExplode(manifoldTree, 0, 0, 0.58, true);
    }

    // --- STAGE 04: MULTIMEDIA QUARTZ SAND FILTER (MGF-101) ---
    // Bed stack bottom-up from the nozzle plate; the expanding layers lift apart during backwash
    buildMediaFilterVessel(machineById('mmf-vessel'), mats.mmfShell, {
      y0: 0.94,
      layers: [
        { h: 0.42, mat: mats.mediaGravel, expands: false, lift: 0.08 },
        { h: 0.40, mat: mats.mediaGarnet, expands: true, lift: 0.38 },
        { h: 0.64, mat: mats.mediaSand, expands: true, lift: 0.72 },
        { h: 0.60, mat: mats.mediaAnthracite, expands: true, lift: 1.12 }
      ]
    });

    // --- STAGE 05: ACTIVATED CARBON FILTER (ACF-101) ---
    buildMediaFilterVessel(machineById('acf-vessel'), mats.acfShell, {
      y0: 0.94,
      layers: [
        { h: 0.42, mat: mats.mediaGravel, expands: false, lift: 0.10 },
        { h: 1.65, mat: mats.mediaCarbon, expands: true, lift: 0.65 }
      ]
    });

    // --- STAGE 06: ANTISCALANT & SMBS DOSING SKID (D-103/104) ---
    buildDosingSkid(machineById('ro-dosing'), 0x06b6d4, 0xa855f7);

    // --- STAGE 07: 5 µm + 1 µm MICRON CARTRIDGE FILTERS IN SERIES (CF-101 / CF-102) ---
    {
      const mData = machineById('cartridge-filter');
      const g = createMachineRoot(mData);

      const skid = mkMesh(new THREE.BoxGeometry(2.75, 0.16, 1.4), mats.skidDark);
      skid.position.y = 0.08;
      g.add(skid);

      const xA = -0.68;
      const xB = 0.68;
      const a = buildCartridgeHousing('5 µm', 1);
      a.group.position.set(xA, 0.16, 0);
      const b = buildCartridgeHousing('1 µm', 1);
      b.group.position.set(xB, 0.16, 0);
      g.add(a.group, b.group);

      // Series jumper: CF-101 outlet (low, +X) → CF-102 inlet (high, −X)
      const jumper = new THREE.Group();
      const outA = [xA + 0.615, 0.16 + 0.85, 0];
      const inB = [xB - 0.615, 0.16 + 2.05, 0];
      pipeRun(jumper, [outA, [0, outA[1], 0], [0, inB[1], 0], inB], 0.075);
      addLeverValve(jumper, [0, 1.62, 0], 'y', 0.075);
      g.add(jumper);

      addPlate(g, 'CF-101', { x: xA, y: 2.06, z: 0.426, w: 0.3, h: 0.09, fontScale: 0.62 });
      addPlate(g, 'CF-102', { x: xB, y: 2.06, z: 0.426, w: 0.3, h: 0.09, fontScale: 0.62 });

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });
      markExplode(jumper, 0, 0.5, 0.45, false);
    }

    // --- STAGE 08: HIGH-PRESSURE VERTICAL MULTISTAGE PUMP SKID (HPP-101A/B) ---
    {
      const mData = machineById('hp-pump');
      const g = createMachineRoot(mData);

      const skid = mkMesh(new THREE.BoxGeometry(2.1, 0.20, 2.45), mats.skidBlue);
      skid.position.y = 0.10;
      g.add(skid);

      const PZ = [-0.58, 0.58];
      const skidTop = 0.2;
      PZ.forEach((pz, idx) => {
        const pump = buildVerticalMultistagePump(idx === 0);
        pump.group.position.set(0, skidTop, pz);
        g.add(pump.group);
        addPlate(pump.group, idx === 0 ? 'HPP-101A' : 'HPP-101B', { x: -0.156, y: 0.66, z: 0, w: 0.16, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      });

      const inY = skidTop + 0.17;    // 0.37 — base inlet ports
      const outY = skidTop + 1.15;   // 1.35 — pump-head discharge ports
      const sX = -0.75;              // suction header line (pipe-07 drops here)
      const dX = 0.62;               // discharge header line (pipe-08 rises here)

      // Bottom T-joint: the suction line splits into the base inlet of both pumps
      const suctionAssy = new THREE.Group();
      suctionAssy.userData.inlineFor = ['pipe-07'];
      pipeBetween(suctionAssy, [sX, inY, PZ[0]], [sX, inY, PZ[1]], 0.076);
      fitting(suctionAssy, [sX, inY, 0], 0.076);
      PZ.forEach((pz) => {
        fitting(suctionAssy, [sX, inY, pz], 0.076);
        pipeBetween(suctionAssy, [sX, inY, pz], [-0.375, inY, pz], 0.07);
        addLeverValve(suctionAssy, [-0.56, inY, pz], 'x', 0.07);
      });
      // Suction instruments on the incoming line: PG-101 + LPS-101 (before the pumps)
      const sInstY = 1.25;
      pipeBetween(suctionAssy, [sX, sInstY, 0], [sX - 0.24, sInstY, 0], 0.022);
      const sBlock = mkMesh(new THREE.BoxGeometry(0.06, 0.06, 0.42), mats.ss316Polished, false, false, 26);
      sBlock.position.set(sX - 0.26, sInstY, 0);
      suctionAssy.add(sBlock);
      addGauge(suctionAssy, sX - 0.26, sInstY + 0.03, 0.12, -Math.PI / 2, 1.1);
      addPressureSwitch(suctionAssy, sX - 0.26, sInstY + 0.03, -0.12, -Math.PI / 2, 'LPS');
      addPlate(suctionAssy, 'PG-101', { x: sX - 0.30, y: sInstY - 0.1, z: 0.12, w: 0.14, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      addPlate(suctionAssy, 'LPS-101', { x: sX - 0.30, y: sInstY - 0.1, z: -0.12, w: 0.14, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      g.add(suctionAssy);

      // Top T-joint: both discharges recombine into the HP feed line
      const dischargeAssy = new THREE.Group();
      dischargeAssy.userData.inlineFor = ['pipe-08'];
      PZ.forEach((pz) => {
        pipeBetween(dischargeAssy, [0.375, outY, pz], [dX, outY, pz], 0.07);
        addCheckValve(dischargeAssy, [0.5, outY, pz], 'x', 0.07);
        fitting(dischargeAssy, [dX, outY, pz], 0.074);
      });
      pipeBetween(dischargeAssy, [dX, outY, PZ[0]], [dX, outY, PZ[1]], 0.074);
      fitting(dischargeAssy, [dX, outY, 0], 0.074);
      // Discharge instruments on the HP line above the pumps: PG-102 + HPS-101 (after the pumps)
      const dInstY = 2.62;
      pipeBetween(dischargeAssy, [dX, dInstY, 0], [dX - 0.24, dInstY, 0], 0.022);
      const dBlock = mkMesh(new THREE.BoxGeometry(0.06, 0.06, 0.42), mats.ss316Polished, false, false, 26);
      dBlock.position.set(dX - 0.26, dInstY, 0);
      dischargeAssy.add(dBlock);
      addGauge(dischargeAssy, dX - 0.26, dInstY + 0.03, 0.12, -Math.PI / 2, 1.1);
      addPressureSwitch(dischargeAssy, dX - 0.26, dInstY + 0.03, -0.12, -Math.PI / 2, 'HPS');
      addPlate(dischargeAssy, 'PG-102', { x: dX - 0.30, y: dInstY - 0.1, z: 0.12, w: 0.14, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      addPlate(dischargeAssy, 'HPS-101', { x: dX - 0.30, y: dInstY - 0.1, z: -0.12, w: 0.14, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      g.add(dischargeAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });
      addBollard(scene, 11.7, 2.7);
      addBollard(scene, 11.7, -0.3);

      markExplode(suctionAssy, -0.5, 0, 0, true);
      markExplode(dischargeAssy, 0.5, 0.3, 0, true);
    }

    // Shared anti-telescoping device: a spoked disc (rim + hub + 6 spokes) extruded 20 mm
    const atdGeometry = (() => {
      const shape = new THREE.Shape();
      shape.absarc(0, 0, 0.178, 0, Math.PI * 2, false);
      const bore = new THREE.Path();
      bore.absarc(0, 0, 0.04, 0, Math.PI * 2, true);
      shape.holes.push(bore);
      for (let k = 0; k < 6; k++) {
        const a0 = k * Math.PI / 3 + 0.16;
        const a1 = (k + 1) * Math.PI / 3 - 0.16;
        const win = new THREE.Path();
        win.absarc(0, 0, 0.152, a0, a1, false);
        win.absarc(0, 0, 0.062, a1, a0, true);
        win.closePath();
        shape.holes.push(win);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false, curveSegments: 18 });
      geo.translate(0, 0, -0.01);
      return geo;
    })();

    // --- STAGE 09: 2-STAGE REVERSE OSMOSIS MEMBRANE ARRAY SKID (RO-101) ---
    {
      const mData = machineById('ro-skid');
      const g = createMachineRoot(mData);

      const base = mkMesh(new THREE.BoxGeometry(5.8, 0.20, 2.1), mats.skidBlue);
      base.position.y = 0.10;
      g.add(base);

      [-2.5, -0.85, 0.85, 2.5].forEach((fx) => {
        [-0.78, 0.78].forEach((fz) => {
          const post = mkMesh(new THREE.BoxGeometry(0.11, 2.55, 0.11), mats.skidBlue);
          post.position.set(fx, 1.45, fz);
          g.add(post);
        });
        [0.95, 1.72, 2.48].forEach((fy) => {
          const cross = mkMesh(new THREE.BoxGeometry(0.10, 0.10, 1.68), mats.skidBlue);
          cross.position.set(fx, fy, 0);
          g.add(cross);
        });
      });

      // 6 vessels (4 stage-1 + 2 stage-2) × 5 elements each = 30 membranes
      const vesselCoords = [
        [1.18, -0.44, 0], [1.18, 0.44, 0],
        [1.88, -0.44, 1], [1.88, 0.44, 1],
        [2.62, -0.44, 2], [2.62, 0.44, 2]
      ];
      vesselCoords.forEach(([vy, vz, tier]) => {
        const frp = mkMesh(new THREE.CylinderGeometry(0.21, 0.21, 5.35, 22), mats.roVesselFRP);
        frp.rotation.z = Math.PI / 2;
        frp.position.set(0, vy, vz);

        [-2.70, 2.70].forEach((ex) => {
          const cap = mkMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 20), mats.castIronDark);
          cap.rotation.z = Math.PI / 2;
          cap.position.set(ex, vy, vz);
          g.add(cap);
          markExplode(cap, ex < 0 ? -0.78 : 0.78, 0, 0, tier === 2);
        });

        [-2.5, -0.85, 0.85, 2.5].forEach((sx) => {
          const strap = mkMesh(new THREE.TorusGeometry(0.218, 0.015, 8, 20), mats.castIronDark, false, false, false);
          strap.rotation.y = Math.PI / 2;
          strap.position.set(sx, vy, vz);
          g.add(strap);
        });

        // Five 8040 elements: fibreglass-wrapped body whose end faces show the wound leaves,
        // an anti-telescoping device (ATD) on both ends and a brine seal at the feed (+X) end
        for (let m = -2.0; m <= 2.0; m += 1.0) {
          const elem = new THREE.Group();
          elem.position.set(m, vy, vz);
          const body = mkMesh(new THREE.CylinderGeometry(0.175, 0.175, 0.84, 18), [mats.elementWrap, mats.elementFace, mats.elementFace], false, false, false);
          body.rotation.z = Math.PI / 2;
          body.userData.noCollide = true;
          elem.add(body);
          [-0.43, 0.43].forEach((dx) => {
            const atd = inner(atdGeometry, mats.strainerPP);
            atd.rotation.y = Math.PI / 2;
            atd.position.x = dx - 0.01;
            elem.add(atd);
          });
          const seal = inner(new THREE.TorusGeometry(0.178, 0.011, 6, 22), mats.eldmRubber);
          seal.rotation.y = Math.PI / 2;
          seal.position.x = 0.36;
          elem.add(seal);
          g.add(elem);
          markExplode(elem, m * 0.18, 0, 0, false);
        }
        // Interconnectors join the element permeate tubes; a thrust ring backs the last element
        for (const ix of [-1.5, -0.5, 0.5, 1.5]) {
          const ic = inner(new THREE.CylinderGeometry(0.046, 0.046, 0.14, 12), mats.strainerPP, 30);
          ic.rotation.z = Math.PI / 2;
          ic.position.set(ix, vy, vz);
          g.add(ic);
          markExplode(ic, ix * 0.18, 0, 0, false);
        }
        const thrust = inner(new THREE.TorusGeometry(0.15, 0.022, 8, 22), mats.ss316Polished);
        thrust.rotation.y = Math.PI / 2;
        thrust.position.set(-2.53, vy, vz);
        g.add(thrust);
        const coreTube = mkMesh(new THREE.CylinderGeometry(0.038, 0.038, 5.2, 10), mats.uvGlow, false, false, false);
        coreTube.rotation.z = Math.PI / 2;
        coreTube.position.set(0, vy, vz);
        coreTube.userData.noCollide = true;

        g.add(frp, coreTube);
        markExplode(frp, 0, 0.55 + tier * 0.24, vz < 0 ? -0.55 : 0.55, tier === 2 && vz < 0);
      });

      /**
       * Array piping, built like an end-port 8" vessel skid:
       *  - each end cap has the permeate port on the centre line and the feed/concentrate port
       *    0.12 m below it;
       *  - +X end: HP feed manifold → 4 stage-1 feed ports; interstage riser → 2 stage-2 feed ports;
       *    the +X permeate ports are plugged;
       *  - −X end: stage-1 concentrate collector → interstage line back along the skid (between the
       *    vessel columns, under the top cross-bars); stage-2 concentrate header → brine outlet;
       *    permeate stubs from all 6 vessels → two permeate risers → top joiner → permeate outlet.
       * pipe-08 lands on the feed manifold, pipe-11 leaves the brine tee, pipe-09 leaves the
       * permeate joiner and pipe-12 (CIP) enters the bottom of the feed manifold.
       */
      const roPiping = new THREE.Group();
      roPiping.userData.inlineFor = ['pipe-08', 'pipe-09', 'pipe-11', 'pipe-12'];
      const capX = 2.76;
      const hdrX = 3.0;
      const permX = 3.2;
      const PORT_DY = -0.12;
      const RP = 0.045;
      const TIERS = [1.18, 1.88, 2.62];
      const ZS = [-0.44, 0.44];
      const yIS = 2.25;
      const yPermTop = 2.85;
      const permMat = mats.valveCyan;

      const portFlange = (x, y, z, sgn) => disc(roPiping, [x + 0.02 * sgn, y, z], 'x', RP * 2, 0.025);

      // +X: stage-1 feed from the HP feed manifold
      [TIERS[0], TIERS[1]].forEach((vy) => {
        const py = vy + PORT_DY;
        ZS.forEach((vz) => {
          pipeRun(roPiping, [[capX, py, vz], [hdrX, py, vz], [hdrX, py, 0]], RP);
          portFlange(capX, py, vz, 1);
        });
        fitting(roPiping, [hdrX, py, 0], 0.07);
      });
      pipeBetween(roPiping, [hdrX, TIERS[0] + PORT_DY, 0], [hdrX, TIERS[1] + PORT_DY, 0], 0.07);
      fitting(roPiping, [hdrX, 1.41, 0], 0.07); // pipe-08 tee
      // CIP supply valve under the feed manifold
      addLeverValve(roPiping, [hdrX, 0.66, 0], 'y', 0.055);
      addGauge(roPiping, hdrX + 0.12, 1.62, 0, Math.PI, 1.1);
      pipeBetween(roPiping, [hdrX, 1.62, 0], [hdrX + 0.12, 1.62, 0], 0.016, mats.ss316Polished, false);

      // −X: stage-1 concentrate collector, then the interstage line back to the +X end
      [TIERS[0], TIERS[1]].forEach((vy) => {
        const py = vy + PORT_DY;
        ZS.forEach((vz) => {
          pipeRun(roPiping, [[-capX, py, vz], [-hdrX, py, vz], [-hdrX, py, 0]], RP);
          portFlange(-capX, py, vz, -1);
        });
        fitting(roPiping, [-hdrX, py, 0], 0.06);
      });
      pipeRun(roPiping, [[-hdrX, TIERS[0] + PORT_DY, 0], [-hdrX, yIS, 0], [hdrX, yIS, 0], [hdrX, TIERS[2] + PORT_DY, 0]], 0.06);

      // +X: stage-2 feed from the interstage riser
      const py2 = TIERS[2] + PORT_DY;
      ZS.forEach((vz) => {
        pipeRun(roPiping, [[hdrX, py2, 0], [hdrX, py2, vz], [capX, py2, vz]], RP);
        portFlange(capX, py2, vz, 1);
      });
      fitting(roPiping, [hdrX, py2, 0], 0.06);

      // −X: stage-2 concentrate header (runs across between the two stage-2 vessels)
      ZS.forEach((vz) => {
        pipeBetween(roPiping, [-capX, py2, vz], [-hdrX, py2, vz], RP);
        portFlange(-capX, py2, vz, -1);
        fitting(roPiping, [-hdrX, py2, vz], RP);
      });
      pipeBetween(roPiping, [-hdrX, py2, ZS[0]], [-hdrX, py2, ZS[1]], 0.055);
      fitting(roPiping, [-hdrX, py2, 0], 0.06); // brine tee → pipe-11
      addGauge(roPiping, -hdrX, py2 + 0.055, -0.22, -Math.PI / 2, 1.0);

      // Permeate: −X centre ports of all six vessels; +X centre ports plugged
      TIERS.forEach((vy) => {
        ZS.forEach((vz) => {
          pipeBetween(roPiping, [-capX, vy, vz], [-permX, vy, vz], 0.03, permMat);
          disc(roPiping, [-capX - 0.015, vy, vz], 'x', 0.05, 0.02, permMat);
          fitting(roPiping, [-permX, vy, vz], 0.045, permMat);
          disc(roPiping, [capX + 0.012, vy, vz], 'x', 0.035, 0.024, mats.castIronDark);
        });
      });
      ZS.forEach((vz) => {
        pipeBetween(roPiping, [-permX, TIERS[0], vz], [-permX, yPermTop, vz], 0.045, permMat);
        fitting(roPiping, [-permX, yPermTop, vz], 0.045, permMat);
      });
      pipeBetween(roPiping, [-permX, yPermTop, ZS[0]], [-permX, yPermTop, ZS[1]], 0.05, permMat);
      fitting(roPiping, [-permX, yPermTop, 0], 0.05, permMat); // permeate outlet → pipe-09

      // FCV-101 motorized concentrate control valve on the brine line (pipe-11 runs along +Z here)
      const fcv = new THREE.Group();
      fcv.position.set(-3.45, py2, 0.85);
      const fcvBody = mkMesh(new THREE.SphereGeometry(0.1, 16, 12), mats.castIronDark, false, false, 30);
      fcvBody.scale.set(1, 0.9, 1.15);
      fcv.add(fcvBody);
      [-1, 1].forEach((sgn) => {
        const fl = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16), mats.castIronDark, false, false, 30);
        fl.rotation.x = Math.PI / 2;
        fl.position.z = 0.13 * sgn;
        fcv.add(fl);
      });
      [-0.06, 0.06].forEach((yx) => {
        const yoke = mkMesh(new THREE.BoxGeometry(0.02, 0.2, 0.02), mats.ss316Polished, false, false, false);
        yoke.position.set(yx, 0.17, 0);
        fcv.add(yoke);
      });
      const fcvAct = mkMesh(new THREE.BoxGeometry(0.22, 0.18, 0.2), mats.cabinetGrey, false, false, 26);
      fcvAct.position.y = 0.36;
      const fcvTop = mkMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 14), mats.valveRed, false, false, 30);
      fcvTop.position.y = 0.475;
      fcv.add(fcvAct, fcvTop);
      addPlate(fcv, 'FCV-101', { x: -0.1105, y: 0.36, z: 0, w: 0.16, h: 0.05, rotY: -Math.PI / 2, fontScale: 0.6 });
      roPiping.add(fcv);

      g.add(roPiping);

      // Enlarged front instrument panel: 4 tall rotameters + 5 gauges, clearly visible from the aisle
      const instAssy = new THREE.Group();
      const pZ = -1.06;
      const pX = -0.35;
      const board = mkMesh(new THREE.BoxGeometry(3.0, 1.9, 0.06), panelMat);
      board.position.set(pX, 1.5, pZ);
      instAssy.add(board);
      [-1.42, 1.42].forEach((lx) => {
        const leg = mkMesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), mats.skidBlue);
        leg.position.set(pX + lx, 0.35, pZ + 0.02);
        instAssy.add(leg);
      });
      const trim = mkMesh(new THREE.BoxGeometry(3.06, 0.06, 0.1), mats.skidBlue, false, false, 26);
      trim.position.set(pX, 2.47, pZ);
      instAssy.add(trim);
      const front = pZ - 0.035;
      addPlate(instAssy, 'RO-101 INSTRUMENT PANEL', { x: pX, y: 2.32, z: front - 0.001, w: 1.6, h: 0.14, rotY: Math.PI, fontScale: 0.55 });

      // Top row: 5 large pressure gauges (viewed from the aisle, so +X is on the viewer's left)
      const gaugeNames = ['FEED', 'S1 OUT', 'REJECT', 'PERM S1', 'PERM S2'];
      gaugeNames.forEach((nm, i) => {
        const gx = pX + 1.24 - i * 0.62;
        addGauge(instAssy, gx, 2.0 - 0.15 * 1.75, front - 0.02, Math.PI, 1.75);
        addPlate(instAssy, nm, { x: gx, y: 2.197, z: front - 0.001, w: 0.34, h: 0.062, rotY: Math.PI, fontScale: 0.58 });
      });

      // Bottom row: 4 tall rotameters with scales, floats and inlet/outlet blocks
      const rotaNames = ['PERM S1', 'PERM S2', 'REJECT', 'RECYCLE'];
      const floatHeights = [0.62, 0.55, 0.4, 0.3];
      rotaNames.forEach((nm, i) => {
        const rx = pX + 1.0 - i * 0.56;
        const scale = mkMesh(new THREE.BoxGeometry(0.2, 0.84, 0.01), mats.ss316Polished, false, false, 26);
        scale.position.set(rx, 1.24, front - 0.005);
        const tube = mkMesh(new THREE.CylinderGeometry(0.058, 0.045, 0.8, 16), mats.chemTankTranslucent, false, false, 30);
        tube.position.set(rx, 1.24, front - 0.09);
        const topBlk = mkMesh(new THREE.BoxGeometry(0.15, 0.08, 0.15), mats.ss316Polished, false, false, 26);
        topBlk.position.set(rx, 1.68, front - 0.09);
        const botBlk = mkMesh(new THREE.BoxGeometry(0.15, 0.08, 0.15), mats.ss316Polished, false, false, 26);
        botBlk.position.set(rx, 0.8, front - 0.09);
        const flt = mkMesh(new THREE.CylinderGeometry(0.035, 0.02, 0.06, 12), mats.valveRed, false, false, false);
        flt.position.set(rx, 0.88 + floatHeights[i] * 0.72, front - 0.09);
        instAssy.add(scale, tube, topBlk, botBlk, flt);
        for (let t = 0; t < 8; t++) {
          const tick = mkMesh(new THREE.BoxGeometry(t % 2 ? 0.05 : 0.08, 0.006, 0.004), blackMat, false, false, false);
          tick.position.set(rx + 0.065, 0.9 + t * 0.1, front - 0.012);
          instAssy.add(tick);
        }
        addPlate(instAssy, nm, { x: rx, y: 0.68, z: front - 0.001, w: 0.36, h: 0.08, rotY: Math.PI, fontScale: 0.55 });
      });

      // AE-101 permeate conductivity transmitter with live readout
      const aeX = pX - 1.2;
      const conductivity = mkMesh(new THREE.BoxGeometry(0.42, 0.28, 0.07), meterBodyMat);
      conductivity.position.set(aeX, 1.28, front - 0.035);
      instAssy.add(conductivity);
      addLiveDisplay(instAssy, { x: aeX, y: 1.28, z: front - 0.0705, w: 0.36, h: 0.2, rotY: Math.PI }, (ctx, w, h, t) => {
        drawLcd(ctx, w, h, `${t.permeateTDS} ppm`, 'AE-101 PERMEATE');
      });
      g.add(instAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(instAssy, 0, 0, -0.55, true);
    }

    // --- STAGE 10: CENTRAL PLC / SCADA CONTROL CABINET (PLC-101) — on the side of the RO skid ---
    {
      const mData = machineById('plc-panel');
      const g = createMachineRoot(mData);

      const plinth = mkMesh(new THREE.BoxGeometry(1.68, 0.14, 0.68), mats.skidDark);
      plinth.position.y = 0.07;
      const body = mkMesh(new THREE.BoxGeometry(1.64, 1.96, 0.64), mats.cabinetShell);
      body.position.y = 1.12;

      // Panel interior (seen in X-ray): galvanised back plate, DIN rails, PLC rack, VFD,
      // breakers and contactors, terminal strip, slotted wiring ducts
      const panel = new THREE.Group();
      const backPlate = inner(new THREE.BoxGeometry(1.48, 1.78, 0.02), mats.structuralSteel, 26);
      backPlate.position.set(0, 1.12, 0.27);
      panel.add(backPlate);
      [1.78, 1.36, 0.94].forEach((ry) => {
        const rail = inner(new THREE.BoxGeometry(1.36, 0.035, 0.012), mats.ss316Polished);
        rail.position.set(0, ry, 0.255);
        panel.add(rail);
      });
      [[1.57, 'h'], [1.15, 'h'], [0.73, 'h']].forEach(([dy]) => {
        const duct = inner(new THREE.BoxGeometry(1.36, 0.07, 0.07), mats.ductGrey, 26);
        duct.position.set(0, dy, 0.225);
        panel.add(duct);
      });
      [-0.7, 0.7].forEach((dx) => {
        const duct = inner(new THREE.BoxGeometry(0.07, 1.6, 0.07), mats.ductGrey, 26);
        duct.position.set(dx, 1.12, 0.225);
        panel.add(duct);
      });
      const psu = inner(new THREE.BoxGeometry(0.14, 0.17, 0.1), mats.cabinetGrey, 26);
      psu.position.set(-0.56, 1.78, 0.2);
      const cpu = inner(new THREE.BoxGeometry(0.12, 0.17, 0.12), mats.plcModule, 26);
      cpu.position.set(-0.4, 1.78, 0.19);
      panel.add(psu, cpu);
      for (let k = 0; k < 6; k++) {
        const io = inner(new THREE.BoxGeometry(0.045, 0.17, 0.12), k % 2 ? mats.plcModule : mats.pcbGreen, 26);
        io.position.set(-0.31 + k * 0.05, 1.78, 0.19);
        panel.add(io);
      }
      const vfd = inner(new THREE.BoxGeometry(0.3, 0.46, 0.18), mats.plcModule, 26);
      vfd.position.set(0.42, 1.62, 0.17);
      const vfdFins = inner(new THREE.BoxGeometry(0.26, 0.42, 0.04), mats.lamination, 26);
      vfdFins.position.set(0.42, 1.62, 0.25);
      panel.add(vfd, vfdFins);
      for (let k = 0; k < 10; k++) {
        const mcb = inner(new THREE.BoxGeometry(0.034, 0.09, 0.07), mats.cabinetGrey, 26);
        mcb.position.set(-0.6 + k * 0.038, 1.36, 0.215);
        panel.add(mcb);
      }
      for (let k = 0; k < 3; k++) {
        const contactor = inner(new THREE.BoxGeometry(0.07, 0.1, 0.1), mats.plcModule, 26);
        contactor.position.set(0.02 + k * 0.09, 1.36, 0.2);
        panel.add(contactor);
      }
      const terminals = inner(new THREE.BoxGeometry(1.1, 0.07, 0.05), mats.terminalBlock, 26);
      terminals.position.set(0, 0.94, 0.225);
      panel.add(terminals);
      g.add(panel);
      const seam = mkMesh(new THREE.BoxGeometry(0.01, 1.9, 0.005), blackMat, false, false, false);
      seam.position.set(0.14, 1.12, -0.323);
      g.add(plinth, body, seam);

      const doorAssy = new THREE.Group();
      const bezel = mkMesh(new THREE.BoxGeometry(0.84, 0.54, 0.04), mats.castIronDark);
      bezel.position.set(-0.26, 1.46, -0.33);
      const screen = mkMesh(new THREE.PlaneGeometry(0.76, 0.47), mats.hmiScreen, false, false, false);
      screen.position.set(-0.26, 1.46, -0.352);
      screen.rotation.y = Math.PI;
      const estopBase = mkMesh(new THREE.BoxGeometry(0.11, 0.11, 0.04), mats.safetyYellow, false, false);
      estopBase.position.set(0.45, 1.38, -0.33);
      const estopBtn = mkMesh(new THREE.CylinderGeometry(0.038, 0.032, 0.05, 14), mats.valveRed, false, false);
      estopBtn.rotation.x = Math.PI / 2;
      estopBtn.position.set(0.45, 1.38, -0.36);
      [0.06, 0.22].forEach((hx) => {
        const handle = mkMesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), blackMat, false, false, false);
        handle.position.set(hx, 1.12, -0.34);
        doorAssy.add(handle);
      });
      doorAssy.add(bezel, screen, estopBase, estopBtn);
      addPlate(doorAssy, 'PLC-101', { x: 0.45, y: 1.78, z: -0.351, w: 0.3, h: 0.09, rotY: Math.PI, fontScale: 0.6 });
      g.add(doorAssy);

      const beaconAssy = new THREE.Group();
      const pole = mkMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 10), mats.ss316Polished, false, false, false);
      pole.position.set(0.58, 2.22, 0);
      const beaconMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.9 });
      const greenBeacon = mkMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.10, 14), beaconMat, false, false, false);
      greenBeacon.position.set(0.58, 2.38, 0);
      animatedParts.push({ type: 'beacon', mesh: greenBeacon });
      beaconAssy.add(pole, greenBeacon);
      g.add(beaconAssy);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(doorAssy, 0, 0, -0.36, true);
      markExplode(beaconAssy, 0, 0.36, 0, false);
    }

    // --- STAGE 11: CLEAN-IN-PLACE (CIP) SKID (CIP-101) ---
    {
      const mData = machineById('cip-skid');
      const g = createMachineRoot(mData);

      const skid = mkMesh(new THREE.BoxGeometry(2.55, 0.16, 1.7), mats.skidDark);
      skid.position.y = 0.08;
      g.add(skid);

      const tank = mkMesh(new THREE.CylinderGeometry(0.62, 0.58, 1.55, 24), mats.cipTankShell);
      tank.position.set(-0.6, 1.18, 0);
      const tankLid = mkMesh(new THREE.CylinderGeometry(0.64, 0.64, 0.05, 24), mats.skidDark, false, false, 30);
      tankLid.position.set(-0.6, 1.98, 0);
      const heater = mkMesh(new THREE.BoxGeometry(0.18, 0.14, 0.18), mats.cabinetGrey);
      heater.position.set(-0.85, 2.07, 0.15);
      // Immersion heater U-tube, temperature probe and return dip pipe inside the translucent tank
      [-0.9, -0.8].forEach((hx) => {
        const leg = inner(new THREE.CylinderGeometry(0.014, 0.014, 1.3, 8), mats.copperWinding);
        leg.position.set(hx, 1.32, 0.15);
        g.add(leg);
      });
      const uBend = inner(new THREE.TorusGeometry(0.05, 0.014, 6, 12, Math.PI), mats.copperWinding);
      uBend.rotation.z = Math.PI;
      uBend.position.set(-0.85, 0.67, 0.15);
      const probe = inner(new THREE.CylinderGeometry(0.01, 0.01, 1.0, 6), mats.ss316Polished);
      probe.position.set(-0.4, 1.48, -0.2);
      const dip = inner(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 10), mats.ss316Polished);
      dip.position.set(-0.55, 1.42, -0.3);
      g.add(uBend, probe, dip);
      const cipLiqMat = matLib.liquid(0x2ca579, 0.78);
      const cipLiquid = mkMesh(new THREE.CylinderGeometry(0.55, 0.52, 1.1, 20), cipLiqMat, false, false, false);
      cipLiquid.position.set(-0.6, 0.96, 0);
      cipLiquid.userData.noCollide = true;
      cipLiquid.userData.shown = true;
      g.add(tank, tankLid, heater, cipLiquid);

      // Horizontal end-suction CIP pump — same family as P-101A/B, suction facing the tank
      const s = 0.75;
      const pump = buildEndSuctionPump(s, false);
      const px = 0.45;
      const pz = -0.35;
      pump.group.position.set(px, 0.16, pz);
      pump.group.rotation.y = Math.PI;
      g.add(pump.group);
      const pAxisY = 0.16 + 0.42 * s;
      const pSuctionX = px - 0.605 * s;
      const pDischX = px - 0.38 * s;
      const pDischY = 0.16 + 0.865 * s;

      // Compact CIP cartridge housing (Stage-07 design, scaled down)
      const hs = 0.55;
      const hx = 0.8;
      const hz = 0.35;
      const housing = buildCartridgeHousing('5 µm', hs);
      housing.group.position.set(hx, 0.16, hz);
      g.add(housing.group);
      const hInY = 0.16 + 2.05 * hs;

      const loop = new THREE.Group();
      const tankWallX = -0.6 + Math.sqrt(0.58 * 0.58 - pz * pz);
      pipeBetween(loop, [tankWallX, pAxisY, pz], [pSuctionX, pAxisY, pz], 0.06);
      pipeRun(loop, [[pDischX, pDischY, pz], [pDischX, hInY, pz], [pDischX, hInY, hz], [hx - 0.615 * hs, hInY, hz]], 0.055);
      addLeverValve(loop, [pDischX, 1.05, pz], 'y', 0.055);
      g.add(loop);

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(tank, 0, 0.85, 0, true);
      markExplode(tankLid, 0, 1.25, 0, false);
      markExplode(heater, 0, 1.45, 0, false);
      markExplode(pump.group, 0.2, 0.15, -0.3, false);
      markExplode(housing.group, 0.25, 0.1, 0.3, true);
    }

    // --- STAGE 12A: pH TRIM & EXTENDED UV STERILIZER (UV-101) ---
    {
      const mData = machineById('post-treatment');
      const g = createMachineRoot(mData);

      const skid = mkMesh(new THREE.BoxGeometry(2.8, 0.16, 1.55), mats.skidDark);
      skid.position.y = 0.08;
      g.add(skid);

      // Small NaOH pH-trim day tank with metering pump at the back
      const naohTank = mkMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.82, 18), mats.chemTankTranslucent);
      naohTank.position.set(0.95, 0.58, -0.5);
      const doser = mkMesh(new THREE.BoxGeometry(0.16, 0.18, 0.18), mats.valveCyan);
      doser.position.set(0.55, 0.3, -0.5);
      g.add(naohTank, doser);

      // UV chamber extended across the space the removed post-UV tank used to occupy
      const uvX0 = -1.25;
      const uvX1 = 1.15;
      const uvLen = uvX1 - uvX0;
      const uvCX = (uvX0 + uvX1) / 2;
      const uvY = 1.18;
      [-1.0, -0.05, 0.9].forEach((sx) => {
        const stand = mkMesh(new THREE.BoxGeometry(0.12, 0.95, 0.36), mats.structuralSteel);
        stand.position.set(sx, 0.63, 0);
        const saddle = mkMesh(new THREE.BoxGeometry(0.16, 0.06, 0.4), mats.structuralSteel, false, false, 26);
        saddle.position.set(sx, 1.0, 0);
        g.add(stand, saddle);
      });

      const uvAssy = new THREE.Group();
      const uvTube = mkMesh(new THREE.CylinderGeometry(0.17, 0.17, uvLen, 24), mats.ss316Shell);
      uvTube.rotation.z = Math.PI / 2;
      uvTube.position.set(uvCX, uvY, 0);
      uvAssy.add(uvTube);
      [uvX0, uvX1].forEach((ex) => {
        disc(uvAssy, [ex, uvY, 0], 'x', 0.22, 0.05);
      });
      [-0.6, 0.2].forEach((bx) => {
        const band = mkMesh(new THREE.TorusGeometry(0.172, 0.01, 6, 24), mats.ss316Polished, false, false, false);
        band.rotation.y = Math.PI / 2;
        band.position.set(bx, uvY, 0);
        uvAssy.add(band);
      });
      // Inlet nozzle on top near the east end (pipe-09 drops into it), outlet nozzle on top at the west end
      pipeBetween(uvAssy, [0.95, uvY + 0.17, 0], [0.95, 1.5, 0], 0.07);
      disc(uvAssy, [0.95, 1.46, 0], 'y', 0.12, 0.03);
      pipeBetween(uvAssy, [-1.05, uvY + 0.17, 0], [-1.05, 1.5, 0], 0.07);
      disc(uvAssy, [-1.05, 1.46, 0], 'y', 0.12, 0.03);
      // UV intensity sensor looking into the chamber from the aisle side
      const sensorBoss = mkMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 12), mats.ss316Polished, false, false, 30);
      sensorBoss.rotation.x = Math.PI / 2;
      sensorBoss.position.set(0.1, uvY, -0.2);
      const sensorHead = mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12), mats.plcModule, false, false, 30);
      sensorHead.rotation.x = Math.PI / 2;
      sensorHead.position.set(0.1, uvY, -0.28);
      uvAssy.add(sensorBoss, sensorHead);

      // Four low-pressure amalgam lamps, each in a quartz sleeve sealed by compression nuts
      const lampOffsets = [0, 1, 2, 3].map((k) => [Math.cos(Math.PI / 4 + k * Math.PI / 2) * 0.085, Math.sin(Math.PI / 4 + k * Math.PI / 2) * 0.085]);
      let firstLamp = null;
      lampOffsets.forEach(([dy, dz]) => {
        const sleeve = inner(new THREE.CylinderGeometry(0.03, 0.03, uvLen + 0.12, 14), mats.quartz);
        sleeve.rotation.z = Math.PI / 2;
        sleeve.position.set(uvCX, uvY + dy, dz);
        const lamp = inner(new THREE.CylinderGeometry(0.014, 0.014, uvLen - 0.06, 10), mats.uvLamp);
        lamp.rotation.z = Math.PI / 2;
        lamp.position.copy(sleeve.position);
        uvAssy.add(sleeve, lamp);
        if (!firstLamp) firstLamp = lamp;
        [uvX0 - 0.05, uvX1 + 0.05].forEach((nx) => {
          const nut = mkMesh(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 6), mats.ss316Polished, false, false, 30);
          nut.rotation.z = Math.PI / 2;
          nut.position.set(nx, uvY + dy, dz);
          uvAssy.add(nut);
        });
      });
      animatedParts.push({ type: 'uvGlow', mesh: firstLamp });
      // Wiper plate rides along the sleeves on a drive rod to keep the quartz clear
      const wiper = inner(new THREE.CylinderGeometry(0.155, 0.155, 0.02, 22), mats.ss316Polished, 30);
      wiper.rotation.z = Math.PI / 2;
      wiper.position.set(-0.25, uvY, 0);
      const wiperRod = inner(new THREE.CylinderGeometry(0.008, 0.008, uvLen, 6), mats.ss316Polished);
      wiperRod.rotation.z = Math.PI / 2;
      wiperRod.position.set(uvCX, uvY, 0);
      uvAssy.add(wiper, wiperRod);
      g.add(uvAssy);

      const ballast = mkMesh(new THREE.BoxGeometry(0.5, 0.55, 0.24), mats.cabinetGrey);
      ballast.position.set(-0.4, 1.72, 0.36);
      const ballastPole = mkMesh(new THREE.BoxGeometry(0.06, 1.3, 0.06), mats.structuralSteel);
      ballastPole.position.set(-0.4, 0.8, 0.5);
      g.add(ballast, ballastPole);
      addPlate(ballast, 'UV-101', { x: 0, y: 0.12, z: 0.121, w: 0.3, h: 0.09, fontScale: 0.6 });

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(uvAssy, 0, 0.55, 0, true);
      markExplode(ballast, 0, 0.85, 0.25, false);
      markExplode(naohTank, 0, 0.32, -0.25, false);
    }

    // --- STAGE 12B: OZONATOR + OXYGEN CONCENTRATOR + TK-102 RECIRCULATION LOOP (OZ-101) ---
    {
      const mData = machineById('ozone-skid');
      const g = createMachineRoot(mData);

      const skid = mkMesh(new THREE.BoxGeometry(2.6, 0.12, 1.5), mats.skidDark);
      skid.position.y = 0.06;
      g.add(skid);

      // Oxygen concentrator cabinet (right) — front faces the aisle (−Z)
      const o2 = new THREE.Group();
      const o2Body = mkMesh(new THREE.BoxGeometry(0.5, 0.95, 0.45), mats.o2Shell);
      o2Body.position.set(0.8, 0.12 + 0.03 + 0.475, 0.15);
      const o2Top = mkMesh(new THREE.BoxGeometry(0.52, 0.04, 0.47), mats.cabinetGrey, false, false, 26);
      o2Top.position.set(0.8, 1.12, 0.15);
      o2.add(o2Body, o2Top);
      // PSA internals: two zeolite sieve columns, oil-free compressor, product tank, valve block, fan
      [0.68, 0.8].forEach((cx) => {
        const column = inner(new THREE.CylinderGeometry(0.045, 0.045, 0.6, 14), mats.sieveBed, 30);
        column.position.set(cx, 0.75, 0.28);
        o2.add(column);
      });
      const compressor = inner(new THREE.BoxGeometry(0.2, 0.14, 0.16), mats.motorBlue, 26);
      compressor.position.set(0.8, 0.3, 0.12);
      const compHead = inner(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), mats.castIronDark, 30);
      compHead.position.set(0.8, 0.41, 0.12);
      const productTank = inner(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 12), mats.ss316Polished, 30);
      productTank.position.set(0.95, 0.72, 0.2);
      const valveBlock = inner(new THREE.BoxGeometry(0.12, 0.05, 0.06), mats.valveRed, 26);
      valveBlock.position.set(0.74, 1.08, 0.28);
      const o2Fan = inner(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 12), mats.castIronDark, 30);
      o2Fan.rotation.x = Math.PI / 2;
      o2Fan.position.set(0.66, 0.3, 0.36);
      o2.add(compressor, compHead, productTank, valveBlock, o2Fan);
      [[0.6, -0.02], [1.0, -0.02], [0.6, 0.32], [1.0, 0.32]].forEach(([cx, cz]) => {
        const castor = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), blackMat, false, false, false);
        castor.rotation.x = Math.PI / 2;
        castor.position.set(cx, 0.135, cz);
        o2.add(castor);
      });
      for (let v = 0; v < 5; v++) {
        const louver = mkMesh(new THREE.BoxGeometry(0.36, 0.012, 0.01), blackMat, false, false, false);
        louver.position.set(0.8, 0.32 + v * 0.05, -0.0755);
        o2.add(louver);
      }
      const o2Flow = mkMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 10), mats.chemTankTranslucent, false, false, 30);
      o2Flow.position.set(0.68, 0.86, -0.1);
      const o2Knob = mkMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12), blackMat, false, false, false);
      o2Knob.rotation.x = Math.PI / 2;
      o2Knob.position.set(0.92, 0.86, -0.09);
      o2.add(o2Flow, o2Knob);
      addPlate(o2, 'O₂ CONCENTRATOR', { x: 0.8, y: 1.0, z: -0.0765, w: 0.42, h: 0.07, rotY: Math.PI, fontScale: 0.55 });
      g.add(o2);

      // Ozonator cabinet (left of the concentrator)
      const oz = new THREE.Group();
      const ozBody = mkMesh(new THREE.BoxGeometry(0.6, 1.15, 0.5), mats.ozonatorShell);
      ozBody.position.set(0.05, 0.12 + 0.575, 0.15);
      const ozBand = mkMesh(new THREE.BoxGeometry(0.61, 0.12, 0.51), ozonatorBandMat, false, false, 26);
      ozBand.position.set(0.05, 1.2, 0.15);
      oz.add(ozBody, ozBand);
      // Corona-discharge internals: stacked ozone cells, high-voltage transformer, control PCB, cooling fan
      for (let k = 0; k < 4; k++) {
        const cell = inner(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 14), mats.ss316Polished, 30);
        cell.rotation.z = Math.PI / 2;
        cell.position.set(0.05, 0.56 + k * 0.09, 0.28);
        const electrode = inner(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8), mats.quartz);
        electrode.rotation.z = Math.PI / 2;
        electrode.position.copy(cell.position);
        oz.add(cell, electrode);
      }
      const hvCore = inner(new THREE.BoxGeometry(0.14, 0.14, 0.12), mats.lamination, 26);
      hvCore.position.set(-0.12, 0.3, 0.2);
      const hvCoil = inner(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 14), mats.copperWinding, 30);
      hvCoil.rotation.x = Math.PI / 2;
      hvCoil.position.set(-0.12, 0.3, 0.1);
      const pcb = inner(new THREE.BoxGeometry(0.24, 0.16, 0.01), mats.pcbGreen, 26);
      pcb.position.set(0.12, 0.32, 0.03);
      const ozFan = inner(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 12), mats.castIronDark, 30);
      ozFan.rotation.z = Math.PI / 2;
      ozFan.position.set(0.33, 0.9, 0.2);
      oz.add(hvCore, hvCoil, pcb, ozFan);
      const ozRota = mkMesh(new THREE.CylinderGeometry(0.03, 0.025, 0.24, 12), mats.chemTankTranslucent, false, false, 30);
      ozRota.position.set(-0.15, 0.8, -0.13);
      const ozRotaFloat = mkMesh(new THREE.CylinderGeometry(0.018, 0.012, 0.03, 10), mats.valveRed, false, false, false);
      ozRotaFloat.position.set(-0.15, 0.82, -0.13);
      oz.add(ozRota, ozRotaFloat);
      addGauge(oz, 0.18, 0.62, -0.1, Math.PI, 0.8);
      [[0.2, 0x16a34a], [0.28, 0xd97706]].forEach(([lx, col]) => {
        const lampMat = new THREE.MeshBasicMaterial({ color: col });
        const lamp = mkMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 10), lampMat, false, false, false);
        lamp.rotation.x = Math.PI / 2;
        lamp.position.set(lx, 0.5, -0.105);
        oz.add(lamp);
      });
      addPlate(oz, 'OZONATOR', { x: 0.05, y: 1.2, z: -0.1065, w: 0.44, h: 0.09, rotY: Math.PI, bg: '#4338ca', fg: '#ffffff', border: '#ffffff', fontScale: 0.6 });
      addLiveDisplay(oz, { x: 0.05, y: 1.02, z: -0.1015, w: 0.3, h: 0.14, rotY: Math.PI }, (ctx, w, h, t) => {
        drawLcd(ctx, w, h, t.permeateFlow > 0 ? '20 g/h' : 'STBY', 'O₃ OUTPUT', '#c7b8ff');
      });
      g.add(oz);

      // O₂ hose concentrator → ozonator, and ozone outlet port on the ozonator's west side
      pipeBetween(g, [0.55, 0.9, 0.15], [0.35, 0.9, 0.15], 0.016, blackMat, false);
      pipeBetween(g, [-0.25, 0.9, 0.15], [-0.27, 0.9, 0.15], 0.03, pvdfMat);

      // Recirculation pump (Stage-02 style), suction facing TK-102 to the west
      const s = 0.75;
      const pump = buildEndSuctionPump(s, true);
      const pumpX = -0.6275;
      const pumpZ = -0.35;
      pump.group.position.set(pumpX, 0.12, pumpZ);
      pump.group.rotation.y = Math.PI;
      g.add(pump.group);

      // Venturi injector on the return riser with side gas port (pipe-17 lands on it)
      const dischX = pumpX - 0.38 * s;
      const venturi = new THREE.Group();
      venturi.position.set(dischX, 1.6, pumpZ);
      const vBody = mkMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), pvdfMat);
      const vConeTop = mkMesh(new THREE.CylinderGeometry(0.045, 0.06, 0.1, 16), pvdfMat, false, false, 30);
      vConeTop.position.y = 0.11;
      const vConeBot = mkMesh(new THREE.CylinderGeometry(0.06, 0.045, 0.1, 16), pvdfMat, false, false, 30);
      vConeBot.position.y = -0.11;
      const vPort = mkMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 10), pvdfMat, false, false, false);
      vPort.rotation.z = Math.PI / 2;
      vPort.position.x = 0.09;
      const vCheck = mkMesh(new THREE.BoxGeometry(0.04, 0.05, 0.05), mats.valveRed, false, false, 26);
      vCheck.position.x = 0.115;
      venturi.add(vBody, vConeTop, vConeBot, vPort, vCheck);
      venturi.userData.inlineFor = ['pipe-16', 'pipe-17'];
      g.add(venturi);
      addPlate(g, 'VENTURI', { x: dischX, y: 1.82, z: pumpZ - 0.062, w: 0.2, h: 0.05, rotY: Math.PI, fontScale: 0.6 });

      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(o2, 0.35, 0.2, 0.15, true);
      markExplode(oz, 0, 0.45, 0.25, true);
      markExplode(pump.group, -0.2, 0.25, -0.35, false);
      markExplode(venturi, 0, 0.35, -0.3, false);
    }

    // --- STAGE 13: TREATED WATER STORAGE TANK & BOOSTER (TK-102) ---
    const TANK_R = 1.95;
    const TANK_SHELL_H = 4.9;
    const TANK_SHELL_Y = 0.2 + TANK_SHELL_H / 2; // 2.65
    {
      const mData = machineById('permeate-tank');
      const g = createMachineRoot(mData);

      const pad = mkMesh(new THREE.CylinderGeometry(2.15, 2.2, 0.20, 28), mats.structuralSteel);
      pad.position.y = 0.10;
      const shell = mkMesh(new THREE.CylinderGeometry(TANK_R, TANK_R, TANK_SHELL_H, 32), mats.permeateTankShell);
      shell.position.y = TANK_SHELL_Y;

      const roofAssy = new THREE.Group();
      const dome = mkMesh(new THREE.SphereGeometry(TANK_R, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.35), mats.permeateTankShell);
      dome.position.y = 4.28;
      dome.scale.y = 0.44;
      const breather = mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.52, 16), mats.ss316Polished);
      breather.position.set(0, 5.36, 0);
      const band = mkMesh(new THREE.CylinderGeometry(TANK_R + 0.02, TANK_R + 0.02, 0.28, 32), mats.valveCyan);
      band.position.y = 4.25;
      roofAssy.add(dome, breather, band);

      const pureWater = mkMesh(new THREE.CylinderGeometry(1.85, 1.85, 4.05, 24), mats.waterPure, false, false, false);
      pureWater.position.y = 2.25;
      pureWater.userData.noCollide = true;
      animatedParts.push({ type: 'liquid', mesh: pureWater, baseY: 2.25, amp: 0.035, speed: 1.2 });

      // Internals (X-ray): inlet down-pipe (no splashing, no air pick-up), ozone return diffuser,
      // vortex breaker over the booster suction, ultrasonic level transmitter LIT-102 in the roof
      const tk2Inner = new THREE.Group();
      const inStub = inner(new THREE.CylinderGeometry(0.07, 0.07, 0.45, 12), mats.ss316Polished, 30);
      inStub.rotation.z = Math.PI / 2;
      inStub.position.set(1.72, 4.45, 0);
      const inDrop = inner(new THREE.CylinderGeometry(0.07, 0.07, 3.85, 12), mats.ss316Polished, 30);
      inDrop.position.set(1.5, 2.55, 0);
      const ozDiffuser = inner(new THREE.TorusGeometry(0.25, 0.035, 8, 20), ozonatorBandMat);
      ozDiffuser.rotation.x = Math.PI / 2;
      ozDiffuser.position.set(1.0, 0.6, 1.35);
      const ozDrop = inner(new THREE.CylinderGeometry(0.045, 0.045, 2.3, 10), mats.ss316Polished, 30);
      ozDrop.position.set(1.0, 1.75, 1.35);
      const ozStub = inner(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 10), mats.ss316Polished, 30);
      ozStub.rotation.z = Math.PI / 2;
      ozStub.position.set(1.2, 2.9, 1.35);
      const vb2 = inner(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 18), mats.ss316Polished, 30);
      vb2.position.set(0.8, 0.3, -1.4);
      const lit = inner(new THREE.CylinderGeometry(0.08, 0.08, 0.16, 12), mats.plcModule, 30);
      lit.position.set(-0.8, 5.2, 0.6);
      tk2Inner.add(inStub, inDrop, ozDiffuser, ozDrop, ozStub, vb2, lit);
      g.add(tk2Inner);

      // Distribution booster: end-suction pump on a plinth, fed from a bottom outlet nozzle
      const boostAssy = new THREE.Group();
      const bs = 0.6;
      const bpx = 1.55;
      const bpz = -2.4;
      const bAxisY = 0.2 + 0.42 * bs;
      const plinth = mkMesh(new THREE.BoxGeometry(0.85, 0.2, 0.42), mats.skidDark);
      plinth.position.set(1.62, 0.1, bpz);
      boostAssy.add(plinth);
      const booster = buildEndSuctionPump(bs, false);
      booster.group.position.set(bpx, 0.2, bpz);
      booster.group.rotation.y = Math.PI;
      boostAssy.add(booster.group);
      const nozX0 = 0.9;
      const nozZ0 = -Math.sqrt(TANK_R * TANK_R - nozX0 * nozX0);
      disc(boostAssy, [nozX0, bAxisY, nozZ0 - 0.02], 'z', 0.1, 0.03);
      pipeRun(boostAssy, [[nozX0, bAxisY, nozZ0], [nozX0, bAxisY, bpz], [bpx - 0.605 * bs, bAxisY, bpz]], 0.055);
      addLeverValve(boostAssy, [nozX0, bAxisY, nozZ0 - 0.3], 'z', 0.055);
      const bDischX = bpx - 0.38 * bs;
      const bDischY = 0.2 + 0.865 * bs;
      pipeRun(boostAssy, [[bDischX, bDischY, bpz], [bDischX, 1.1, bpz], [2.35, 1.1, bpz]], 0.05);
      addCheckValve(boostAssy, [bDischX, 0.86, bpz], 'y', 0.05);
      addLeverValve(boostAssy, [1.85, 1.1, bpz], 'x', 0.05);
      disc(boostAssy, [2.35, 1.1, bpz], 'x', 0.095, 0.03);
      addPlate(boostAssy, 'BOOSTER TO DISTRIBUTION', { x: 1.62, y: 0.1, z: bpz - 0.2115, w: 0.4, h: 0.07, rotY: Math.PI, fontScale: 0.55 });

      // Ozone loop nozzles on the east side (suction low, return high)
      const loopZ = 7.15 - mData.pos[2];
      const nozX = Math.sqrt(TANK_R * TANK_R - loopZ * loopZ);
      disc(g, [nozX + 0.03, 0.435, loopZ], 'x', 0.09, 0.03);
      disc(g, [nozX + 0.03, 2.9, loopZ], 'x', 0.09, 0.03);

      // Ladder + white sight-glass level tube (same as TK-101), on the aisle side
      const acc = addTankLadderAndSightGlass(g, {
        sight: [0, -(TANK_R + 0.11)], bottom: 0.7, top: 4.8, level: 0.84, fluidMat: mats.waterPure,
        ladder: [-1.5, -1.5], ladderRot: Math.PI / 4, ladderTop: 5.2
      });

      g.add(pad, shell, roofAssy, pureWater, boostAssy);
      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(shell, 0, 1.05, 1.55, true);
      markExplode(roofAssy, 0, 2.15, 0, true);
      markExplode(boostAssy, 0.35, 0.18, -0.35, false);
      markExplode(acc.sightAssy, 0, 0, -0.55, false);
      markExplode(acc.ladderAssy, -0.45, 0, -0.45, false);
    }

    // --- STAGE 14: CONCENTRATE / REJECT TANK (TK-103) — same size as TK-102, own colours ---
    {
      const mData = machineById('brine-tank');
      const g = createMachineRoot(mData);

      const pad = mkMesh(new THREE.CylinderGeometry(2.15, 2.2, 0.20, 28), mats.structuralSteel);
      pad.position.y = 0.10;

      const shellAssy = new THREE.Group();
      const shell = mkMesh(new THREE.CylinderGeometry(TANK_R, TANK_R, TANK_SHELL_H, 32), mats.brineTankShell);
      shell.position.y = TANK_SHELL_Y;
      const band = mkMesh(new THREE.CylinderGeometry(TANK_R + 0.02, TANK_R + 0.02, 0.28, 32), mats.safetyYellow);
      band.position.y = 4.25;
      shellAssy.add(shell, band);

      const topCap = new THREE.Group();
      const capPlate = mkMesh(new THREE.CylinderGeometry(TANK_R + 0.02, TANK_R + 0.02, 0.14, 32), mats.skidDark);
      capPlate.position.y = 5.17;
      const vent = mkMesh(new THREE.CylinderGeometry(0.1, 0.1, 0.36, 14), mats.ss316Polished);
      vent.position.set(0.4, 5.42, 0.3);
      const hatch = mkMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 18), mats.structuralSteel);
      hatch.position.set(-0.6, 5.3, -0.4);
      topCap.add(capPlate, vent, hatch);

      const brineLevelH = TANK_SHELL_H * 0.56;
      const brineCol = mkMesh(new THREE.CylinderGeometry(1.85, 1.85, brineLevelH, 24), mats.waterBrine, false, false, false);
      brineCol.position.y = 0.2 + brineLevelH / 2;
      brineCol.userData.noCollide = true;
      animatedParts.push({ type: 'liquid', mesh: brineCol, baseY: 0.2 + brineLevelH / 2, amp: 0.03, speed: 1.6 });

      // Internals (X-ray): reject inlet down-pipe from the side nozzle, conductivity and level probes
      const tk3Inner = new THREE.Group();
      const rStub = inner(new THREE.CylinderGeometry(0.06, 0.06, 0.45, 12), mats.ss316Polished, 30);
      rStub.rotation.x = Math.PI / 2;
      rStub.position.set(0, 3.6, 1.72);
      const rDrop = inner(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 12), mats.ss316Polished, 30);
      rDrop.position.set(0, 2.1, 1.5);
      const condProbe = inner(new THREE.CylinderGeometry(0.02, 0.02, 3.6, 8), mats.ss316Polished);
      condProbe.position.set(0.7, 3.3, -0.5);
      const levelProbe = inner(new THREE.CylinderGeometry(0.02, 0.02, 4.2, 8), mats.ss316Polished);
      levelProbe.position.set(-0.7, 3.0, 0.4);
      tk3Inner.add(rStub, rDrop, condProbe, levelProbe);
      g.add(tk3Inner);

      const acc = addTankLadderAndSightGlass(g, {
        sight: [0, -(TANK_R + 0.11)], bottom: 0.7, top: 4.8, level: 0.56, fluidMat: mats.waterBrine,
        ladder: [1.5, -1.5], ladderRot: -Math.PI / 4, ladderTop: 5.2
      });

      g.add(pad, shellAssy, topCap, brineCol);
      tagGroupMeshes(g, mData.id);
      collisionWorld.addFromObject(g, { mode: 'hull', id: mData.id, label: mData.name, category: 'machine' });

      markExplode(shellAssy, 0, 0.95, 1.35, true);
      markExplode(topCap, 0, 1.95, 0, true);
      markExplode(acc.sightAssy, 0, 0, -0.55, false);
      markExplode(acc.ladderAssy, 0.45, 0, -0.45, false);
    }

    // =========================================================================
    // LIVE STATE HOOKS
    // =========================================================================
    function updateLiveDisplays(telemetry) {
      for (let i = 0; i < liveDisplays.length; i++) {
        const d = liveDisplays[i];
        d.draw(d.ctx, d.w, d.h, telemetry);
        d.tex.needsUpdate = true;
      }
    }

    // Filtration: inlet + outlet open. Backwash: backwash-in + backwash-out open. CIP: all closed.
    const VALVE_STATES = {
      production: ['inlet', 'outlet'],
      guided: ['inlet', 'outlet'],
      backwash: ['bwIn', 'bwOut'],
      cip: []
    };
    function setValveStates(mode) {
      bedExpansionTarget = mode === 'backwash' ? 0.1 : 0;
      const open = VALVE_STATES[mode] || [];
      valveIndicators.forEach((v) => {
        v.mat.color.setHex(open.includes(v.role) ? valveOpenHex : valveClosedHex);
      });
    }
    setValveStates('production');

    // Per-frame interior motion: media beds lift apart and settle as backwash starts and stops
    function updateInternals(dt) {
      if (Math.abs(bedExpansionTarget - bedExpansion) < 1e-4) return;
      bedExpansion += (bedExpansionTarget - bedExpansion) * Math.min(1, dt * 1.6);
      mediaStacks.forEach((st) => layoutMediaStack(st, bedExpansion));
    }

    return {
      machineGroups,
      highlightMeshesByMachine,
      animatedParts,
      setExplodeAmount,
      updateLiveDisplays,
      setValveStates,
      updateInternals,
      explodables: explodableParts,
      mediaStacks
    };
  }
