// Cosine: interactive exploded view of the multitubular induction reactor.
// The geometry is illustrative and drawn procedurally with three.js as a
// wireframe: weighted lines over faint see-through surfaces. The reactor lies
// at 20 degrees from horizontal and comes apart along its own axis. Four coils
// in a row form four heating zones whose power levels change as you watch.
// three.js is only downloaded once the viewer scrolls near the screen.

const stage = document.getElementById("reactorStage");

if (stage) {
  const fail = (err) => {
    console.error(err);
    stage.classList.add("failed");
    const status = stage.querySelector(".reactor-status");
    if (status) status.textContent = "The interactive 3D view is not available in this browser.";
  };
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    init().catch(fail);
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(stage);
  } else {
    start();
  }
}

async function init() {
  const THREE = await import("three");

  // Weighted lines (WebGL's own lines are always one pixel wide). If the
  // add-on cannot be loaded the model falls back to hairlines.
  let fat = null;
  try {
    const [seg, geo, mat] = await Promise.all([
      import("three/addons/lines/LineSegments2.js"),
      import("three/addons/lines/LineSegmentsGeometry.js"),
      import("three/addons/lines/LineMaterial.js"),
    ]);
    fat = {
      LineSegments2: seg.LineSegments2,
      LineSegmentsGeometry: geo.LineSegmentsGeometry,
      LineMaterial: mat.LineMaterial,
    };
  } catch (err) {
    // hairlines only
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wrap = stage.querySelector(".reactor-canvas");
  const calloutLayer = stage.querySelector(".reactor-callouts");
  const toggleBtn = document.getElementById("reactorToggle");
  const partButtons = Array.from(document.querySelectorAll("[data-part]"));

  // ---------- renderer, scene, camera ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  wrap.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);

  // The reactor is modelled upright along +Y. `tilt` lays it over so the axis
  // runs up to the right on screen; `spin` turns it about its own axis.
  const tilt = new THREE.Group();
  const spin = new THREE.Group();
  tilt.add(spin);
  scene.add(tilt);

  const YAW = (25 * Math.PI) / 180;  // how far the outlet end turns toward the viewer
  const axis = new THREE.Vector3();  // reactor axis, in view space
  const up = new THREE.Vector3();    // on-screen perpendicular to the axis
  const side = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const orient = (slope) => {        // slope: angle of the axis above horizontal
    axis.set(Math.cos(YAW) * Math.cos(slope), Math.cos(YAW) * Math.sin(slope), Math.sin(YAW));
    up.set(-Math.sin(slope), Math.cos(slope), 0);
    side.crossVectors(up, axis);
    basis.makeBasis(up, axis, side);
    tilt.quaternion.setFromRotationMatrix(basis);
  };

  // ---------- dimensions (arbitrary units) ----------
  const TAU = Math.PI * 2;
  const R_COIL = 0.9;       // induction coil radius: the widest part of the reactor
  const RATIO = 4;          // reactor length to diameter
  const L = RATIO * 2 * R_COIL; // tube length between the tube sheets
  const SHEET_T = 0.1;      // tube sheet thickness
  const R_SHEET = 0.8;      // tube sheet radius, the same as the head flange bolted to it
  const R_MAX = R_COIL + 0.04;
  const RT = 0.055;         // tube radius
  const PITCH = RT * 2 * 1.25; // hexagonal pitch of 1.25 diameters
  const RINGS = 4;          // 4 rings around the centre tube = 61 tubes

  const tubeXZ = [];
  for (let q = -RINGS; q <= RINGS; q++) {
    for (let r = -RINGS; r <= RINGS; r++) {
      if (Math.abs(q + r) > RINGS) continue;
      tubeXZ.push([PITCH * (q + r / 2), PITCH * (Math.sqrt(3) / 2) * r]);
    }
  }

  // ---------- drawing styles ----------
  const INK = 0x1b3d2c;      // outlines
  const SAGE = 0x86a394;     // lighter surface mesh
  const COPPER = 0xc4622a;   // the induction coil
  const ACTIVE = 0x169e43;   // highlighted part
  const PAPER = new THREE.Color(0xf1f6f3);
  const STYLE = {
    edge: { color: INK, width: 1.6 },
    detail: { color: INK, width: 1.0 },
    fine: { color: 0x4b7560, width: 0.8 },   // dense repeats: tube ends, sheet holes
    mesh: { color: SAGE, width: 0.85 },
    coil: { color: COPPER, width: 2.4 },
  };

  const fatMats = [];
  const lineObject = (positions, color, width) => {
    if (fat) {
      const g = new fat.LineSegmentsGeometry();
      g.setPositions(positions);
      const m = new fat.LineMaterial({ color, linewidth: width });
      fatMats.push(m);
      return { object: new fat.LineSegments2(g, m), mat: m };
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const m = new THREE.LineBasicMaterial({ color });
    return { object: new THREE.LineSegments(g, m), mat: m };
  };

  // Faint surfaces: drawn after the lines without writing depth, so a line
  // behind a surface shows through, only paler. That gives the wireframe its
  // sense of front and back.
  const skin = (color, opacity) =>
    new THREE.MeshBasicMaterial({
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
  const SKIN = 0xf8fbf9;
  const SKIN_WARM = 0xf4ecda;

  // ---------- part helpers ----------
  const parts = [];
  const addPart = (list, label, explodeY, stagger, anchor) => {
    const group = new THREE.Group();
    spin.add(group);
    const part = { list, label, group, explodeY, stagger, anchor, lines: [], skins: [], progress: 0 };
    parts.push(part);
    return part;
  };
  const drawLines = (part, positions, style) => {
    if (!positions.length) return;
    const { object, mat } = lineObject(positions, style.color, style.width);
    part.group.add(object);
    part.lines.push({
      mat,
      color: style.color,
      dim: new THREE.Color(style.color).lerp(PAPER, 0.62).getHex(),
      width: style.width,
    });
  };
  const addSkin = (part, parent, geometry, material) => {
    const m = new THREE.Mesh(geometry, material);
    parent.add(m);
    if (!part.skins.some((s) => s.mat === material)) {
      part.skins.push({ mat: material, color: material.color.getHex(), opacity: material.opacity });
    }
    return m;
  };

  // line builders: each pushes x, y, z pairs for separate segments
  const ring = (out, r, y, seg = 72, cx = 0, cz = 0) => {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      out.push(cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r);
    }
  };
  const struts = (out, r, y0, y1, n, cx = 0, cz = 0, phase = 0) => {
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * TAU;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      out.push(x, y0, z, x, y1, z);
    }
  };

  const sleeve = (part, ri, ro, h, material, nStruts, nBands) => {
    addSkin(part, part.group, new THREE.CylinderGeometry(ro, ro, h, 72, 1, true), material);
    const edge = [];
    const mesh = [];
    for (const s of [1, -1]) {
      const cap = addSkin(part, part.group, new THREE.RingGeometry(ri, ro, 72), material);
      cap.rotation.x = (-s * Math.PI) / 2;
      cap.position.y = (s * h) / 2;
      ring(edge, ro, (s * h) / 2, 96);
      ring(edge, ri, (s * h) / 2, 96);
    }
    struts(mesh, ro, -h / 2, h / 2, nStruts);
    for (let i = 1; i <= nBands; i++) ring(mesh, ro, -h / 2 + (h * i) / (nBands + 1), 96);
    drawLines(part, mesh, STYLE.mesh);
    drawLines(part, edge, STYLE.edge);
  };

  // ---------- heads (inlet below, outlet above) ----------
  const buildHead = (part, dir) => {
    const y0 = L / 2 + SHEET_T;
    const Y = (y) => dir * (y0 + y);
    const DOME_R = 0.62;
    const DOME_K = 0.6;   // the dome is a flattened half sphere
    const NOZ_R = 0.12;
    const phiMax = Math.acos(NOZ_R / DOME_R); // where the nozzle meets the dome
    const domeY = (phi) => 0.23 + DOME_R * DOME_K * Math.sin(phi);
    const nozBase = domeY(phiMax);

    const material = skin(SKIN, 0.5);
    const g = new THREE.Group();
    addSkin(part, g, new THREE.CylinderGeometry(0.8, 0.8, 0.07, 64), material).position.y = y0 + 0.035;
    addSkin(part, g, new THREE.CylinderGeometry(DOME_R, DOME_R, 0.16, 56, 1, true), material).position.y = y0 + 0.15;
    const dome = addSkin(part, g, new THREE.SphereGeometry(DOME_R, 56, 20, 0, TAU, 0, Math.PI / 2), material);
    dome.scale.y = DOME_K;
    dome.position.y = y0 + 0.23;
    addSkin(part, g, new THREE.CylinderGeometry(NOZ_R, NOZ_R, 0.42, 32), material).position.y = y0 + 0.77;
    addSkin(part, g, new THREE.CylinderGeometry(0.19, 0.19, 0.05, 32), material).position.y = y0 + 0.98;
    g.scale.y = dir;
    part.group.add(g);

    const edge = [];
    const detail = [];
    const mesh = [];
    // bolted flange
    ring(edge, 0.8, Y(0), 96);
    ring(edge, 0.8, Y(0.07), 96);
    ring(edge, DOME_R, Y(0.07));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const cx = Math.cos(a) * 0.71;
      const cz = Math.sin(a) * 0.71;
      ring(detail, 0.034, Y(0.07), 6, cx, cz);
      ring(detail, 0.034, Y(0.12), 6, cx, cz);
      struts(detail, 0.034, Y(0.07), Y(0.12), 6, cx, cz);
    }
    // straight shell, then the dome
    const MERIDIANS = 16;
    struts(mesh, DOME_R, Y(0.07), Y(0.23), MERIDIANS);
    ring(edge, DOME_R, Y(0.23));
    for (let i = 0; i < MERIDIANS; i++) {
      const a = (i / MERIDIANS) * TAU;
      for (let j = 0; j < 10; j++) {
        const p0 = (j / 10) * phiMax;
        const p1 = ((j + 1) / 10) * phiMax;
        mesh.push(
          Math.cos(a) * DOME_R * Math.cos(p0), Y(domeY(p0)), Math.sin(a) * DOME_R * Math.cos(p0),
          Math.cos(a) * DOME_R * Math.cos(p1), Y(domeY(p1)), Math.sin(a) * DOME_R * Math.cos(p1)
        );
      }
    }
    for (const f of [0.36, 0.68]) {
      const p = f * phiMax;
      ring(mesh, DOME_R * Math.cos(p), Y(domeY(p)));
    }
    // nozzle and its flange
    ring(edge, NOZ_R, Y(nozBase), 32);
    struts(mesh, NOZ_R, Y(nozBase), Y(0.955), 8);
    ring(edge, 0.19, Y(0.955), 40);
    ring(edge, 0.19, Y(1.005), 40);
    ring(detail, 0.09, Y(1.005), 32);

    drawLines(part, mesh, STYLE.mesh);
    drawLines(part, detail, STYLE.detail);
    drawLines(part, edge, STYLE.edge);
  };

  // ---------- tube sheets (perforated plates the tubes are welded into) ----------
  const sheetGeometry = () => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, R_SHEET, 0, TAU, false);
    const hole = (x, y, r) => {
      const p = new THREE.Path();
      p.absarc(x, y, r, 0, TAU, true);
      shape.holes.push(p);
    };
    tubeXZ.forEach(([x, z]) => hole(x, -z, RT + 0.008));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU; // bolt holes, in line with the 12 bolts on each head
      hole(Math.cos(a) * 0.71, Math.sin(a) * 0.71, 0.035);
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: SHEET_T, bevelEnabled: false, curveSegments: 20 });
    g.rotateX(-Math.PI / 2); // extrusion now runs from y = 0 up to y = SHEET_T
    return g;
  };
  const buildSheet = (part, y) => {
    addSkin(part, part.group, sheetGeometry(), skin(SKIN, 0.74)).position.y = y;
    const edge = [];
    const detail = [];
    for (const yy of [y, y + SHEET_T]) {
      ring(edge, R_SHEET, yy, 96);
      tubeXZ.forEach(([x, z]) => ring(detail, RT + 0.008, yy, 14, x, z));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        ring(detail, 0.035, yy, 10, Math.cos(a) * 0.71, Math.sin(a) * 0.71);
      }
    }
    drawLines(part, detail, STYLE.fine);
    drawLines(part, edge, STYLE.edge);
  };

  // ---------- build, from the outlet end to the inlet end ----------
  // addPart(list key, label, travel along the axis when exploded, stagger,
  //         label anchor: radius, height, and which side the label sits on)
  const headY = L / 2 + SHEET_T + 0.15;
  const END = L / 2 + SHEET_T + 1.005; // tip of each nozzle when assembled

  const topHead = addPart("heads", "Outlet head", 3.6, 0.0, { r: 0.62, y: headY, side: -1 });
  buildHead(topHead, 1);

  const topSheet = addPart("sheets", "Tube sheet", 2.85, 0.06, { r: R_SHEET, y: L / 2 + SHEET_T / 2, side: 1 });
  buildSheet(topSheet, L / 2);

  const tubes = addPart("tubes", "Tube bundle", 2.1, 0.14, { r: 0.6, y: L / 2 - 0.77, side: -1 });
  {
    const material = skin(SKIN, 0.3);
    const m4 = new THREE.Matrix4();
    const walls = new THREE.InstancedMesh(new THREE.CylinderGeometry(RT, RT, L, 16, 1, true), material, tubeXZ.length);
    const ends = [];
    const sides = [];
    tubeXZ.forEach(([x, z], i) => {
      walls.setMatrixAt(i, m4.makeTranslation(x, 0, z));
      ring(ends, RT, L / 2, 14, x, z);
      ring(ends, RT, -L / 2, 14, x, z);
      struts(sides, RT, -L / 2, L / 2, 4, x, z, Math.PI / 4);
    });
    tubes.group.add(walls);
    tubes.skins.push({ mat: material, color: material.color.getHex(), opacity: material.opacity });
    drawLines(tubes, sides, STYLE.mesh);
    drawLines(tubes, ends, STYLE.fine);
  }

  const insulation = addPart("insulation", "Insulation", 0.6, 0.22, { r: 0.8, y: L / 2 - 1.07, side: 1 });
  sleeve(insulation, 0.66, 0.8, L - 0.08, skin(SKIN_WARM, 0.5), 24, Math.round(L));

  // Four coils in a row: four heating zones, each with its own power level.
  const ZONES = 4;
  const zones = []; // { line: its entry in coil.lines, y: centre along the axis }
  const coil = addPart("coil", "Induction coils", -1.2, 0.16, { r: R_MAX, y: -0.15 * L, side: -1 });
  {
    const H = L - 0.6;   // length the coils cover between them
    const GAP = 0.3;     // spacing between neighbouring coils
    const zoneH = (H - GAP * (ZONES - 1)) / ZONES;
    const TURNS = Math.max(3, Math.round(zoneH / 0.24));
    const N = TURNS * 56;
    for (let z = 0; z < ZONES; z++) {
      const y0 = -H / 2 + z * (zoneH + GAP);
      const at = (i) => {
        const a = (i / N) * TURNS * TAU;
        return [Math.cos(a) * R_COIL, y0 + (i / N) * zoneH, Math.sin(a) * R_COIL];
      };
      const pts = [];
      for (let i = 0; i < N; i++) pts.push(...at(i), ...at(i + 1));
      // each coil has its own pair of leads
      for (const y of [y0, y0 + zoneH]) pts.push(R_COIL, y, 0, R_COIL + 0.2, y, 0);
      drawLines(coil, pts, STYLE.coil);
      zones.push({ line: coil.lines[coil.lines.length - 1], y: y0 + zoneH / 2 });
    }
  }

  const bottomSheet = addPart("sheets", "Tube sheet", -1.65, 0.05, { r: R_SHEET, y: -(L / 2 + SHEET_T / 2), side: 1 });
  buildSheet(bottomSheet, -L / 2 - SHEET_T);

  const bottomHead = addPart("heads", "Inlet head", -2.4, 0.0, { r: 0.62, y: -headY, side: -1 });
  buildHead(bottomHead, -1);

  // ---------- callouts (numbers match the list under the viewer) ----------
  // Labels alternate above and below the reactor so neighbours never collide.
  const NUMBER = { heads: 1, sheets: 2, tubes: 3, insulation: 4, coil: 5 };
  parts.forEach((part) => {
    const el = document.createElement("div");
    el.className = "callout " + (part.anchor.side > 0 ? "above" : "below");
    const tag = document.createElement("span");
    tag.className = "tag";
    const n = document.createElement("i");
    n.textContent = NUMBER[part.list];
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = part.label;
    tag.append(n, name);
    el.appendChild(tag);
    calloutLayer.appendChild(el);
    part.callout = el;
  });

  // ---------- axial zone control ----------
  // A small tag over each coil, and a bar per zone in the panel on the stage.
  const zoneTags = zones.map((zone, i) => {
    const el = document.createElement("div");
    el.className = "zone-tag";
    el.textContent = "Z" + (i + 1);
    calloutLayer.appendChild(el);
    return el;
  });
  const zoneBars = Array.from(stage.querySelectorAll(".zone-bar i"));
  // The set-points step through a few profiles along the reactor, the way a
  // controller would retune the temperature profile while the reactor runs.
  const PROFILES = [
    [0.95, 0.7, 0.45, 0.3],  // most heat at the inlet
    [0.4, 0.9, 0.9, 0.4],    // peak in the middle
    [0.3, 0.5, 0.75, 0.95],  // most heat at the outlet
    [0.7, 0.7, 0.7, 0.7],    // even
  ];
  const HOLD_S = 1.7;
  const MOVE_S = 1.3;
  const COOL = new THREE.Color(0xdcb292); // coil at low power
  const HOT = new THREE.Color(0xd8420a);  // coil at full power
  let clock = 0;
  let activeList = null;

  // ---------- state ----------
  const STAGGER = 0.3;
  const AUTO_RESUME_MS = 9000;
  let t = reduceMotion ? 1 : 0;      // 0 = assembled, 1 = exploded
  let target = reduceMotion ? 1 : 0;
  let hold = 0;
  let angle = 0.6;
  let lastUser = -Infinity;
  let showNames = true;
  let width = 1;
  let height = 1;

  const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
  const ease = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
  const lerp = (a, b, k) => a + (b - a) * k;

  const setTarget = (v) => {
    target = v;
    hold = 0;
    if (reduceMotion) t = v;
    if (toggleBtn) toggleBtn.textContent = v ? "Assemble" : "Explode";
  };
  setTarget(target);

  // highlight one group of parts in green and let the rest recede
  const setActive = (list) => {
    activeList = list || null;
    parts.forEach((part) => {
      const on = part.list === list;
      const dim = Boolean(list) && !on;
      part.lines.forEach((l) => {
        l.mat.color.setHex(on ? ACTIVE : dim ? l.dim : l.color);
        l.mat.linewidth = on ? l.width * 1.35 : l.width;
      });
      part.skins.forEach((s) => {
        s.mat.color.setHex(on ? 0xcfeeda : s.color);
        s.mat.opacity = on ? Math.min(s.opacity + 0.18, 0.9) : s.opacity;
      });
      part.callout.classList.toggle("is-active", on);
    });
    partButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.part === list));
  };

  // ---------- layout ----------
  const resize = () => {
    width = Math.max(wrap.clientWidth, 1);
    height = Math.max(wrap.clientHeight, 1);
    renderer.setSize(width, height, false);
    // 20 degrees from horizontal on a wide stage; steeper on a narrow (phone)
    // stage so the reactor still fills it
    const shape = clamp01((width / height - 0.8) / 0.8);
    orient((lerp(64, 20, shape) * Math.PI) / 180);
    fatMats.forEach((m) => m.resolution.set(width, height)); // line widths in CSS pixels
    showNames = width >= 460;
    stage.classList.toggle("compact", !showNames);
  };
  resize();
  new ResizeObserver(resize).observe(wrap);

  const v3 = new THREE.Vector3();

  const update = (dt, now) => {
    // automatic assemble / explode cycle, paused for a while after any interaction
    if (!reduceMotion && now - lastUser > AUTO_RESUME_MS && t === target) {
      hold += dt;
      if (hold > (target ? 6.5 : 1.4)) setTarget(target ? 0 : 1);
    }
    if (t !== target) {
      const step = dt / 3.2;
      t = target > t ? Math.min(t + step, target) : Math.max(t - step, target);
    }

    parts.forEach((part) => {
      part.progress = ease(clamp01(t * (1 + STAGGER) - part.stagger));
      part.group.position.y = part.explodeY * part.progress;
    });

    if (!reduceMotion && !dragging) angle += dt * 0.2;
    spin.rotation.y = angle;

    // zone power: hold a profile, then glide to the next one
    if (!reduceMotion) clock += dt;
    const span = HOLD_S + MOVE_S;
    const step = Math.floor(clock / span);
    const blend = ease(clamp01((clock - step * span - HOLD_S) / MOVE_S));
    const from = PROFILES[step % PROFILES.length];
    const to = PROFILES[(step + 1) % PROFILES.length];
    zones.forEach((zone, i) => {
      const power = lerp(from[i % from.length], to[i % to.length], blend);
      if (!activeList) {
        zone.line.mat.color.copy(COOL).lerp(HOT, power);
        zone.line.mat.linewidth = lerp(1.7, 3.2, power);
      }
      if (zoneBars[i]) zoneBars[i].style.transform = "scaleY(" + power.toFixed(3) + ")";
    });

    // frame whatever length the reactor currently has, leaving room for labels
    const k = ease(t);
    const yMax = END + topHead.group.position.y;
    const yMin = -END + bottomHead.group.position.y;
    const half = (yMax - yMin) / 2;
    const mid = (yMax + yMin) / 2;
    const halfW = half * Math.abs(axis.x) + R_MAX * Math.sqrt(1 - axis.x * axis.x);
    const halfH = half * Math.abs(axis.y) + R_MAX * Math.sqrt(1 - axis.y * axis.y);
    const padX = lerp(28, showNames ? 84 : 30, k);
    const padY = lerp(30, showNames ? 44 : 36, k);
    // on a narrow stage the steep reactor reaches the bottom edge, so keep it
    // clear of the button row there
    const footer = showNames ? 0 : 54;
    const unitsPerPx = Math.max(
      halfW / Math.max(width / 2 - padX, 40),
      halfH / Math.max((height - footer) / 2 - padY, 40)
    );
    camera.left = (-width / 2) * unitsPerPx;
    camera.right = (width / 2) * unitsPerPx;
    camera.top = (height / 2) * unitsPerPx;
    camera.bottom = (-height / 2) * unitsPerPx;
    camera.position.set(axis.x * mid, axis.y * mid - (footer / 2) * unitsPerPx, 30);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    parts.forEach((part) => {
      const s = part.anchor.side;
      v3.copy(up)
        .multiplyScalar(s * part.anchor.r)
        .addScaledVector(axis, part.group.position.y + part.anchor.y)
        .project(camera);
      const x = (v3.x * 0.5 + 0.5) * width;
      const y = (-v3.y * 0.5 + 0.5) * height;
      part.callout.style.transform =
        s > 0
          ? "translate(" + (x + 11).toFixed(1) + "px," + (y - 3).toFixed(1) + "px) translate(-100%,-100%)"
          : "translate(" + (x - 11).toFixed(1) + "px," + (y + 3).toFixed(1) + "px)";
      part.callout.style.opacity = clamp01((part.progress * k - 0.55) / 0.35).toFixed(2);
    });
    zones.forEach((zone, i) => {
      v3.copy(up)
        .multiplyScalar(R_MAX + 0.03)
        .addScaledVector(axis, coil.group.position.y + zone.y)
        .project(camera);
      const x = (v3.x * 0.5 + 0.5) * width;
      const y = (-v3.y * 0.5 + 0.5) * height;
      zoneTags[i].style.transform = "translate(" + x.toFixed(1) + "px," + (y - 4).toFixed(1) + "px) translate(-50%,-100%)";
    });

    renderer.render(scene, camera);
  };

  // ---------- render loop (only while on screen) ----------
  let raf = 0;
  let last = 0;
  let onScreen = false;
  const tick = (now) => {
    // the first frame's timestamp can be a hair earlier than the clock read in play()
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    update(dt, now);
    raf = requestAnimationFrame(tick);
  };
  const play = () => {
    if (raf || !onScreen || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    if (onScreen) play();
    else pause();
  }).observe(stage);
  document.addEventListener("visibilitychange", () => (document.hidden ? pause() : play()));

  // ---------- interaction ----------
  let dragging = false;
  let dragX = 0;
  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragging = true;
    dragX = e.clientX;
    stage.classList.add("dragging");
    lastUser = performance.now();
  });
  window.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    angle += (e.clientX - dragX) * 0.009;
    dragX = e.clientX;
    lastUser = performance.now();
  });
  const endDrag = () => {
    dragging = false;
    stage.classList.remove("dragging");
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      lastUser = performance.now();
      setTarget(target ? 0 : 1);
    });
  }

  partButtons.forEach((btn) => {
    const on = () => {
      lastUser = performance.now();
      setActive(btn.dataset.part);
      if (!target) setTarget(1);
    };
    btn.addEventListener("mouseenter", on);
    btn.addEventListener("focus", on);
    btn.addEventListener("click", on);
    btn.addEventListener("mouseleave", () => setActive(null));
    btn.addEventListener("blur", () => setActive(null));
  });

  update(0, performance.now());
  stage.classList.add("ready");
}
