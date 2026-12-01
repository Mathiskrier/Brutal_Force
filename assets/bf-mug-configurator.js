/*
  Brutalforce: custom forecast mug configurator (sections/bf-mug-configurator.liquid).

  - The customer picks peak wind, day pattern, gusts, direction, swell and the days on the mug.
  - A realistic 15-slot forecast (Fri 05h ... Sun 11h style) is generated from those choices
    (seeded, so "Shuffle" gives a new variation of the same conditions).
  - drawDesign() paints the print file exactly like the existing mugs (Windguru colours, grey day
    headers, arrows, swell row) at any size; the Printful file is 3375 x 1425 px.
  - The cart line gets readable properties + a hidden design code (_design) and a print link
    (_print_file). Opening that link (?print=CODE) shows the design with a PNG download.
*/
(() => {
  if (customElements.get('bf-mug-configurator')) return;

  /* ---------- design constants (units = pixels of the 3375 x 1425 print file) ---------- */
  const BASE_W = 3375;
  const BASE_H = 1425;
  const COLS = 15;
  const CELL_W = 216;
  const PITCH = (BASE_W - CELL_W) / (COLS - 1);
  const LAYOUT = {
    header: [0, 342],
    wind: [354, 606],
    gust: [615, 867],
    arrow: [867, 1118],
    swell: [1118, 1330],
  };
  const HOURS = [5, 8, 11, 14, 17, 20];
  const DAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const DAY_NAME = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const FONT = 'BF Outfit';
  const INK = '#0b0b0b';

  // Windguru-style wind colours, sampled from the existing Brutalforce mug files (knots -> rgb)
  const WIND_STOPS = [
    [0, [255, 255, 255]],
    [3, [236, 252, 255]],
    [6, [176, 242, 255]],
    [9, [104, 248, 188]],
    [11, [50, 250, 117]],
    [12, [35, 253, 75]],
    [14, [80, 251, 20]],
    [16, [108, 250, 0]],
    [17, [174, 245, 3]],
    [18, [206, 242, 2]],
    [19, [253, 240, 2]],
    [20, [255, 198, 10]],
    [21, [255, 168, 18]],
    [22, [255, 145, 23]],
    [23, [255, 114, 30]],
    [24, [255, 82, 38]],
    [25, [255, 50, 43]],
    [26, [255, 39, 85]],
    [27, [255, 33, 111]],
    [29, [255, 25, 148]],
    [31, [255, 13, 186]],
    [33, [255, 5, 226]],
    [37, [240, 6, 240]],
    [40, [225, 14, 255]],
    [45, [150, 50, 255]],
    [58, [72, 59, 255]],
    [70, [48, 52, 214]],
  ];
  // swell (metres) -> lavender scale of the existing mugs
  const SWELL_STOPS = [
    [0, [246, 246, 255]],
    [0.6, [237, 238, 255]],
    [0.9, [222, 224, 255]],
    [1.2, [206, 208, 255]],
    [1.5, [188, 190, 250]],
    [1.8, [170, 172, 249]],
    [2.1, [152, 155, 250]],
    [2.5, [140, 146, 253]],
    [3.0, [122, 131, 255]],
    [4.0, [98, 108, 250]],
    [6.0, [72, 82, 236]],
  ];

  const lerpStops = (stops, v) => {
    if (v <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      const [v1, c1] = stops[i];
      if (v <= v1) {
        const [v0, c0] = stops[i - 1];
        const t = (v - v0) / (v1 - v0);
        return c0.map((c, j) => Math.round(c + (c1[j] - c) * t));
      }
    }
    return stops[stops.length - 1][1];
  };
  const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  const windColor = (k) => rgb(lerpStops(WIND_STOPS, k));
  const swellColor = (m) => rgb(lerpStops(SWELL_STOPS, m));

  /* ---------- labels ---------- */
  const windLabel = (k) =>
    k < 10 ? 'Light breeze' : k < 16 ? 'Light wind' : k < 21 ? 'Solid' : k < 28 ? 'Strong' : k < 36 ? 'Storm' : k < 45 ? 'Gnarly' : 'Nuclear';
  const swellLabel = (m) => (m < 0.4 ? 'Flat' : m < 1.0 ? 'Small' : m < 1.7 ? 'Fun' : m < 2.6 ? 'Solid' : m < 3.6 ? 'Big' : 'XXL');
  const PATTERNS = { steady: 'Steady all day', thermal: 'Afternoon thermal', building: 'Building up' };
  const GUSTS = {
    clean: { label: 'Clean', range: [2, 4] },
    punchy: { label: 'Punchy', range: [5, 8] },
    gnarly: { label: 'Gnarly', range: [9, 14] },
  };
  const pointIndex = (deg) => Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  const pointName = (deg) => POINTS[pointIndex(deg)];

  /* ---------- seeded random ---------- */
  const mulberry32 = (seed) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // 15 slots: day 1 05h-20h, day 2 05h-20h, day 3 05h-11h (same as the existing mugs)
  const slots = (startDay) => {
    const out = [];
    for (let d = 0; d < 3; d++) {
      (d < 2 ? HOURS : HOURS.slice(0, 3)).forEach((hour) => out.push({ dayIdx: d, day: (startDay + d) % 7, hour }));
    }
    return out;
  };

  /* ---------- forecast generator ---------- */
  function generate(p) {
    const r = mulberry32(p.seed);
    const s = slots(p.startDay);
    const dayMul = [0.92 + r() * 0.08, 0.97 + r() * 0.05, 0.9 + r() * 0.1];
    const THERMAL = { 5: 0.55, 8: 0.66, 11: 0.84, 14: 1, 17: 0.96, 20: 0.72 };
    const STEADY = { 5: 0.86, 8: 0.9, 11: 0.95, 14: 1, 17: 0.98, 20: 0.92 };
    const raw = s.map((sl, i) => {
      let f;
      if (p.pattern === 'thermal') f = THERMAL[sl.hour] * dayMul[sl.dayIdx];
      else if (p.pattern === 'building') f = 0.66 + 0.38 * Math.pow(i / (s.length - 1), 1.15);
      else f = STEADY[sl.hour] * dayMul[sl.dayIdx];
      return f * (0.95 + r() * 0.1);
    });
    const max = Math.max(...raw);
    const wind = raw.map((v) => Math.max(1, Math.round((v / max) * p.wind)));

    const [gMin, gMax] = GUSTS[p.gust].range;
    const gusts = wind.map((w) => {
      const scale = 0.55 + 0.45 * Math.min(1, w / 18); // light wind -> smaller gust spread
      return Math.min(99, Math.round(w + (gMin + r() * (gMax - gMin)) * scale));
    });

    let drift = 0;
    const dirs = s.map(() => {
      if (p.shifty) drift = Math.max(-40, Math.min(40, drift + (r() - 0.5) * 34));
      const jitter = (r() - 0.5) * (p.shifty ? 16 : 12);
      return Math.round((((p.dir + drift + jitter) % 360) + 360) % 360);
    });

    const phase = r() * Math.PI * 2;
    const swell = s.map((sl, i) => {
      const v = p.swell * (1 + 0.16 * Math.sin(phase + i * 0.55)) * (0.96 + r() * 0.08);
      return Math.max(0.1, Math.round(v * 10) / 10);
    });

    return { startDay: p.startDay, wind, gusts, dirs, swell };
  }

  /* ---------- design code (exact values, so a print file can always be re-created) ---------- */
  const b36 = (n) => Math.max(0, Math.min(1295, Math.round(n))).toString(36).padStart(2, '0');
  const encode = (d) =>
    '1' + d.startDay + [d.wind, d.gusts, d.dirs, d.swell.map((v) => v * 10)].map((arr) => arr.map(b36).join('')).join('');
  function decode(code) {
    if (!code || code[0] !== '1' || code.length !== 2 + COLS * 8) return null;
    const startDay = parseInt(code[1], 10);
    let pos = 2;
    const take = () => {
      const a = [];
      for (let i = 0; i < COLS; i++) {
        a.push(parseInt(code.substr(pos, 2), 36));
        pos += 2;
      }
      return a;
    };
    const d = { startDay, wind: take(), gusts: take(), dirs: take(), swell: take().map((v) => v / 10) };
    if (!(startDay >= 0 && startDay < 7) || [d.wind, d.gusts, d.dirs, d.swell].flat().some((v) => Number.isNaN(v))) return null;
    return d;
  }
  const designId = (code) => {
    let h = 2166136261;
    for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 16777619);
    return 'BF-' + (h >>> 0).toString(36).toUpperCase().slice(-5).padStart(5, '0');
  };

  /* ---------- the print design ---------- */
  function drawArrow(ctx, x, y, fromDeg, k) {
    // Windguru convention: the arrow points where the wind blows TO
    const a = (((fromDeg + 180) % 360) * Math.PI) / 180;
    const L = 112 * k;
    const shaft = 18 * k;
    const head = 46 * k;
    const hw = 27 * k;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = INK;
    ctx.fillRect(-shaft / 2, -L / 2 + head - 2 * k, shaft, L - head + 2 * k);
    ctx.beginPath();
    ctx.moveTo(0, -L / 2);
    ctx.lineTo(hw, -L / 2 + head);
    ctx.lineTo(-hw, -L / 2 + head);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawDesign(ctx, d, W, transparent) {
    const k = W / BASE_W;
    const H = BASE_H * k;
    ctx.save();
    if (transparent) ctx.clearRect(0, 0, W, H);
    else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const s = slots(d.startDay);
    const cell = (x, [y0, y1], color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x * k, y0 * k, CELL_W * k, (y1 - y0) * k);
    };
    for (let i = 0; i < COLS; i++) {
      const x = i * PITCH;
      const cx = (x + CELL_W / 2) * k;

      cell(x, LAYOUT.header, s[i].dayIdx === 1 ? '#e8e8e8' : '#c6c6c6');
      ctx.fillStyle = INK;
      ctx.font = `400 ${90 * k}px "${FONT}", sans-serif`;
      ctx.fillText(DAY_SHORT[s[i].day], cx, 112 * k);
      ctx.fillText(String(s[i].hour).padStart(2, '0') + 'h', cx, 238 * k);

      [
        [LAYOUT.wind, d.wind[i]],
        [LAYOUT.gust, d.gusts[i]],
      ].forEach(([rows, v]) => {
        cell(x, rows, windColor(v));
        ctx.fillStyle = v >= 53 ? '#f1f1f1' : INK;
        ctx.font = `600 ${108 * k}px "${FONT}", sans-serif`;
        ctx.fillText(String(v), cx, ((rows[0] + rows[1]) / 2 + 6) * k);
      });

      drawArrow(ctx, cx, ((LAYOUT.arrow[0] + LAYOUT.arrow[1]) / 2) * k, d.dirs[i], k);

      cell(x, LAYOUT.swell, swellColor(d.swell[i]));
      ctx.fillStyle = INK;
      ctx.font = `400 ${94 * k}px "${FONT}", sans-serif`;
      ctx.fillText(d.swell[i].toFixed(1), cx, ((LAYOUT.swell[0] + LAYOUT.swell[1]) / 2 + 5) * k);
    }
    ctx.restore();
  }

  /* ---------- 3D mug preview (cylinder projection of the design canvas) ---------- */
  class MugView {
    constructor(canvas, design) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.design = design;
      this.base = -1.22; // resting angle: handle peeking out on the left, the start of the print facing you
      this.rot = this.base;
      this.swayT = 0;
      this.vel = 0;
      this.dragging = false;
      this.idleUntil = 0;
      this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.resize = this.resize.bind(this);
      this.frame = this.frame.bind(this);
      new ResizeObserver(this.resize).observe(canvas);
      this.bindDrag();
      this.resize();
      requestAnimationFrame(this.frame);
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(10, Math.round(this.canvas.clientWidth * dpr));
      const h = Math.max(10, Math.round(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.dirty = true;
    }

    bindDrag() {
      let lastX = 0;
      let lastT = 0;
      this.canvas.addEventListener('pointerdown', (e) => {
        this.dragging = true;
        lastX = e.clientX;
        lastT = performance.now();
        this.vel = 0;
        this.decay = 0;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.classList.add('is-dragging');
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (!this.dragging) return;
        const dx = e.clientX - lastX;
        const now = performance.now();
        const delta = (dx / Math.max(120, this.canvas.clientWidth * 0.45)) * 1.6;
        this.rot -= delta;
        this.vel = -delta / Math.max(8, now - lastT);
        lastX = e.clientX;
        lastT = now;
        this.dirty = true;
      });
      const end = () => {
        if (!this.dragging) return;
        this.dragging = false;
        this.idleUntil = performance.now() + 3500;
        this.canvas.classList.remove('is-dragging');
      };
      this.canvas.addEventListener('pointerup', end);
      this.canvas.addEventListener('pointercancel', end);
    }

    celebrate() {
      // one full turn when the design is revealed
      if (this.reduced) return;
      this.target = undefined;
      this.decay = 0.975;
      this.vel = 0.0098;
      this.idleUntil = performance.now() + 2600;
    }

    spinTo(target) {
      // used to show the front after a change
      this.target = target;
      this.idleUntil = performance.now() + 2500;
    }

    frame(t) {
      const dt = Math.min(48, t - (this.lastT || t));
      this.lastT = t;
      if (!this.dragging) {
        if (Math.abs(this.vel) > 0.00002) {
          this.rot += this.vel * dt;
          this.vel *= this.decay || 0.94;
          this.dirty = true;
          if (Math.abs(this.vel) <= 0.00002) this.decay = 0;
        } else if (this.target !== undefined) {
          const diff = Math.atan2(Math.sin(this.target - this.rot), Math.cos(this.target - this.rot));
          this.rot += diff * 0.12;
          if (Math.abs(diff) < 0.002) this.target = undefined;
          this.dirty = true;
        } else if (!this.reduced && t > this.idleUntil) {
          // idle: drift back to the resting angle and sway gently around it
          this.swayT += dt;
          const desired = this.base + 0.3 * Math.sin(this.swayT * 0.00065);
          const diff = Math.atan2(Math.sin(desired - this.rot), Math.cos(desired - this.rot));
          this.rot += diff * 0.03;
          this.dirty = true;
        }
      }
      if (this.dirty) this.draw();
      requestAnimationFrame(this.frame);
    }

    draw() {
      this.dirty = false;
      const { ctx, canvas, design } = this;
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      // mug geometry (11 oz: a bit taller than wide), centred with room for the handle
      const bodyW = Math.min(W * 0.58, H * 0.62);
      const r = bodyW / 2;
      const bodyH = bodyW * 1.18;
      const cx = W / 2;
      const top = (H - bodyH) / 2 - H * 0.01;
      const rimRy = r * 0.12;
      const designH = bodyH * 0.9;
      const designTop = top + (bodyH - designH) * 0.55;
      const designW = designH * (BASE_W / BASE_H);
      const scaleSrc = design.width / designW;

      const handleAngle = Math.PI - this.rot; // screen angle of the handle (gap of the print sits there)
      const hs = Math.sin(handleAngle);
      const hc = Math.cos(handleAngle);

      // soft floor shadow
      const shadow = ctx.createRadialGradient(cx, top + bodyH + rimRy * 0.6, 1, cx, top + bodyH + rimRy * 0.6, r * 1.35);
      shadow.addColorStop(0, 'rgba(0,0,0,0.22)');
      shadow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shadow;
      ctx.beginPath();
      ctx.ellipse(cx, top + bodyH + rimRy * 0.5, r * 1.3, rimRy * 1.6, 0, 0, Math.PI * 2);
      ctx.fill();

      const drawHandle = () => {
        const attachX = cx + r * hs * 0.97;
        const bulge = r * 0.6 * hs;
        const y1 = top + bodyH * 0.21;
        const y2 = top + bodyH * 0.7;
        const thick = r * 0.22;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(attachX, y1);
        ctx.bezierCurveTo(attachX + bulge * 1.15, y1 - bodyH * 0.02, attachX + bulge * 1.25, y2 + bodyH * 0.02, attachX, y2);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.lineWidth = thick + Math.max(2, r * 0.03);
        ctx.stroke();
        const g = ctx.createLinearGradient(attachX, 0, attachX + bulge * 1.3, 0);
        g.addColorStop(0, '#e9e9e9');
        g.addColorStop(0.5, '#ffffff');
        g.addColorStop(1, '#cfcfcf');
        ctx.strokeStyle = g;
        ctx.lineWidth = thick;
        ctx.stroke();
        // subtle inner edge so it reads as a ring, not a flat band
        ctx.strokeStyle = 'rgba(0,0,0,0.07)';
        ctx.lineWidth = thick * 0.18;
        ctx.stroke();
        ctx.restore();
      };

      if (hc < 0) drawHandle(); // behind the body

      // body (white ceramic)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - r, top);
      ctx.lineTo(cx - r, top + bodyH);
      ctx.ellipse(cx, top + bodyH, r, rimRy, 0, Math.PI, 0, true);
      ctx.lineTo(cx + r, top);
      ctx.ellipse(cx, top, r, rimRy, 0, 0, Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();

      // print, column by column on the cylinder
      const step = Math.max(1, Math.round(W / 360));
      for (let px = -r; px < r; px += step) {
        const xm = Math.min(r - 0.0001, px + step / 2);
        const theta = Math.asin(xm / r);
        let phi = theta + this.rot;
        phi = Math.atan2(Math.sin(phi), Math.cos(phi)); // -PI..PI
        const arc = phi * r;
        const dx = arc + designW / 2;
        if (dx < 0 || dx > designW) continue;
        const colW = step / Math.max(0.12, Math.cos(theta));
        const sx = dx * scaleSrc;
        const sw = Math.max(1, colW * scaleSrc);
        ctx.drawImage(design, Math.min(design.width - 1, sx), 0, Math.min(sw, design.width - sx), design.height, cx + px, designTop, step + 0.75, designH);
      }

      // ceramic shading + gloss
      const shade = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
      shade.addColorStop(0, 'rgba(0,0,0,0.20)');
      shade.addColorStop(0.12, 'rgba(0,0,0,0.06)');
      shade.addColorStop(0.3, 'rgba(255,255,255,0.10)');
      shade.addColorStop(0.36, 'rgba(255,255,255,0.32)');
      shade.addColorStop(0.42, 'rgba(255,255,255,0.06)');
      shade.addColorStop(0.75, 'rgba(0,0,0,0.04)');
      shade.addColorStop(1, 'rgba(0,0,0,0.24)');
      ctx.fillStyle = shade;
      ctx.fillRect(cx - r, top - rimRy, bodyW, bodyH + rimRy * 2);
      ctx.restore();

      // rim: the opening with the inside wall (darker at the back) and a white lip
      ctx.save();
      const lip = Math.max(2, r * 0.045);
      ctx.beginPath();
      ctx.ellipse(cx, top, r, rimRy, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, top, r - lip, rimRy - lip * 0.55, 0, 0, Math.PI * 2);
      const inside = ctx.createLinearGradient(0, top - rimRy, 0, top + rimRy);
      inside.addColorStop(0, '#b9b9b9');
      inside.addColorStop(0.55, '#dadada');
      inside.addColorStop(1, '#f1f1f1');
      ctx.fillStyle = inside;
      ctx.fill();
      ctx.clip();
      // soft shadow cast by the front lip onto the inside
      const lipShadow = ctx.createLinearGradient(0, top + rimRy * 0.2, 0, top + rimRy);
      lipShadow.addColorStop(0, 'rgba(0,0,0,0)');
      lipShadow.addColorStop(1, 'rgba(0,0,0,0.10)');
      ctx.fillStyle = lipShadow;
      ctx.fillRect(cx - r, top - rimRy, r * 2, rimRy * 2);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, top, r, rimRy, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, W / 480);
      ctx.strokeStyle = 'rgba(0,0,0,0.13)';
      ctx.stroke();
      ctx.restore();

      // outline
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - r, top);
      ctx.lineTo(cx - r, top + bodyH);
      ctx.ellipse(cx, top + bodyH, r, rimRy, 0, Math.PI, 0, true);
      ctx.lineTo(cx + r, top);
      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.lineWidth = Math.max(1, W / 420);
      ctx.stroke();
      ctx.restore();

      if (hc >= 0) drawHandle(); // in front
    }
  }

  /* ---------- the configurator element ---------- */
  class BfMugConfigurator extends HTMLElement {
    connectedCallback() {
      this.params = {
        wind: 22,
        pattern: 'thermal',
        gust: 'punchy',
        dir: 90,
        shifty: false,
        swell: 1.2,
        startDay: 4,
        seed: (Math.random() * 1e9) | 0,
      };
      this.step = 0;
      this.maxStep = 0;
      this.steps = [...this.querySelectorAll('[data-step]')];
      this.design = document.createElement('canvas');
      this.design.width = 2400;
      this.design.height = Math.round((2400 * BASE_H) / BASE_W);
      this.fontReady = this.loadFont();

      const printCode = new URLSearchParams(window.location.search).get('print');
      if (printCode) {
        this.fontReady.then(() => this.initPrint(printCode));
        return;
      }

      this.mug = new MugView(this.querySelector('[data-mug]'), this.design);
      this.flat = this.querySelector('[data-flat]');
      this.buildCompass();
      this.bind();
      this.update();
      this.fontReady.then(() => this.update());
      this.goTo(0, true);
    }

    loadFont() {
      try {
        const face = new FontFace(FONT, `url(${this.dataset.fontUrl}) format('woff2')`, { weight: '100 900' });
        return face
          .load()
          .then((f) => document.fonts.add(f))
          .catch(() => {});
      } catch (e) {
        return Promise.resolve();
      }
    }

    $(sel) {
      return this.querySelector(sel);
    }

    $$(sel) {
      return [...this.querySelectorAll(sel)];
    }

    set(changes, { spin = false } = {}) {
      Object.assign(this.params, changes);
      if (spin) this.mug.spinTo(this.mug.base);
      this.scheduleUpdate();
    }

    scheduleUpdate() {
      if (this.pending) return;
      this.pending = true;
      requestAnimationFrame(() => {
        this.pending = false;
        this.update();
      });
    }

    update() {
      const p = this.params;
      this.data = generate(p);
      this.code = encode(this.data);
      drawDesign(this.design.getContext('2d'), this.data, this.design.width);
      if (this.mug) this.mug.dirty = true;
      this.drawFlat();
      this.syncUI();
    }

    drawFlat() {
      if (!this.flat) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round((this.flat.clientWidth || 600) * dpr);
      const h = Math.round((w * BASE_H) / BASE_W);
      if (this.flat.width !== w) this.flat.width = w;
      if (this.flat.height !== h) this.flat.height = h;
      const ctx = this.flat.getContext('2d');
      ctx.drawImage(this.design, 0, 0, w, h);
    }

    /* ----- UI wiring ----- */
    bind() {
      const windRange = this.$('[data-input="wind"]');
      windRange.addEventListener('input', () => this.set({ wind: +windRange.value }));
      this.$$('[data-wind]').forEach((b) => b.addEventListener('click', () => this.set({ wind: +b.dataset.wind }, { spin: true })));
      this.$$('[data-pattern]').forEach((b) => b.addEventListener('click', () => this.set({ pattern: b.dataset.pattern }, { spin: true })));
      this.$$('[data-gust]').forEach((b) => b.addEventListener('click', () => this.set({ gust: b.dataset.gust }, { spin: true })));
      this.$$('[data-dir]').forEach((b) => b.addEventListener('click', () => this.set({ dir: +b.dataset.dir }, { spin: true })));
      const shifty = this.$('[data-input="shifty"]');
      shifty.addEventListener('change', () => this.set({ shifty: shifty.checked }, { spin: true }));
      const swellRange = this.$('[data-input="swell"]');
      swellRange.addEventListener('input', () => this.set({ swell: +swellRange.value }));
      this.$$('[data-swell]').forEach((b) => b.addEventListener('click', () => this.set({ swell: +b.dataset.swell }, { spin: true })));
      this.$$('[data-start]').forEach((b) => b.addEventListener('click', () => this.set({ startDay: +b.dataset.start }, { spin: true })));
      this.$$('[data-remix]').forEach((b) =>
        b.addEventListener('click', () => {
          this.set({ seed: (Math.random() * 1e9) | 0 }, { spin: true });
          b.classList.remove('is-rolling');
          void b.offsetWidth;
          b.classList.add('is-rolling');
        })
      );

      this.$$('[data-next]').forEach((b) => b.addEventListener('click', () => this.goTo(this.step + 1)));
      this.$$('[data-back]').forEach((b) => b.addEventListener('click', () => this.goTo(this.step - 1)));
      this.$$('[data-goto]').forEach((b) =>
        b.addEventListener('click', () => {
          const target = +b.dataset.goto;
          if (target <= this.maxStep || b.hasAttribute('data-edit')) this.goTo(target);
        })
      );
      this.$$('[data-add]').forEach((b) => b.addEventListener('click', () => this.addToCart(b)));
      window.addEventListener('resize', () => this.drawFlat());
    }

    goTo(n, initial = false) {
      const last = this.steps.length - 1;
      n = Math.max(0, Math.min(last, n));
      this.step = n;
      this.maxStep = Math.max(this.maxStep, n);
      this.steps.forEach((s, i) => {
        s.hidden = i !== n;
        s.classList.toggle('is-active', i === n);
      });
      this.classList.toggle('is-final', n === last);
      this.$$('[data-progress] [data-goto]').forEach((b) => {
        const i = +b.dataset.goto;
        b.classList.toggle('is-current', i === n);
        b.classList.toggle('is-done', i < n || (i <= this.maxStep && i !== n));
        b.disabled = i > this.maxStep;
        if (i === n) b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      });
      const nextLabels = JSON.parse(this.dataset.nextLabels || '[]');
      this.$$('[data-next]').forEach((b) => {
        b.hidden = n === last;
        const label = b.querySelector('[data-next-label]');
        if (label && nextLabels[n]) label.textContent = nextLabels[n];
      });
      this.$$('[data-back]').forEach((b) => (b.hidden = n === 0));
      this.$$('[data-add-bar]').forEach((b) => (b.hidden = n !== last));
      if (n === last && !initial) this.mug.celebrate();
      requestAnimationFrame(() => this.drawFlat());
      if (!initial) {
        const panel = this.$('[data-panel]');
        const rect = panel.getBoundingClientRect();
        const mobile = window.matchMedia('(max-width: 989px)').matches;
        const stage = this.$('[data-stage]');
        const offset = mobile ? stage.getBoundingClientRect().height + 8 : 24;
        if (rect.top < offset || rect.top > window.innerHeight * 0.5) {
          window.scrollTo({ top: window.scrollY + rect.top - offset, behavior: 'smooth' });
        }
        const heading = this.steps[n].querySelector('h2');
        if (heading) heading.focus({ preventScroll: true });
      }
    }

    syncUI() {
      const p = this.params;
      const d = this.data;
      const out = (key, text) => this.$$(`[data-out="${key}"]`).forEach((el) => (el.textContent = text));
      const maxGust = Math.max(...d.gusts);

      // wind
      this.$('[data-input="wind"]').value = p.wind;
      out('wind', p.wind);
      out('wind-label', windLabel(p.wind));
      this.$$('[data-swatch="wind"]').forEach((el) => (el.style.background = windColor(p.wind)));
      this.$$('[data-wind]').forEach((b) => b.classList.toggle('is-selected', +b.dataset.wind === p.wind));
      this.$$('[data-pattern]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pattern === p.pattern)));
      // gusts
      out('gust-max', maxGust);
      this.$$('[data-gust]').forEach((b) => {
        const on = b.dataset.gust === p.gust;
        b.setAttribute('aria-checked', String(on));
        b.classList.toggle('is-selected', on);
        this.paintGustPreview(b, b.dataset.gust);
      });
      // direction
      out('dir', pointName(p.dir));
      out('dir-deg', Math.round(p.dir));
      out('dir-to', pointName(p.dir + 180));
      this.$$('[data-dir]').forEach((b) => b.classList.toggle('is-selected', +b.dataset.dir === p.dir));
      this.$('[data-input="shifty"]').checked = p.shifty;
      if (this.compassNeedle) {
        this.compassNeedle.setAttribute('transform', `rotate(${p.dir} 120 120)`);
        this.compass.setAttribute('aria-valuenow', String(Math.round(p.dir)));
        this.compass.setAttribute('aria-valuetext', `Wind from ${pointName(p.dir)}`);
      }
      // swell
      this.$('[data-input="swell"]').value = p.swell;
      out('swell', p.swell.toFixed(1));
      out('swell-label', swellLabel(p.swell));
      this.$$('[data-swell]').forEach((b) => b.classList.toggle('is-selected', Math.abs(+b.dataset.swell - p.swell) < 0.05));
      // days
      this.$$('[data-start]').forEach((b) => b.classList.toggle('is-selected', +b.dataset.start === p.startDay));
      // summary
      out('sum-wind', `${p.wind} kn · ${PATTERNS[p.pattern].toLowerCase()}`);
      out('sum-gust', `${GUSTS[p.gust].label} · up to ${maxGust} kn`);
      out('sum-dir', `From ${pointName(p.dir)}${p.shifty ? ' · shifty' : ''}`);
      out('sum-swell', `${p.swell.toFixed(1)} m · ${swellLabel(p.swell).toLowerCase()}`);
      out('sum-days', `${DAY_NAME[p.startDay]} → ${DAY_NAME[(p.startDay + 2) % 7]}`);
      out('design-id', designId(this.code));
      // range track fills
      const wr = this.$('[data-input="wind"]');
      wr.style.setProperty('--bfc-fill', `${((p.wind - +wr.min) / (+wr.max - +wr.min)) * 100}%`);
      const sr = this.$('[data-input="swell"]');
      sr.style.setProperty('--bfc-fill', `${((p.swell - +sr.min) / (+sr.max - +sr.min)) * 100}%`);
    }

    paintGustPreview(btn, level) {
      const cells = btn.querySelectorAll('[data-mini]');
      if (!cells.length) return;
      const w = this.params.wind;
      const shape = [0.82, 0.92, 1, 0.95, 0.86];
      const [g0, g1] = GUSTS[level].range;
      const mid = (g0 + g1) / 2;
      cells.forEach((c) => {
        const i = +c.dataset.i;
        const base = Math.max(1, Math.round(w * shape[i % 5]));
        const v = c.dataset.mini === 'wind' ? base : Math.round(base + mid * (0.8 + (i % 3) * 0.15));
        c.style.background = windColor(v);
        c.style.color = v >= 53 ? '#f1f1f1' : INK;
        c.textContent = v;
      });
    }

    buildCompass() {
      const host = this.$('[data-compass]');
      if (!host) return;
      const ns = 'http://www.w3.org/2000/svg';
      const el = (name, attrs, parent) => {
        const n = document.createElementNS(ns, name);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
        (parent || svg).appendChild(n);
        return n;
      };
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 240 240');
      svg.setAttribute('class', 'bfc__compass-svg');
      svg.setAttribute('role', 'slider');
      svg.setAttribute('tabindex', '0');
      svg.setAttribute('aria-label', 'Wind direction: where the wind comes from');
      svg.setAttribute('aria-valuemin', '0');
      svg.setAttribute('aria-valuemax', '337');
      el('circle', { cx: 120, cy: 120, r: 112, class: 'bfc__compass-ring' });
      el('circle', { cx: 120, cy: 120, r: 78, class: 'bfc__compass-inner' });
      for (let i = 0; i < 16; i++) {
        const major = i % 4 === 0;
        const a = (i * 22.5 * Math.PI) / 180;
        const r1 = major ? 98 : 103;
        el('line', {
          x1: 120 + Math.sin(a) * r1,
          y1: 120 - Math.cos(a) * r1,
          x2: 120 + Math.sin(a) * 110,
          y2: 120 - Math.cos(a) * 110,
          class: major ? 'bfc__tick bfc__tick--major' : 'bfc__tick',
        });
        if (i % 2 === 0) {
          const t = el('text', {
            x: 120 + Math.sin(a) * 88,
            y: 120 - Math.cos(a) * 88,
            class: major ? 'bfc__compass-label bfc__compass-label--major' : 'bfc__compass-label',
          });
          t.textContent = POINTS[i];
        }
      }
      // needle: a dot on the ring where the wind comes FROM + an arrow blowing into the centre
      const g = el('g', { class: 'bfc__needle' });
      el('circle', { cx: 120, cy: 9, r: 7.5, class: 'bfc__needle-dot' }, g);
      el('path', { d: 'M115 48 h10 v26 h11 l-16 24 l-16 -24 h11 z', class: 'bfc__needle-arrow' }, g);
      el('circle', { cx: 120, cy: 120, r: 5, class: 'bfc__needle-hub' });
      host.appendChild(svg);
      this.compass = svg;
      this.compassNeedle = g;

      const pick = (e) => {
        const rect = svg.getBoundingClientRect();
        const dx = e.clientX - (rect.left + rect.width / 2);
        const dy = e.clientY - (rect.top + rect.height / 2);
        if (Math.hypot(dx, dy) < rect.width * 0.08) return;
        const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        const snapped = (Math.round(deg / 22.5) * 22.5) % 360;
        if (snapped !== this.params.dir) this.set({ dir: snapped });
      };
      let down = false;
      svg.addEventListener('pointerdown', (e) => {
        down = true;
        svg.setPointerCapture(e.pointerId);
        pick(e);
      });
      svg.addEventListener('pointermove', (e) => down && pick(e));
      svg.addEventListener('pointerup', () => {
        down = false;
        this.mug.spinTo(this.mug.base);
      });
      svg.addEventListener('keydown', (e) => {
        const map = { ArrowRight: 22.5, ArrowUp: 22.5, ArrowLeft: -22.5, ArrowDown: -22.5 };
        if (!(e.key in map)) return;
        e.preventDefault();
        this.set({ dir: (this.params.dir + map[e.key] + 360) % 360 }, { spin: true });
      });
    }

    /* ----- cart ----- */
    buildProperties() {
      const p = this.params;
      const d = this.data;
      const props = {
        Wind: `${p.wind} kn peak · ${PATTERNS[p.pattern].toLowerCase()}`,
        Gusts: `${GUSTS[p.gust].label} · up to ${Math.max(...d.gusts)} kn`,
        Direction: `From ${pointName(p.dir)} (${Math.round(p.dir)}°)${p.shifty ? ' · shifty' : ''}`,
        Swell: `${p.swell.toFixed(1)} m`,
        Days: `${DAY_NAME[p.startDay]}–${DAY_NAME[(p.startDay + 2) % 7]}`,
      };
      const spot = (this.$('[data-input="spot"]')?.value || '').trim().slice(0, 60);
      if (spot) props.Spot = spot;
      props['Design ID'] = designId(this.code);
      props._design = this.code;
      const base = (this.dataset.shopUrl || window.location.origin) + (this.dataset.productUrl || window.location.pathname);
      props._print_file = `${base}?view=${this.dataset.view || 'configurator'}&print=${this.code}`;
      return props;
    }

    async addToCart(btn) {
      if (btn.getAttribute('aria-busy') === 'true') return;
      const error = this.$('[data-error]');
      error.hidden = true;
      btn.setAttribute('aria-busy', 'true');
      this.$$('[data-add]').forEach((b) => (b.disabled = true));
      try {
        const res = await fetch(`${(window.routes && window.routes.cart_add_url) || '/cart/add'}.js`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            items: [{ id: Number(this.dataset.variantId), quantity: 1, properties: this.buildProperties() }],
            sections: 'cart-drawer,cart-icon-bubble',
            sections_url: window.location.pathname,
          }),
        });
        const json = await res.json();
        if (!res.ok || json.status) throw new Error(json.description || json.message || 'Could not add to cart');
        // safety net: the print link also as an order attribute (always shown under "Additional details" in the admin)
        try {
          const props = this.buildProperties();
          await fetch(`${(window.routes && window.routes.cart_update_url) || '/cart/update'}.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ attributes: { [`Print file ${props['Design ID']}`]: props._print_file } }),
          });
        } catch (e) {
          /* the line item keeps the link anyway */
        }
        const drawer = document.querySelector('cart-drawer');
        if (drawer && json.sections && typeof drawer.renderContents === 'function') {
          drawer.classList.remove('is-empty');
          drawer.renderContents({ id: json.items && json.items[0] && json.items[0].id, sections: json.sections });
        } else {
          window.location.href = (window.routes && window.routes.cart_url) || '/cart';
        }
        this.$$('[data-added]').forEach((el) => (el.hidden = false));
      } catch (e) {
        error.textContent = e.message || 'Something went wrong. Please try again.';
        error.hidden = false;
      } finally {
        btn.removeAttribute('aria-busy');
        this.$$('[data-add]').forEach((b) => (b.disabled = false));
      }
    }

    /* ----- print mode: ?print=CODE (link stored on the order) ----- */
    initPrint(code) {
      this.classList.add('is-print');
      const box = this.$('[data-print]');
      box.hidden = false;
      const d = decode(code);
      if (!d) {
        box.querySelector('[data-print-body]').innerHTML = '<p>This design code is not valid.</p>';
        return;
      }
      const id = designId(code);
      box.querySelector('[data-print-id]').textContent = id;
      const preview = box.querySelector('[data-print-preview]');
      preview.width = 1688;
      preview.height = Math.round((1688 * BASE_H) / BASE_W);
      drawDesign(preview.getContext('2d'), d, preview.width);
      const s = slots(d.startDay);
      const rows = box.querySelector('[data-print-table]');
      rows.innerHTML =
        '<tr><th></th>' +
        s.map((x) => `<th>${DAY_SHORT[x.day]} ${String(x.hour).padStart(2, '0')}h</th>`).join('') +
        '</tr>' +
        [
          ['Wind', d.wind],
          ['Gusts', d.gusts],
          ['Dir (from)', d.dirs.map((v) => `${pointName(v)} ${v}°`)],
          ['Swell (m)', d.swell.map((v) => v.toFixed(1))],
        ]
          .map(([label, arr]) => `<tr><th>${label}</th>${arr.map((v) => `<td>${v}</td>`).join('')}</tr>`)
          .join('');
      box.querySelector('[data-download]').addEventListener('click', (e) => {
        const c = document.createElement('canvas');
        c.width = BASE_W;
        c.height = BASE_H;
        drawDesign(c.getContext('2d'), d, BASE_W, e.currentTarget.dataset.download === 'transparent');
        c.toBlob((blob) => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `brutalforce-custom-mug-${id}.png`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            URL.revokeObjectURL(a.href);
            a.remove();
          }, 1500);
        }, 'image/png');
      });
    }
  }

  customElements.define('bf-mug-configurator', BfMugConfigurator);
  // exposed for testing / tooling
  window.BfMugDesign = { generate, encode, decode, drawDesign, designId, MugView, BASE_W, BASE_H };
})();
