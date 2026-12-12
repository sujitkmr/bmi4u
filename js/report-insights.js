/* =========================================================
   REPORT-INSIGHTS.JS
   Builds the full, report-style PDFs (BMI Report, Diet Report,
   Diet Chart) with a proper multi-page layout:

     - branded header band and "Page X of Y" footer on every page
     - patient details strip
     - each result shown with its value AND a 2-3 line
       explanation of what it means
     - clean, aligned tables, tiles, scale bars and charts

   Everything is calculated from data the calculator already
   collects (height, weight, date of birth, gender) plus the
   name / mobile / email typed into the report popup. A short
   report history is kept in this browser's localStorage so
   later reports can show progress and a weight trend.

   No page UI is touched by this file: it only draws PDFs.

   Depends on: pdf-lib (window.PDFLib), bmi-calculator.js
   (window.GymBMI.lastResult incl. heightCm/weightKg/gender),
   patient-info-section.js (optional, for name/ID/dates).

   Exposes window.GymBMIInsights:
     prepare(lastResult)            -> insights (or null)
     render(pdfDoc, fonts, id, ins) -> draws the whole report
     commit(insights)               -> saves this report to history
   ========================================================= */

window.GymBMIInsights = (function () {

  // ---- page geometry -------------------------------------------------
  const PW = 595.28;
  const PH = 841.89;
  const M = 40;                 // side margin
  const W = PW - 2 * M;         // content width
  const HEADER_H = 70;
  const FOOTER_H = 46;
  const CONTENT_TOP = PH - HEADER_H - 22;
  const CONTENT_BOTTOM = FOOTER_H + 14;

  // ---- palette (matches the site's colours) -----------------------
  // Premium palette: deep navy + gold, with muted semantic colours.
  const C = {
    navy: [0.043, 0.122, 0.227],    // #0B1F3A
    navy2: [0.086, 0.196, 0.361],   // #16325C
    gold: [0.788, 0.635, 0.153],    // #C9A227
    goldSoft: [0.984, 0.965, 0.898],
    ink: [0.075, 0.094, 0.137],
    body: [0.239, 0.259, 0.302],
    muted: [0.455, 0.471, 0.502],
    rule: [0.878, 0.871, 0.847],
    soft: [0.980, 0.976, 0.965],
    tint: [0.984, 0.965, 0.898],
    white: [1, 1, 1],
    blue: [0.086, 0.196, 0.361],    // accent = navy2
    teal: [0.165, 0.498, 0.478],    // #2A7F7A
    green: [0.180, 0.545, 0.341],   // #2E8B57
    orange: [0.816, 0.549, 0.173],  // #D08C2C
    red: [0.722, 0.227, 0.227],     // #B83A3A
    track: [0.918, 0.910, 0.890]
  };
  const LOGO_BLUE = [0.071, 0.227, 0.478];     // #123a7a
  const LOGO_RED = [0.902, 0.282, 0.227];      // #e6483a
  const LOGO_RED_DARK = [0.761, 0.165, 0.122]; // #c22a1f
  const CAT = {
    underweight: { label: 'Underweight', color: [0.231, 0.431, 0.647], bg: [0.918, 0.941, 0.969] },
    normal: { label: 'Healthy Weight', color: C.green, bg: [0.910, 0.957, 0.929] },
    overweight: { label: 'Overweight', color: C.orange, bg: [0.988, 0.949, 0.886] },
    obese: { label: 'Obese', color: C.red, bg: [0.973, 0.918, 0.918] }
  };
  const CAT_ORDER = ['underweight', 'normal', 'overweight', 'obese'];

  const HISTORY_KEY = 'bmi4u.history.v1';
  const HISTORY_MAX = 50;
  const SAME_SESSION_MS = 60 * 60 * 1000;

  const ACTIVITY = [
    ['sedentary', 'Sedentary', 'Desk job, little or no exercise', 1.2],
    ['light', 'Lightly active', 'Light exercise 1-3 days a week', 1.375],
    ['moderate', 'Moderately active', 'Exercise 3-5 days a week', 1.55],
    ['active', 'Very active', 'Hard exercise 6-7 days a week', 1.725],
    ['extra', 'Extra active', 'Physical job plus daily training', 1.9]
  ];

  // ---- helpers ---------------------------------------------------------
  const r0 = (n) => Math.round(n);
  const r1 = (n) => Math.round(n * 10) / 10;
  const r10 = (n) => Math.round(n / 10) * 10;
  const f1 = (n) => r1(n).toFixed(1);
  const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
  const fmtInt = (n) => Math.round(n).toLocaleString('en-IN');
  const signed = (n, d = 1) => (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n).toFixed(d);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (d) => `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const fmtShort = (d) => `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
  const fmtDateTime = (d) => {
    const h = d.getHours() % 12 || 12;
    return `${fmtDate(d)}, ${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
  };
  const addDays = (d, n) => { const c = new Date(d.getTime()); c.setDate(c.getDate() + n); return c; };
  const bySex = (g, male, female) => (g === 'male' ? male : g === 'female' ? female : (male + female) / 2);
  const catKeyFor = (bmi) => (bmi < 18.5 ? 'underweight' : bmi < 25 ? 'normal' : bmi < 30 ? 'overweight' : 'obese');

  // Standard PDF fonts only encode WinAnsi characters.
  function safe(text) {
    return String(text == null ? '' : text)
      .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/→/g, '->')
      .replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
      .replace(/[^\x20-\x7E -ÿ–—•·…]/g, '?');
  }

  function readHistory() {
    try {
      const h = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(h) ? h.filter((e) => e && typeof e.ts === 'number' && e.weightKg > 0) : [];
    } catch (e) { return []; }
  }

  // ---- calculations ----------------------------------------------------
  function compute(r, history, now) {
    const h = r.heightCm, w = r.weightKg, age = r.age, g = r.gender;
    const hM = h / 100;
    const bmi = w / (hM * hM);
    const catKey = r.categoryKey || catKeyFor(bmi);
    const c = { r, h, w, age, g, bmi, catKey, now, minor: age < 18 };
    c.minHealthy = 18.5 * hM * hM;
    c.maxHealthy = 24.9 * hM * hM;
    c.bmiPrime = bmi / 25;
    c.ponderal = w / Math.pow(hM, 3);
    c.bsa = Math.sqrt((h * w) / 3600);
    c.lbm = bySex(g, 0.407 * w + 0.267 * h - 19.2, 0.252 * w + 0.473 * h - 48.3);
    c.asian = bmi < 18.5 ? 'Underweight' : bmi < 23 ? 'Normal' : bmi < 25 ? 'Overweight' : 'Obese';

    const x = Math.max(0, h / 2.54 - 60);
    c.ibwValid = h >= 152.4;
    c.ibw = [
      ['Devine (1974)', bySex(g, 50 + 2.3 * x, 45.5 + 2.3 * x), 'Most widely used in clinical practice'],
      ['Robinson (1983)', bySex(g, 52 + 1.9 * x, 49 + 1.7 * x), 'Refinement of Devine for modern data'],
      ['Miller (1983)', bySex(g, 56.2 + 1.41 * x, 53.1 + 1.36 * x), 'Gives higher values for shorter people'],
      ['Hamwi (1964)', bySex(g, 48 + 2.7 * x, 45.5 + 2.2 * x), 'Classic quick estimate used by dietitians'],
      ['BMI 22 (mid healthy range)', 22 * hM * hM, 'Weight at the centre of the healthy BMI band']
    ];

    c.bmr = bySex(g, 10 * w + 6.25 * h - 5 * age + 5, 10 * w + 6.25 * h - 5 * age - 161);
    c.maintain = r.calories || r10(c.bmr * 1.375);
    const floor = bySex(g, 1500, 1200);
    if (c.minor || catKey === 'normal') c.target = c.maintain;
    else if (catKey === 'underweight') c.target = c.maintain + 300;
    else c.target = Math.max(floor, c.maintain - 500);
    c.target = r10(c.target);
    c.proteinPerKg = catKey === 'normal' ? 1.2 : 1.6;
    c.protein = c.proteinPerKg * (catKey === 'overweight' || catKey === 'obese' ? Math.min(w, c.maxHealthy) : w);
    c.fat = (c.target * 0.25) / 9;
    c.carbs = Math.max(0, (c.target - c.protein * 4 - c.fat * 9) / 4);
    c.fibre = (c.target / 1000) * 14;
    c.sugarMax = (c.target * 0.10) / 4;
    c.sugarIdeal = (c.target * 0.05) / 4;

    if (!c.minor && w > c.maxHealthy) { c.paceKg = 0.5; c.paceWeeks = Math.ceil((w - c.maxHealthy) / 0.5); c.paceVerb = 'lose'; }
    else if (!c.minor && w < c.minHealthy) { c.paceKg = 0.25; c.paceWeeks = Math.ceil((c.minHealthy - w) / 0.25); c.paceVerb = 'gain'; }

    c.bodyFat = parseFloat(r.bodyFat);
    c.fatMass = w * c.bodyFat / 100;
    c.leanMass = w - c.fatMass;
    c.water = parseFloat(r.water) || w * 0.033;

    // history (ignore reports from this same sitting)
    const past = history.filter((e) => now.getTime() - e.ts > SAME_SESSION_MS);
    c.history = past;
    c.prev = past.length ? past[past.length - 1] : null;
    if (!c.minor && (w > c.maxHealthy || w < c.minHealthy)) {
      const goal = w > c.maxHealthy ? c.maxHealthy : c.minHealthy;
      const startW = past.length ? past[0].weightKg : w;
      const total = startW - goal;
      const pct = Math.abs(total) < 0.1 ? 0 : Math.max(0, Math.min(100, ((startW - w) / total) * 100));
      c.progress = { startW, startDate: past.length ? new Date(past[0].ts) : now, goal, pct, remaining: Math.abs(w - goal) };
    }
    return c;
  }

  // ---- explanatory text -------------------------------------------------
  const MEANING = {
    underweight: 'Your BMI is below the healthy range. This can mean your body is not getting enough energy or nutrients, which may weaken immunity, bones and muscles. A gradual increase in nutritious food, together with strength exercise, is usually the best way forward.',
    normal: 'Your BMI is in the healthy range for your height. People in this range have the lowest risk of weight-related illness. Keep it steady with regular activity, balanced meals and good sleep.',
    overweight: 'Your BMI is above the healthy range. Extra weight, especially around the waist, raises the chance of high blood pressure, diabetes and heart disease. Losing even 5-10% of your weight can bring real health benefits.',
    obese: 'Your BMI is well above the healthy range. This carries a high risk of type 2 diabetes, heart disease, high blood pressure, sleep apnoea and joint problems. A steady, supervised plan of diet and activity can lower these risks significantly.'
  };
  const RISK = {
    underweight: ['Low (other risks raised)', 'Being underweight is linked to nutrient deficiencies, low bone density (osteoporosis), anaemia, weaker immunity, fatigue and, for women, irregular periods. Recovery from illness can also be slower.'],
    normal: ['Average (lowest)', 'Your risk of weight-related disease is the lowest of all groups. Regular check-ups for blood pressure, sugar and cholesterol are still worthwhile, as BMI does not show everything.'],
    overweight: ['Increased', 'Being overweight increases the risk of high blood pressure, type 2 diabetes, high cholesterol, fatty liver and wear on the knees and hips. Fat stored around the waist is the most harmful kind.'],
    obese: ['Moderate to very high', 'Obesity strongly raises the risk of type 2 diabetes, heart disease, stroke, high blood pressure, sleep apnoea, fatty liver, some cancers and joint problems. Medical guidance is recommended.']
  };
  const MEALS = [
    ['Breakfast', '8:00 AM', 0.25, 'Vegetable poha or 2 besan chillas with curd', '2-egg omelette with 2 slices whole-wheat toast'],
    ['Mid-morning', '11:00 AM', 0.10, '1 fruit and a small handful of nuts', '1 fruit and a small handful of nuts'],
    ['Lunch', '1:30 PM', 0.30, '2 rotis, dal, seasonal sabzi, salad and curd', '1 cup rice or 2 rotis, chicken or fish curry, salad'],
    ['Evening snack', '5:00 PM', 0.10, 'Roasted chana or sprouts chaat, green tea', '1 boiled egg or buttermilk with roasted chana'],
    ['Dinner', '8:00 PM', 0.25, '2 rotis, paneer or dal curry, vegetables', '2 rotis, grilled chicken or fish, vegetables']
  ];
  const WATER = ['7 AM', '9 AM', '11 AM', '1 PM', '3 PM', '5 PM', '7 PM', '9 PM'];

  // ---- prepare / commit -----------------------------------------------------
  function prepare(lastResult) {
    if (!lastResult || !(lastResult.heightCm > 0) || !(lastResult.weightKg > 0)) return null;
    const now = new Date();
    const calc = compute(lastResult, readHistory(), now);
    let info = {};
    try {
      if (window.GymBMIPatientInfoSection) info = window.GymBMIPatientInfoSection.getPatientInfo();
    } catch (e) { info = {}; }
    calc.info = info;
    return { calc };
  }

  function commit(insights) {
    if (!insights) return;
    const c = insights.calc;
    const history = readHistory();
    const entry = { ts: c.now.getTime(), weightKg: r1(c.w), bmi: r1(c.bmi), bodyFat: isNaN(c.bodyFat) ? undefined : c.bodyFat };
    const last = history[history.length - 1];
    if (last && entry.ts - last.ts < SAME_SESSION_MS) history[history.length - 1] = Object.assign(entry, { ts: last.ts });
    else history.push(entry);
    try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-HISTORY_MAX))); } catch (e) { /* optional */ }
  }

  // ---- layout engine ------------------------------------------------------
  function createLayout(pdfDoc, font, bold, title, stamp) {
    const { rgb } = window.PDFLib;
    const col = (c) => rgb(c[0], c[1], c[2]);
    const L = { page: null, y: 0 };
    const setTitle = (t) => { title = t; };

    function text(str, x, y, size, opts = {}) {
      L.page.drawText(safe(str), { x, y, size, font: opts.bold ? bold : font, color: col(opts.color || C.ink) });
    }
    function width(str, size, isBold) { return (isBold ? bold : font).widthOfTextAtSize(safe(str), size); }
    function wrap(str, size, maxW, isBold) {
      const f = isBold ? bold : font;
      const out = [];
      safe(str).split('\n').forEach((para) => {
        let line = '';
        para.split(' ').forEach((word) => {
          const test = line ? `${line} ${word}` : word;
          if (f.widthOfTextAtSize(test, size) > maxW && line) { out.push(line); line = word; } else line = test;
        });
        out.push(line);
      });
      return out;
    }
    function fit(str, size, maxW, isBold) {
      let s = safe(str);
      if (width(s, size, isBold) <= maxW) return s;
      while (s.length > 1 && width(s + '...', size, isBold) > maxW) s = s.slice(0, -1);
      return s + '...';
    }
    function rect(x, y, w, h, fill, border) {
      const o = { x, y, width: w, height: h };
      if (fill) o.color = col(fill);
      if (border) { o.borderColor = col(border); o.borderWidth = 0.7; }
      L.page.drawRectangle(o);
    }
    function line(x1, y1, x2, y2, c, t = 0.7) {
      L.page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: col(c) });
    }

    // The BMI4U wordmark: identical on every page of every report.
    function drawLogo(x, baseline) {
      const size = 22;
      const wB = width('BMI', size, true);
      const w4 = width('4U', size, true);
      // Original site colours: "BMI" dark blue #123a7a, "4U" red #e6483a
      // with a red underline mark (see css/logo.css).
      text('BMI', x, baseline, size, { bold: true, color: LOGO_BLUE });
      text('4U', x + wB + 1, baseline, size, { bold: true, color: LOGO_RED });
      rect(x + wB + 2, baseline - 4.5, w4 - 2, 1.6, LOGO_RED_DARK);
    }

    function newPage() {
      L.page = pdfDoc.addPage([PW, PH]);
      // header band
      // White header so the brand logo keeps its original colours.
      rect(0, PH - HEADER_H, PW, 2.5, C.navy);
      rect(0, PH - HEADER_H - 1.2, PW, 1.2, C.gold);
      drawLogo(M, PH - 38);
      text('PERSONAL HEALTH REPORT  ·  BMI4U.COM', M, PH - 55, 7.5, { bold: true, color: C.muted });
      const t = title.toUpperCase();
      text(t, PW - M - width(t, 13, true), PH - 36, 13, { bold: true, color: C.navy });
      const ds = `Date & time: ${stamp}`;
      text(ds, PW - M - width(ds, 8.5), PH - 54, 8.5, { color: C.muted });
      L.y = CONTENT_TOP;
    }
    function ensure(h) { if (L.y - h < CONTENT_BOTTOM) newPage(); }

    function footers(meta) {
      const pages = pdfDoc.getPages();
      pages.forEach((p, i) => {
        L.page = p;
        line(M, FOOTER_H, PW - M, FOOTER_H, C.rule);
        text('This report is a screening estimate, not a medical diagnosis. Consult a doctor for personalised advice.', M, FOOTER_H - 14, 7.5, { color: C.muted });
        text(`Report ID: ${meta.reportId}  ·  Generated: ${meta.generated}`, M, FOOTER_H - 25, 7.5, { color: C.muted });
        const pg = `Page ${i + 1} of ${pages.length}`;
        text(pg, PW - M - width(pg, 8, true), FOOTER_H - 14, 8, { bold: true, color: C.navy });
        rect(M, FOOTER_H - 2, 40, 2, C.gold);
      });
    }

    // --- components ---
    function section(title, subtitle) {
      ensure(150); // keep a heading together with the start of its content
      L.y -= 6;
      rect(M, L.y - 14, 3.5, 15, C.gold);
      text(title, M + 11, L.y - 12, 13, { bold: true, color: C.navy });
      L.y -= 22;
      if (subtitle) {
        wrap(subtitle, 9, W).forEach((ln) => { text(ln, M, L.y - 9, 9, { color: C.muted }); L.y -= 12.5; });
      }
      L.y -= 6;
    }

    function para(str, opts = {}) {
      const size = opts.size || 9.5;
      const lh = size * 1.45;
      const lines = wrap(str, size, opts.width || W);
      ensure(lines.length * lh + 4);
      lines.forEach((ln) => { text(ln, opts.x || M, L.y - size, size, { color: opts.color || C.body }); L.y -= lh; });
      L.y -= opts.after == null ? 6 : opts.after;
    }

    function bullets(items) {
      items.forEach((it) => {
        const lines = wrap(it, 9.5, W - 16);
        ensure(lines.length * 14 + 2);
        L.page.drawCircle({ x: M + 4, y: L.y - 6.5, size: 1.8, color: col(C.blue) });
        lines.forEach((ln) => { text(ln, M + 14, L.y - 9.5, 9.5, { color: C.body }); L.y -= 14; });
        L.y -= 2;
      });
      L.y -= 6;
    }

    function patientStrip(cells) {
      // Row 1: 4 equal columns. Row 2: Mobile | Email (2 columns wide) | Report date & time.
      const h = 82;
      ensure(h + 10);
      rect(M, L.y - h, W, h, C.soft, C.rule);
      const cw = W / 4;
      const layout = [[0, 1], [1, 1], [2, 1], [3, 1], [0, 1], [1, 2], [3, 1]];
      cells.slice(0, 7).forEach(([label, value], i) => {
        const [colIdx, span] = layout[i];
        const cx = M + colIdx * cw + 12;
        const cy = L.y - 10 - (i < 4 ? 0 : 41);
        text(label.toUpperCase(), cx, cy - 7, 7, { bold: true, color: C.muted });
        text(fit(value, 9.5, cw * span - 18, true), cx, cy - 20, 9.5, { bold: true, color: C.ink });
      });
      for (let k = 1; k < 4; k++) line(M + k * cw, L.y - 6, M + k * cw, L.y - h / 2 - 1, C.rule, 0.5);
      [1, 3].forEach((k) => line(M + k * cw, L.y - h / 2 + 1, M + k * cw, L.y - h + 6, C.rule, 0.5));
      line(M + 8, L.y - h / 2, M + W - 8, L.y - h / 2, C.rule, 0.5);
      L.y -= h + 14;
    }

    function pill(label, x, yTop, colr) {
      const w = width(label, 9, true) + 18;
      rect(x, yTop - 17, w, 17, colr);
      text(label, x + 9, yTop - 12, 9, { bold: true, color: C.white });
      return w;
    }

    function scaleBar(x, yTop, w, bmi) {
      const lo = 15, hi = 40, cuts = [15, 18.5, 25, 30, 40];
      const xFor = (v) => x + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * w;
      const barH = 16;
      const by = yTop - 20;                 // top edge of the bar
      // segments with their names inside, in white
      CAT_ORDER.forEach((k, i) => {
        const x0 = xFor(cuts[i]), x1 = xFor(cuts[i + 1]);
        rect(x0, by - barH, x1 - x0, barH, CAT[k].color);
        const nm = k === 'normal' ? 'Healthy' : k === 'underweight' ? 'Under' : CAT[k].label;
        if (width(nm, 7.5, true) + 6 < x1 - x0) text(nm, (x0 + x1) / 2 - width(nm, 7.5, true) / 2, by - barH + 5, 7.5, { bold: true, color: C.white });
      });
      // boundary values under the bar, exactly at each boundary
      [18.5, 25, 30].forEach((v) => {
        const t = String(v);
        line(xFor(v), by - barH, xFor(v), by - barH - 3, C.muted, 0.6);
        text(t, xFor(v) - width(t, 7) / 2, by - barH - 11, 7, { color: C.muted });
      });
      // marker: label above, triangle-like pin and a line through the bar
      const mx = xFor(bmi);
      const lbl = `You: ${f1(bmi)}`;
      const lw = width(lbl, 8.5, true);
      const lx = Math.min(x + w - lw, Math.max(x, mx - lw / 2));
      text(lbl, lx, yTop - 5, 8.5, { bold: true, color: C.ink });
      // pin sits above the bar and a notch below it, so segment labels stay readable
      line(mx, by + 6, mx, by + 0.5, C.ink, 1.8);
      L.page.drawCircle({ x: mx, y: by + 6, size: 2.6, color: col(C.ink) });
      line(mx, by - barH - 0.5, mx, by - barH - 5, C.ink, 1.8);
      return 20 + barH + 18;
    }

    function hero(c) {
      const cat = CAT[c.catKey];
      const leftW = 150;
      const rightX = M + leftW + 18;
      const rightW = W - leftW - 30;
      const meaning = wrap(MEANING[c.catKey], 9.2, rightW);
      const h = Math.max(128, 97 + meaning.length * 13);
      ensure(h + 10);
      rect(M, L.y - h, W, h, C.white, C.rule);
      rect(M, L.y - h, leftW, h, cat.bg);
      text('YOUR BMI', M + 16, L.y - 22, 8, { bold: true, color: C.muted });
      text(f1(c.bmi), M + 16, L.y - 60, 36, { bold: true, color: cat.color });
      text('kg/m²', M + 18 + width(f1(c.bmi), 36, true), L.y - 60, 9, { color: C.muted });
      pill(cat.label, M + 16, L.y - 72, cat.color);
      text('Healthy BMI: 18.5 – 24.9', M + 16, L.y - 106, 8, { color: C.body });
      const used = scaleBar(rightX, L.y - 10, rightW, c.bmi);
      let ty = L.y - 10 - used - 4;
      text('What this means', rightX, ty - 9, 9.5, { bold: true, color: C.navy });
      ty -= 15;
      meaning.forEach((ln) => { text(ln, rightX, ty - 9.2, 9.2, { color: C.body }); ty -= 13; });
      L.y -= h + 16;
    }

    // tiles: [{label, value, note, color}], cols
    function tiles(items, cols = 3) {
      const gap = 10;
      const tw = (W - gap * (cols - 1)) / cols;
      for (let i = 0; i < items.length; i += cols) {
        const row = items.slice(i, i + cols);
        const notes = row.map((t) => wrap(t.note || '', 8.2, tw - 20));
        const h = 48 + Math.max(...notes.map((n) => n.length)) * 11 + 8;
        ensure(h + gap);
        row.forEach((t, j) => {
          const x = M + j * (tw + gap);
          rect(x, L.y - h, tw, h, C.soft, C.rule);
          rect(x, L.y - h, 3, h, t.color || C.blue);
          text(t.label.toUpperCase(), x + 12, L.y - 15, 7, { bold: true, color: C.muted });
          text(fit(t.value, 14, tw - 22, true), x + 12, L.y - 35, 14, { bold: true, color: C.ink });
          notes[j].forEach((ln, k) => text(ln, x + 12, L.y - 52 - k * 11, 8.2, { color: C.body }));
        });
        L.y -= h + gap;
      }
      L.y -= 6;
    }

    // table: head[], rows[][], widths (fractions), align[] ('l'|'r'|'c'), highlight index
    function table(head, rows, widths, opts = {}) {
      const ws = widths.map((f) => f * W);
      const align = opts.align || head.map(() => 'l');
      const size = 8.8;
      const drawRow = (cells, kind) => {
        const isHead = kind === 'head';
        const lines = cells.map((cell, i) => wrap(cell, size, ws[i] - 16, isHead || kind === 'hl'));
        const h = Math.max(isHead ? 0 : (opts.minRowH || 0), Math.max(...lines.map((l) => l.length)) * 11.5 + 11);
        if (L.y - h < CONTENT_BOTTOM) { newPage(); if (!isHead && opts.repeatHead !== false) drawRow(head, 'head'); }
        if (isHead) rect(M, L.y - h, W, h, C.navy);
        else if (kind === 'hl') rect(M, L.y - h, W, h, opts.hlColor || C.tint);
        else if (kind === 'alt') rect(M, L.y - h, W, h, C.soft);
        line(M, L.y - h, M + W, L.y - h, C.rule, 0.6);
        let x = M;
        lines.forEach((ls, i) => {
          ls.forEach((ln, k) => {
            const tw = width(ln, size, isHead || kind === 'hl');
            const tx = align[i] === 'r' ? x + ws[i] - 8 - tw : align[i] === 'c' ? x + ws[i] / 2 - tw / 2 : x + 8;
            text(ln, tx, L.y - 14 - k * 11.5, size, { bold: isHead || kind === 'hl', color: isHead ? C.white : C.ink });
          });
          x += ws[i];
        });
        L.y -= h;
      };
      ensure(60);
      drawRow(head, 'head');
      rows.forEach((row, i) => drawRow(row, i === opts.highlight ? 'hl' : (i % 2 ? 'alt' : 'body')));
      L.y -= 14;
    }

    function callout(title, body, colr, bg) {
      const lines = wrap(body, 9.2, W - 30);
      const h = 30 + lines.length * 13 + 6;
      ensure(h + 8);
      rect(M, L.y - h, W, h, bg || C.tint);
      rect(M, L.y - h, 4, h, colr || C.blue);
      text(title, M + 16, L.y - 17, 10.5, { bold: true, color: colr || C.navy });
      lines.forEach((ln, k) => text(ln, M + 16, L.y - 33 - k * 13, 9.2, { color: C.body }));
      L.y -= h + 14;
    }

    function stackBar(parts) {
      ensure(40);
      const total = parts.reduce((s, p) => s + p[1], 0);
      if (total <= 0) return;
      let x = M;
      const h = 16;
      parts.forEach(([name, val, colr]) => {
        const w = (val / total) * W;
        rect(x, L.y - h, w, h, colr);
        const lbl = `${name} ${Math.round((val / total) * 100)}%`;
        if (width(lbl, 8, true) + 8 < w) text(lbl, x + w / 2 - width(lbl, 8, true) / 2, L.y - 11, 8, { bold: true, color: C.white });
        x += w;
      });
      L.y -= h + 16;
    }

    function progressBar(pct, label) {
      ensure(50);
      const h = 12;
      rect(M, L.y - h, W, h, C.track);
      if (pct > 0) rect(M, L.y - h, (Math.min(100, pct) / 100) * W, h, C.green);
      const t = `${r0(pct)}%`;
      text(t, M + W - width(t, 8, true) - 6, L.y - 9, 8, { bold: true, color: C.ink });
      L.y -= h + 6;
      para(label, { size: 9 });
    }

    function trendChart(points) {
      const h = 150;
      ensure(h + 16);
      rect(M, L.y - h, W, h, C.white, C.rule);
      const left = M + 40, right = M + W - 20, top = L.y - 22, bottom = L.y - h + 34;
      let lo = Math.min(...points.map((p) => p.weight)), hi = Math.max(...points.map((p) => p.weight));
      if (hi - lo < 2) { lo -= 1; hi += 1; }
      const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
      text('Weight (kg)', M + 10, L.y - 14, 7.5, { bold: true, color: C.muted });
      [0, 0.5, 1].forEach((f) => {
        const gy = bottom + f * (top - bottom);
        line(left, gy, right, gy, C.rule, 0.5);
        const t = f1(lo + f * (hi - lo));
        text(t, left - 6 - width(t, 7.5), gy - 3, 7.5, { color: C.muted });
      });
      const step = points.length > 1 ? (right - left - 24) / (points.length - 1) : 0;
      const pts = points.map((p, k) => [left + 12 + k * step, bottom + ((p.weight - lo) / (hi - lo)) * (top - bottom)]);
      for (let k = 1; k < pts.length; k++) line(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], C.blue, 1.8);
      pts.forEach(([x, y], k) => {
        L.page.drawCircle({ x, y, size: 3, color: col(C.blue) });
        const v = f1(points[k].weight);
        text(v, x - width(v, 7.5, true) / 2, y + 7, 7.5, { bold: true, color: C.ink });
        const d = fmtShort(points[k].date);
        text(d, x - width(d, 7) / 2, bottom - 14, 7, { color: C.muted });
        const b = `BMI ${f1(points[k].bmi)}`;
        text(b, x - width(b, 6.5) / 2, bottom - 23, 6.5, { color: C.muted });
      });
      L.y -= h + 14;
    }

    // --- charts ---
    // Filled ring segment (angles in degrees, clockwise from 12 o'clock).
    function ring(cx, cy, rO, rI, a0, a1, colr) {
      if (a1 - a0 <= 0.01) return;
      const steps = Math.max(2, Math.ceil((a1 - a0) / 3));
      const pt = (r, a) => {
        const rad = (a - 90) * Math.PI / 180;
        return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
      };
      let d = '';
      for (let i = 0; i <= steps; i++) {
        const [x, y] = pt(rO, a0 + (a1 - a0) * i / steps);
        d += `${i ? 'L' : 'M'}${x.toFixed(2)} ${(-y).toFixed(2)} `;
      }
      for (let i = steps; i >= 0; i--) {
        const [x, y] = pt(rI, a0 + (a1 - a0) * i / steps);
        d += `L${x.toFixed(2)} ${(-y).toFixed(2)} `;
      }
      L.page.drawSvgPath(d + 'Z', { x: 0, y: 0, color: col(colr) });
    }

    // Donut with centre label and a legend on the right.
    // parts: [[label, value, color, detail]]
    function donut(parts, big, small, opts = {}) {
      const h = opts.height || 136;
      ensure(h + 10);
      const total = parts.reduce((t, p) => t + p[1], 0) || 1;
      const cx = M + 72, cy = L.y - h / 2;
      const rO = 56, rI = 36;
      let a = 0;
      ring(cx, cy, rO, rI, 0, 360, C.track);
      parts.forEach((p) => { const sweep = (p[1] / total) * 360; ring(cx, cy, rO, rI, a, a + sweep - (parts.length > 1 ? 0.8 : 0), p[2]); a += sweep; });
      text(big, cx - width(big, 13, true) / 2, cy - 2, 13, { bold: true, color: C.navy });
      text(small, cx - width(small, 7, true) / 2, cy - 13, 7, { bold: true, color: C.muted });
      const lx = M + 160;
      const rowH = Math.min(24, (h - 16) / parts.length);
      let ly = L.y - (h - parts.length * rowH) / 2;
      parts.forEach((p) => {
        rect(lx, ly - 11, 9, 9, p[2]);
        text(p[0], lx + 16, ly - 10, 9.5, { bold: true, color: C.ink });
        const pct = `${Math.round((p[1] / total) * 100)}%`;
        text(pct, lx + 150, ly - 10, 9.5, { bold: true, color: C.navy });
        if (p[3]) text(p[3], lx + 195, ly - 10, 9, { color: C.body });
        line(lx, ly - rowH + 6, M + W, ly - rowH + 6, C.rule, 0.4);
        ly -= rowH;
      });
      L.y -= h + 12;
    }

    // Horizontal bar chart. rows: [{label, sub, value, display, color}]
    function hbars(rows, opts = {}) {
      const labelW = opts.labelW || 150;
      const rowH = rows.some((r) => r.sub) ? 30 : 22;
      const h = rows.length * rowH + 16;
      ensure(h + 10);
      rect(M, L.y - h, W, h, C.white, C.rule);
      const x0 = M + labelW, x1 = M + W - 70;
      const max = opts.max || Math.max(...rows.map((r) => r.value)) * 1.05;
      const min = opts.min || 0;
      let y = L.y - 8;
      rows.forEach((r) => {
        const mid = y - rowH / 2;
        text(fit(r.label, 9, labelW - 20, true), M + 12, r.sub ? mid + 1 : mid - 3, 9, { bold: true, color: C.ink });
        if (r.sub) text(fit(r.sub, 7.5, labelW - 20), M + 12, mid - 9, 7.5, { color: C.muted });
        rect(x0, mid - 5, x1 - x0, 10, C.track);
        const bw = Math.max(2, ((Math.max(min, r.value) - min) / (max - min)) * (x1 - x0));
        rect(x0, mid - 5, Math.min(bw, x1 - x0), 10, r.color || C.navy2);
        text(r.display, x1 + 8, mid - 3, 9, { bold: true, color: r.color === C.gold ? C.navy : C.ink });
        y -= rowH;
      });
      if (opts.marker) {
        const mx = x0 + ((opts.marker.value - min) / (max - min)) * (x1 - x0);
        line(mx, L.y - 6, mx, L.y - h + 6, C.gold, 1.4);
        const t = opts.marker.label;
        text(t, Math.min(x1 - width(t, 7, true), mx + 3), L.y - h + 8, 7, { bold: true, color: C.gold });
      }
      L.y -= h + 14;
    }

    // Vertical column chart. cols: [{label, value, display, color}]
    function columns(cols, opts = {}) {
      const h = opts.height || 150;
      ensure(h + 10);
      rect(M, L.y - h, W, h, C.white, C.rule);
      const top = L.y - 24, bottom = L.y - h + 30;
      const max = opts.max || Math.max(...cols.map((c) => c.value)) || 1;
      const slot = (W - 40) / cols.length;
      const bw = Math.min(34, slot * 0.55);
      if (opts.goal) {
        const gy = bottom + (opts.goal.value / max) * (top - bottom);
        line(M + 14, gy, M + W - 14, gy, C.gold, 1);
        text(opts.goal.label, M + 16, gy + 3, 7, { bold: true, color: C.gold });
      }
      line(M + 14, bottom, M + W - 14, bottom, C.rule, 0.8);
      cols.forEach((c, i) => {
        const cx = M + 20 + slot * i + slot / 2;
        const bh = (c.value / max) * (top - bottom);
        rect(cx - bw / 2, bottom, bw, Math.max(1, bh), c.color || C.navy2);
        text(c.display, cx - width(c.display, 7.5, true) / 2, bottom + bh + 4, 7.5, { bold: true, color: C.ink });
        text(c.label, cx - width(c.label, 7.5) / 2, bottom - 12, 7.5, { color: C.muted });
        if (c.sub) text(c.sub, cx - width(c.sub, 6.5) / 2, bottom - 21, 6.5, { color: C.muted });
      });
      L.y -= h + 14;
    }

    return { L, setTitle, prim: { text, rect, line, width, fit, wrap }, newPage, ensure, footers, donut, hbars, columns, section, para, bullets, patientStrip, hero, tiles, table, callout, stackBar, progressBar, trendChart };
  }

  // ---- report builders --------------------------------------------------
  function patientCells(c) {
    const i = c.info || {};
    const g = c.g ? c.g.charAt(0).toUpperCase() + c.g.slice(1) : '—';
    return [
      ['Name', i.name || '—'],
      ['Age / Gender', `${c.age} years / ${g}`],
      ['Height', `${f1(c.h)} cm`],
      ['Weight', `${f1(c.w)} kg`],
      ['Mobile', i.mobile || '—'],
      ['Email', i.email || '—'],
      ['Report Date & Time', fmtDateTime(c.now)],
      ['Next Check-up', fmtDate(addDays(c.now, 90))]
    ];
  }

  function buildBmi(D, c) {
    buildSummary(D, c);
    D.newPage();
    D.patientStrip(patientCells(c));
    D.section('Your BMI Result', 'Body Mass Index (BMI) compares your weight with your height. It is the standard first check doctors use to screen for weight-related health risk.');
    D.hero(c);
    const risk = RISK[c.catKey];
    D.callout(`Health risk: ${risk[0]}`, risk[1], CAT[c.catKey].color, CAT[c.catKey].bg);

    let gapNote;
    if (c.w > c.maxHealthy) gapNote = `You are about ${f1(c.w - c.maxHealthy)} kg above this range. Reaching it lowers weight-related risk.`;
    else if (c.w < c.minHealthy) gapNote = `You are about ${f1(c.minHealthy - c.w)} kg below this range. Gaining gradually is recommended.`;
    else gapNote = 'You are within this range. Aim to stay inside it as you age.';
    D.section('Key Body Measures', 'Calculated from your height, weight, age and gender.');
    D.tiles([
      { label: 'Healthy Weight Range', value: `${r0(c.minHealthy)} – ${r0(c.maxHealthy)} kg`, note: `The weight range that gives a healthy BMI (18.5-24.9) at your height. ${gapNote}`, color: C.green },
      { label: 'BMI Prime', value: f2(c.bmiPrime), note: 'Your BMI divided by 25, the upper healthy limit. A value from 0.74 to 0.99 is healthy; 1.00 or more means overweight.' },
      { label: 'Asian BMI Category', value: c.asian, note: 'Asian and Indian guidelines use lower cut-offs (overweight from 23, obese from 25) because health risks begin at a lower BMI.', color: CAT[catKeyFor(c.bmi < 23 ? c.bmi : c.bmi < 25 ? 26 : 31)].color },
      { label: 'Ponderal Index', value: `${f1(c.ponderal)} kg/m³`, note: 'Like BMI but uses height cubed, so it is fairer for very tall or short people. A typical adult value is 11 to 15.' },
      { label: 'Body Surface Area', value: `${f2(c.bsa)} m²`, note: 'The total outer surface of your body (Mosteller formula). Doctors use it to dose some medicines and judge metabolism.' },
      { label: 'Lean Body Mass', value: `${f1(c.lbm)} kg`, note: 'Your weight without body fat: muscle, bone, organs and water (Boer formula). More lean mass means a higher metabolism.' }
    ]);

    D.newPage();
    D.section('Ideal Body Weight', 'Medical formulas estimate an ideal weight for your height and gender. They differ slightly, so treat the spread as a target zone rather than one exact number.');
    if (c.ibwValid) {
      D.table(['Formula', 'About this formula', 'Ideal weight', 'You vs ideal'],
        c.ibw.map(([n, v, note]) => [n, note, `${f1(v)} kg`, `${signed(c.w - v)} kg`]),
        [0.27, 0.43, 0.15, 0.15], { align: ['l', 'l', 'r', 'r'] });
      const vals = c.ibw.map((x) => x[1]).concat([c.w]);
      D.para('Your current weight (gold) compared with each ideal-weight estimate:', { size: 9.2, after: 4 });
      D.hbars(c.ibw.map(([n, v]) => ({ label: n, value: v, display: `${f1(v)} kg`, color: C.navy2 }))
        .concat([{ label: 'Your weight', value: c.w, display: `${f1(c.w)} kg`, color: C.gold }]),
        { min: Math.floor((Math.min(...vals) * 0.7) / 5) * 5, max: Math.max(...vals) * 1.04 });
    } else {
      D.table(['Reference', 'Ideal weight'], [['BMI 22 (mid healthy range)', `${f1(c.ibw[4][1])} kg`]], [0.7, 0.3], { align: ['l', 'r'] });
      D.para('The classic ideal-weight formulas are designed for heights of 152 cm (5 ft) and above, so only the BMI-based value is shown.', { size: 8.5, color: C.muted });
    }

    D.section('Health Risk Assessment', 'Risk of weight-related disease by BMI group, based on World Health Organization guidance. Your group is highlighted.');
    bmiBand(D, c);
    D.table(['BMI group', 'BMI (global)', 'BMI (Asian)', 'Risk of related disease'], [
      ['Underweight', 'Below 18.5', 'Below 18.5', RISK.underweight[0]],
      ['Healthy weight', '18.5 – 24.9', '18.5 – 22.9', RISK.normal[0]],
      ['Overweight', '25.0 – 29.9', '23.0 – 24.9', RISK.overweight[0]],
      ['Obese', '30.0 and above', '25.0 and above', RISK.obese[0]]
    ], [0.25, 0.22, 0.22, 0.31], { highlight: CAT_ORDER.indexOf(c.catKey), hlColor: CAT[c.catKey].bg });

    D.section('Age and BMI');
    if (c.minor) D.para('For anyone under 18, BMI should be read against age- and sex-specific growth charts (percentiles), because children\'s bodies are still developing. The adult categories in this report are for reference only; please discuss them with a paediatrician.');
    else if (c.age >= 65) D.para('For adults over 65, a BMI slightly above 25 is often considered acceptable, as a little extra reserve can protect against illness and frailty. Keeping muscle strength and balance matters as much as the number on the scale.');
    else D.para(`At ${c.age}, the standard adult BMI ranges apply to you. Keep in mind that BMI does not separate muscle from fat, so very muscular people can score as overweight without carrying excess fat. A waist measurement can add useful detail.`);

    D.section('Recommended Physical Activity', 'Based on World Health Organization activity guidelines for your age group.');
    if (c.minor) D.bullets(['At least 60 minutes a day of moderate to vigorous activity, such as sports, cycling or brisk walking', 'Muscle- and bone-strengthening activity at least 3 days a week', 'Limit recreational screen time and long periods of sitting']);
    else {
      const items = ['150-300 minutes a week of moderate activity (brisk walking, cycling, swimming) or 75-150 minutes of vigorous activity', 'Muscle-strengthening exercise for all major muscle groups on 2 or more days a week', 'Break up long periods of sitting; aim for 7,000-10,000 steps a day'];
      if (c.age >= 65) items.push('Balance and strength training on 3 or more days a week to help prevent falls');
      D.bullets(items);
    }

    // Progress (from this browser's history) + next steps
    D.section('Your Progress', 'Compared with earlier reports downloaded on this device. Your history stays in your browser and is never uploaded.');
    if (c.prev) {
      const pd = new Date(c.prev.ts);
      const days = Math.max(1, Math.round((c.now - pd) / 86400000));
      const dW = c.w - c.prev.weightKg, dB = c.bmi - c.prev.bmi;
      const good = (d) => (c.catKey === 'underweight' ? d > 0 : c.catKey === 'normal' ? Math.abs(d) < 1 : d < 0);
      D.tiles([
        { label: 'Since Last Report', value: `${days} day${days > 1 ? 's' : ''}`, note: `Your previous report was on ${fmtDate(pd)}.` },
        { label: 'Weight Change', value: `${signed(dW)} kg`, note: `From ${f1(c.prev.weightKg)} kg to ${f1(c.w)} kg.`, color: good(dW) ? C.green : C.orange },
        { label: 'BMI Change', value: signed(dB), note: `From ${f1(c.prev.bmi)} to ${f1(c.bmi)}.`, color: good(dB) ? C.green : C.orange }
      ]);
    }
    if (c.progress) {
      const p = c.progress;
      D.progressBar(p.pct, `Progress towards a healthy weight: from ${f1(p.startW)} kg on ${fmtDate(p.startDate)} towards ${f1(p.goal)} kg. About ${f1(p.remaining)} kg to go.`);
    }
    const points = c.history.slice(-9).map((e) => ({ date: new Date(e.ts), weight: e.weightKg, bmi: e.bmi }));
    points.push({ date: c.now, weight: c.w, bmi: c.bmi });
    if (points.length >= 2) D.trendChart(points);
    else D.para('This is your first report on this device. Download a new report after your next weigh-in and this section will show your weight change, progress and a trend chart.', { size: 9, color: C.muted });

    D.section('Next Steps');
    D.bullets([
      'Weigh yourself once a week, at the same time of day, and download a fresh report every 4 weeks',
      'Follow the Diet Report and Diet Chart for daily calorie, nutrition and meal guidance',
      `Book a routine check-up by ${fmtDate(addDays(c.now, 90))}, and share this report with your doctor if you have any health condition`
    ]);
    buildActionPlan(D, c);
    buildDoctorPage(D, c);
  }

  function buildDiet(D, c) {
    D.newPage();
    D.patientStrip(patientCells(c));
    const goal = c.r.goal || (c.catKey === 'underweight' ? 'Gain Weight' : c.catKey === 'normal' ? 'Maintain' : 'Lose Weight');
    D.section('Your Energy Needs', 'How much energy (calories) your body uses each day, estimated with the Mifflin-St Jeor equation.');
    D.tiles([
      { label: 'Basal Metabolic Rate', value: `${fmtInt(c.bmr)} kcal`, note: 'Calories your body burns at complete rest to keep your heart, brain and organs working.' },
      { label: 'Recommended Daily Calories', value: `${fmtInt(c.maintain)} kcal`, note: 'Calories to keep your current weight with light activity (exercise 1-3 days a week).' },
      { label: 'Goal', value: goal, note: c.minor ? 'For under-18s the focus is healthy growth, not calorie cutting.' : `Based on your BMI category (${CAT[c.catKey].label}).`, color: CAT[c.catKey].color }
    ]);
    D.para('Calories needed to keep your weight at each activity level. Your report assumes light activity (gold); find the bar that best matches your week.', { size: 9.2, after: 4 });
    D.hbars(ACTIVITY.map((a, i) => ({ label: a[1], sub: a[2], value: c.bmr * a[3], display: `${fmtInt(r10(c.bmr * a[3]))} kcal`, color: i === 1 ? C.gold : C.navy2 })),
      { labelW: 170, min: 0, marker: { value: c.target, label: `Your target ${fmtInt(c.target)}` } });

    D.section('Daily Nutrition Targets', c.minor
      ? 'Balanced targets to support healthy growth. No calorie cut is applied for under-18s.'
      : c.catKey === 'normal' ? 'Targets to maintain your healthy weight.'
        : c.catKey === 'underweight' ? 'Targets with a gentle 300 kcal surplus for steady, healthy weight gain.'
          : 'Targets with a 500 kcal daily deficit for safe weight loss of about 0.5 kg a week.');
    D.tiles([
      { label: 'Calorie Target', value: `${fmtInt(c.target)} kcal`, note: 'Your daily calorie goal. Spread it across 3 main meals and 2 small snacks.', color: CAT[c.catKey].color },
      { label: 'Protein', value: `${r0(c.protein)} g`, note: `${c.proteinPerKg} g per kg. Builds and protects muscle and keeps you full. Sources: dal, paneer, eggs, fish, chicken.` },
      { label: 'Carbohydrates', value: `${r0(c.carbs)} g`, note: 'Your main energy source. Prefer whole grains, millets, fruit and vegetables over sugar and maida.', color: C.green },
      { label: 'Fat', value: `${r0(c.fat)} g`, note: 'About 25% of calories. Choose nuts, seeds and cooking oils in small amounts; limit fried food.', color: C.orange },
      { label: 'Fibre', value: `${r0(c.fibre)} g +`, note: 'Aids digestion, controls blood sugar and keeps you full. Found in vegetables, fruit, dal and whole grains.', color: C.green },
      { label: 'Water', value: `${f1(c.water)} L`, note: 'Your daily water goal. Drink more on hot days and when you exercise.' }
    ]);
    D.ensure(170);
    D.para('How your calorie target splits between the three main nutrients:', { size: 9.2, after: 4 });
    D.donut([
      ['Protein', c.protein * 4, C.navy2, `${r0(c.protein)} g a day`],
      ['Carbohydrates', c.carbs * 4, C.teal, `${r0(c.carbs)} g a day`],
      ['Fat', c.fat * 9, C.gold, `${r0(c.fat)} g a day`]
    ], fmtInt(c.target), 'KCAL / DAY');

    D.section('Limits to Watch', 'Daily upper limits recommended by the World Health Organization.');
    D.tiles([
      { label: 'Salt', value: 'Under 5 g', note: 'About one teaspoon (2,000 mg sodium) in total, including salt in pickles, papad, namkeen and packaged food. Too much raises blood pressure.', color: C.red },
      { label: 'Added Sugar', value: `Under ${r0(c.sugarMax)} g`, note: `Ideally under ${r0(c.sugarIdeal)} g. Includes sugar in tea, sweets, soft drinks and juices. Excess sugar adds empty calories.`, color: C.red }
    ], 2);

    D.section('Time to Reach a Healthy Weight');
    if (c.minor) D.callout('Talk to a doctor first', 'For anyone under 18, weight goals should be set with a doctor or paediatric dietitian, since growth needs extra energy. Focus on balanced meals and daily activity rather than dieting.', C.blue);
    else if (c.paceWeeks) D.callout(`About ${c.paceWeeks} weeks, around ${fmtDate(addDays(c.now, c.paceWeeks * 7))}`, `At a safe pace of ${c.paceKg} kg a week you could ${c.paceVerb} the ${c.paceVerb === 'lose' ? 'extra' : 'needed'} ${f1(c.paceVerb === 'lose' ? c.w - c.maxHealthy : c.minHealthy - c.w)} kg and reach the healthy range. Slow, steady change is far easier to keep than fast results from crash diets.`, CAT[c.catKey].color, CAT[c.catKey].bg);
    else D.callout('You are already in the healthy range', 'There is no weight to lose or gain. Focus on keeping your weight steady with the calorie target above, regular activity and good sleep.', C.green, CAT.normal.bg);
  }

  function buildChart(D, c) {
    D.newPage();
    D.patientStrip(patientCells(c));
    D.section('Your Day at a Glance');
    D.tiles([
      { label: 'Daily Calories', value: `${fmtInt(c.target)} kcal`, note: 'Split across the meals below so you stay full and energetic all day.', color: CAT[c.catKey].color },
      { label: 'Daily Water Goal', value: `${f1(c.water)} L`, note: 'About 33 ml for every kg of body weight. Follow the water schedule below.' },
      { label: 'Estimated Body Fat', value: isNaN(c.bodyFat) ? '—' : `${r0(c.bodyFat)}%`, note: 'Estimated from your BMI, age and gender. See the body composition section below.', color: C.orange }
    ]);

    D.section('Sample One-Day Meal Plan', 'Choose the vegetarian or non-vegetarian option for each meal. Adjust portion sizes so each meal stays close to its calorie figure.');
    D.table(['Meal', 'Time', 'Calories', 'Vegetarian option', 'Non-veg / egg option'],
      MEALS.map((m) => [m[0], m[1], `${fmtInt(r10(c.target * m[2]))} kcal`, m[3], m[4]]),
      [0.14, 0.11, 0.12, 0.315, 0.315], { align: ['l', 'l', 'r', 'l', 'l'] });
    D.para('How your daily calories are spread across the day:', { size: 9.2, after: 4 });
    const mealColors = [C.navy2, C.teal, C.gold, [0.553, 0.616, 0.710], C.orange];
    D.donut(MEALS.map((m, i) => [m[0], c.target * m[2], mealColors[i], `${fmtInt(r10(c.target * m[2]))} kcal at ${m[1]}`]), fmtInt(c.target), 'KCAL / DAY', { height: 140 });

    D.section('Water Schedule', 'Sip water through the day rather than all at once. Buttermilk, lemon water and unsweetened drinks also count.');
    const per = r10((c.water * 1000) / WATER.length);
    let cum = 0;
    D.columns(WATER.map((t) => { cum += per; return { label: t, sub: `+${per} ml`, value: cum, display: `${(cum / 1000).toFixed(1)} L`, color: cum >= c.water * 1000 - 5 ? C.gold : C.teal }; }),
      { max: Math.max(cum, c.water * 1000) * 1.1, goal: { value: c.water * 1000, label: `Daily goal ${f1(c.water)} L` }, height: 150 });

    if (!isNaN(c.bodyFat)) {
      const male = c.g === 'male';
      const bands = male
        ? [['Essential fat', '2-5%', 5], ['Athletes', '6-13%', 13], ['Fitness', '14-17%', 17], ['Average', '18-24%', 24], ['Obese', '25% and above', 100]]
        : [['Essential fat', '10-13%', 13], ['Athletes', '14-20%', 20], ['Fitness', '21-24%', 24], ['Average', '25-31%', 31], ['Obese', '32% and above', 100]];
      const bf = r0(c.bodyFat);
      let idx = bands.findIndex((b) => bf <= b[2]);
      if (idx < 0) idx = bands.length - 1;
      D.section('Body Composition', 'What your weight is made of. Body fat here is an estimate; a body-fat scale or DEXA scan gives a more exact figure.');
      D.donut([
        ['Fat mass', c.fatMass, C.gold, `${f1(c.fatMass)} kg`],
        ['Lean mass', c.leanMass, C.navy2, `${f1(c.leanMass)} kg`]
      ], `${bf}%`, 'BODY FAT', { height: 120 });
      D.tiles([
        { label: 'Fat Mass', value: `${f1(c.fatMass)} kg`, note: 'Stored fat. Some is essential for hormones and organ protection; excess raises health risk.', color: C.orange },
        { label: 'Lean Mass', value: `${f1(c.leanMass)} kg`, note: 'Muscle, bone, organs and water. Strength training and enough protein help protect it.', color: C.green },
        { label: 'Body Fat Category', value: bands[idx][0], note: `Based on ${male ? "men's" : "women's"} body-fat ranges from the American Council on Exercise.`, color: idx >= 4 ? C.red : idx === 3 ? C.orange : C.green }
      ]);
      D.table(['Category', male ? 'Body fat (men)' : 'Body fat (women)'], bands.map((b) => [b[0], b[1]]), [0.6, 0.4], { align: ['l', 'r'], highlight: idx });
    }

    D.section('Healthy Eating Tips');
    D.bullets([
      'Fill half your plate with vegetables and salad, a quarter with protein and a quarter with whole grains',
      'Eat at regular times and avoid long gaps; do not skip breakfast',
      'Cook with less oil, salt and sugar; prefer steaming, grilling or roasting over deep frying',
      'Finish dinner 2-3 hours before bed and aim for 7-8 hours of sleep'
    ]);
  }

  // ---- Diet Tracker (printable, downloaded with the Diet Chart) ----------
  function buildTracker(D, c) {
    const P = D.prim;
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    // Page 1: weekly habit tracker
    D.newPage();
    D.patientStrip(patientCells(c));
    D.section('Weekly Diet & Habit Tracker', 'Print this page each week. Tick a box when you complete the item that day. Aim for at least 5 ticks in every row.');
    P.text('Week starting:  ____ / ____ / ________', M, D.L.y - 10, 9.5, { bold: true, color: C.navy });
    P.text(`Daily calorie target: ${fmtInt(c.target)} kcal`, M + W - P.width(`Daily calorie target: ${fmtInt(c.target)} kcal`, 9.5, true), D.L.y - 10, 9.5, { bold: true, color: C.gold });
    D.L.y -= 24;
    const rows = MEALS.map((m) => [m[0], `${fmtInt(r10(c.target * m[2]))} kcal · ${m[1]}`])
      .concat([
        ['Water', `${f1(c.water)} L (8 glasses)`],
        ['Fruit & vegetables', '5 portions'],
        ['Exercise', '30+ minutes'],
        ['No sugary drinks / junk', 'Skipped today'],
        ['Sleep', '7-8 hours']
      ]);
    const labelW = 170, dayW = (W - labelW) / 7, rowH = 34;
    const gridH = 26 + rows.length * rowH;
    D.ensure(gridH + 10);
    let y = D.L.y;
    P.rect(M, y - 26, W, 26, C.navy);
    P.text('ITEM', M + 10, y - 17, 8.5, { bold: true, color: C.white });
    DAYS.forEach((d, i) => P.text(d, M + labelW + i * dayW + dayW / 2 - P.width(d, 8.5, true) / 2, y - 17, 8.5, { bold: true, color: C.white }));
    y -= 26;
    rows.forEach((r, ri) => {
      if (ri % 2) P.rect(M, y - rowH, W, rowH, C.soft);
      P.text(r[0], M + 10, y - 15, 9.5, { bold: true, color: C.ink });
      P.text(r[1], M + 10, y - 26, 7.5, { color: C.muted });
      DAYS.forEach((d, i) => {
        const bx = M + labelW + i * dayW + dayW / 2 - 7;
        P.rect(bx, y - rowH / 2 - 7, 14, 14, C.white, [0.70, 0.70, 0.68]);
      });
      P.line(M, y - rowH, M + W, y - rowH, C.rule, 0.5);
      y -= rowH;
    });
    P.rect(M, y, W, gridH, null, C.rule);
    D.L.y = y - 16;
    D.para('Tip: keep this sheet on your fridge. Ticking boxes every day builds habits faster than relying on memory.', { size: 8.5, color: C.muted });

    // Page 2: weight log + graph to fill in
    D.newPage();
    D.section('12-Week Weight Log', 'Weigh yourself once a week, on the same day and time, before breakfast. Write the result below and mark it on the graph.');
    const goal = c.w > c.maxHealthy ? c.maxHealthy : c.w < c.minHealthy ? c.minHealthy : c.w;
    const weekly = c.minor ? 0 : c.w > c.maxHealthy ? -0.5 : c.w < c.minHealthy ? 0.25 : 0;
    D.tiles([
      { label: 'Starting Weight', value: `${f1(c.w)} kg`, note: `Recorded on ${fmtDate(c.now)}.`, color: C.navy2 },
      { label: 'Goal Weight', value: `${f1(goal)} kg`, note: c.minor ? 'Discuss any goal with your doctor.' : goal === c.w ? 'Stay within 1 kg of your current weight.' : 'The nearest edge of your healthy weight range.', color: C.gold },
      { label: 'Weekly Target', value: weekly ? `${signed(weekly)} kg` : 'Hold steady', note: weekly ? 'A safe, steady pace you can keep up.' : 'Keep your weight stable week to week.', color: C.teal }
    ]);
    const logRows = [];
    for (let i = 0; i <= 12; i++) {
      const due = addDays(c.now, i * 7);
      const exp = weekly ? Math.max(Math.min(c.w + weekly * i, Math.max(c.w, goal)), Math.min(c.w, goal)) : c.w;
      logRows.push([i === 0 ? 'Start' : `Week ${i}`, fmtDate(due), `${f1(exp)} kg`, i === 0 ? `${f1(c.w)} kg` : '', i === 0 ? f1(c.bmi) : '', '']);
    }
    D.table(['Week', 'Weigh-in date', 'Target', 'My weight', 'BMI', 'Notes'], logRows, [0.12, 0.2, 0.14, 0.16, 0.1, 0.28], { align: ['l', 'l', 'r', 'c', 'c', 'l'] });

    // Page 3: plot-your-weight graph + daily food diary
    D.newPage();
    D.section('Plot Your Progress', 'Mark a dot for each weekly weigh-in and join the dots. The gold line is your target path.');
    const gh = 220;
    let gy = D.L.y;
    P.rect(M, gy - gh, W, gh, C.white, C.rule);
    const left = M + 44, right = M + W - 14, top = gy - 16, bottom = gy - gh + 30;
    const lo = Math.floor(Math.min(c.w, goal) - 3), hi = Math.ceil(Math.max(c.w, goal) + 3);
    const steps = hi - lo;
    for (let k = 0; k <= steps; k++) {
      const yy = bottom + (k / steps) * (top - bottom);
      P.line(left, yy, right, yy, k % 2 ? [0.94, 0.93, 0.91] : C.rule, 0.5);
      if (k % 2 === 0 || steps <= 10) P.text(String(lo + k), left - 8 - P.width(String(lo + k), 7.5), yy - 3, 7.5, { color: C.muted });
    }
    for (let i = 0; i <= 12; i++) {
      const xx = left + (i / 12) * (right - left);
      P.line(xx, bottom, xx, top, [0.94, 0.93, 0.91], 0.5);
      const t = i === 0 ? 'Start' : `W${i}`;
      P.text(t, xx - P.width(t, 7.5) / 2, bottom - 13, 7.5, { color: C.muted });
    }
    const yFor = (v) => bottom + ((v - lo) / steps) * (top - bottom);
    const endW = weekly ? Math.max(Math.min(c.w + weekly * 12, Math.max(c.w, goal)), Math.min(c.w, goal)) : c.w;
    P.line(left, yFor(c.w), right, yFor(endW), C.gold, 1.6);
    D.L.page.drawCircle({ x: left, y: yFor(c.w), size: 3.5, color: window.PDFLib.rgb(C.navy2[0], C.navy2[1], C.navy2[2]) });
    P.text('kg', M + 10, gy - 14, 7.5, { bold: true, color: C.muted });
    D.L.y -= gh + 16;

    D.section('Daily Food Diary', 'Write down everything you eat and drink for one day. Print extra copies as needed.');
    D.table(['Meal', 'Time', 'What I ate and drank', 'Approx. kcal'],
      MEALS.map((m) => [m[0], '', '', `/ ${fmtInt(r10(c.target * m[2]))}`]).concat([['Total', '', '', `/ ${fmtInt(c.target)}`]]),
      [0.18, 0.12, 0.5, 0.2], { align: ['l', 'l', 'l', 'r'], highlight: MEALS.length, minRowH: 40 });
    D.ensure(30);
    const wy = D.L.y;
    P.text('Water glasses:', M, wy - 10, 9.5, { bold: true, color: C.navy });
    for (let i = 0; i < 8; i++) D.L.page.drawCircle({ x: M + 92 + i * 22, y: wy - 7, size: 7, borderColor: window.PDFLib.rgb(C.teal[0], C.teal[1], C.teal[2]), borderWidth: 1 });
    P.text('Energy today:  Low   /   OK   /   Great', M + 290, wy - 10, 9.5, { bold: true, color: C.navy });
    D.L.y -= 28;
  }


  // ---- One-page Health Summary (body-composition style) ------------------
  // Everything here is estimated from height, weight, age and gender.
  // Nothing that needs a body-composition machine (segmental, visceral
  // fat, water balance, impedance) is shown.
  function summaryCalc(c) {
    const hM = c.h / 100;
    const g = c.g;
    const pbfRange = g === 'male' ? [10, 20] : g === 'female' ? [18, 28] : [14, 24];
    const pbfMid = (pbfRange[0] + pbfRange[1]) / 2 / 100;
    const idealW = 22 * hM * hM;
    const s = { pbfRange, idealW };
    s.pbf = isNaN(c.bodyFat) ? pbfMid * 100 : c.bodyFat;
    s.fat = c.w * s.pbf / 100;
    s.lean = c.w - s.fat;
    s.tbw = bySex(g, 2.447 - 0.09516 * c.age + 0.1074 * c.h + 0.3362 * c.w, -2.097 + 0.1069 * c.h + 0.2466 * c.w);
    s.idealFat = idealW * pbfMid;
    s.idealLean = idealW * (1 - pbfMid);
    s.weightPct = c.w / idealW * 100;
    s.leanPct = s.lean / s.idealLean * 100;
    s.fatPct = s.fat / s.idealFat * 100;
    s.obesityDegree = s.weightPct;
    // ranges for the composition table
    s.ranges = {
      weight: [c.minHealthy, c.maxHealthy],
      fat: [idealW * pbfRange[0] / 100, idealW * pbfRange[1] / 100],
      lean: [idealW * (1 - pbfRange[1] / 100), idealW * (1 - pbfRange[0] / 100)]
    };
    s.ranges.tbw = [s.ranges.lean[0] * 0.73, s.ranges.lean[1] * 0.73];
    // weight control
    s.target = c.w > c.maxHealthy ? c.maxHealthy : c.w < c.minHealthy ? c.minHealthy : c.w;
    const diff = s.target - c.w;
    s.weightCtl = diff;
    s.fatCtl = diff < 0 ? diff : diff * 0.4;
    s.leanCtl = diff > 0 ? diff * 0.6 : 0;
    // evaluations
    s.bmiEval = c.bmi < 18.5 ? 'Under' : c.bmi < 25 ? 'Normal' : c.bmi < 30 ? 'Slightly over' : 'Over';
    s.pbfEval = s.pbf < pbfRange[0] ? 'Under' : s.pbf <= pbfRange[1] ? 'Normal' : s.pbf <= pbfRange[1] + 5 ? 'Slightly over' : 'Over';
    // BMI4U health score (our own formula, out of 100)
    let pen = 0;
    if (c.bmi >= 18.5 && c.bmi < 25) pen += Math.abs(c.bmi - 21.7) * 1.5;
    else pen += 5 + (c.bmi < 18.5 ? 18.5 - c.bmi : c.bmi - 25) * 4;
    if (s.pbf > pbfRange[1]) pen += (s.pbf - pbfRange[1]) * 1.2;
    else if (s.pbf < pbfRange[0]) pen += (pbfRange[0] - s.pbf) * 1.5;
    s.score = Math.max(30, Math.min(100, Math.round(100 - pen)));
    return s;
  }

  function buildSummary(D, c) {
    const P = D.prim;
    const rgb = window.PDFLib.rgb;
    const col = (k) => rgb(k[0], k[1], k[2]);
    const S = summaryCalc(c);
    D.newPage();
    D.patientStrip(patientCells(c));
    const LW = 330, RX = M + LW + 14, RW = W - LW - 14;
    let ly = D.L.y, ry = D.L.y;

    function boxTitle(x, y, w, t) {
      P.text(t, x, y - 11, 10.5, { bold: true, color: C.navy });
      P.rect(x, y - 16, w, 1, C.gold);
      return y - 22;
    }

    // --- Body composition table ---
    ly = boxTitle(M, ly, LW, 'Body Composition Analysis (estimated)');
    const bc = [
      ['Total Body Water', 'L', S.tbw, S.ranges.tbw],
      ['Lean Body Mass', 'kg', S.lean, S.ranges.lean],
      ['Body Fat Mass', 'kg', S.fat, S.ranges.fat],
      ['Weight', 'kg', c.w, S.ranges.weight]
    ];
    const cX = [M + 8, M + 150, M + 215];
    P.rect(M, ly - 15, LW, 15, C.navy);
    ['', 'Value', 'Normal range'].forEach((h, i) => P.text(h, cX[i], ly - 11, 8, { bold: true, color: C.white }));
    ly -= 15;
    bc.forEach(([n, u, v, r], i) => {
      if (i % 2) P.rect(M, ly - 15, LW, 15, C.soft);
      P.text(`${n} (${u})`, cX[0], ly - 11, 8.5, { bold: true, color: C.ink });
      P.text(f1(v), cX[1], ly - 11, 8.5, { bold: true, color: C.ink });
      P.text(`${f1(r[0])} – ${f1(r[1])}`, cX[2], ly - 11, 8.5, { color: C.body });
      ly -= 15;
    });
    P.line(M, ly, M + LW, ly, C.rule, 0.6);
    ly -= 12;

    // --- Under / Normal / Over bars ---
    function barBlock(title, rows) {
      ly = boxTitle(M, ly, LW, title);
      const labW = 74, bx0 = M + labW, bx1 = M + LW - 6, n = 10;
      const seg = (bx1 - bx0) / n;
      // header strip: Under (2 intervals) | Normal (2) | Over (6)
      P.rect(bx0, ly - 12, seg * 2, 12, [0.86, 0.88, 0.92]);
      P.rect(bx0 + seg * 2, ly - 12, seg * 2, 12, C.navy2);
      P.rect(bx0 + seg * 4, ly - 12, seg * 6, 12, [0.86, 0.88, 0.92]);
      [['Under', 0, 2], ['Normal', 2, 4], ['Over', 4, 10]].forEach(([t, a, b]) => {
        const x = bx0 + seg * (a + b) / 2;
        P.text(t, x - P.width(t, 7.5, true) / 2, ly - 9, 7.5, { bold: true, color: t === 'Normal' ? C.white : C.navy });
      });
      ly -= 14;
      rows.forEach((r) => {
        if (r.zebra) P.rect(M, ly - 26, LW, 26, C.soft);
        P.text(r.label, M + 6, ly - 11, 8.5, { bold: true, color: C.ink });
        P.text(r.unit, M + 6, ly - 21, 6.5, { color: C.muted });
        r.ticks.forEach((t, i) => {
          const tt = String(t);
          P.text(tt, bx0 + seg * i - P.width(tt, 6) / 2, ly - 8, 6, { color: C.muted });
        });
        // piecewise-linear position on the tick scale
        let pos = 0;
        const v = r.value;
        if (v <= r.ticks[0]) pos = 0;
        else if (v >= r.ticks[n]) pos = n;
        else for (let i = 0; i < n; i++) if (v >= r.ticks[i] && v <= r.ticks[i + 1]) { pos = i + (v - r.ticks[i]) / (r.ticks[i + 1] - r.ticks[i]); break; }
        const bw = Math.max(2, seg * pos);
        P.rect(bx0, ly - 19, bw, 6, r.color || C.navy);
        const d = r.display;
        const dx = Math.min(bx1 - P.width(d, 8, true), bx0 + bw + 3);
        P.text(d, dx, ly - 19, 8, { bold: true, color: C.ink });
        ly -= 26;
      });
      P.line(M, ly, M + LW, ly, C.rule, 0.6);
      ly -= 12;
    }
    const pbfTicks = c.g === 'male' ? [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]
      : c.g === 'female' ? [8, 13, 18, 23, 28, 33, 38, 43, 48, 53, 58] : [4, 9, 14, 19, 24, 29, 34, 39, 44, 49, 54];
    barBlock('Muscle-Fat Analysis', [
      { label: 'Weight', unit: `kg · ${r0(S.weightPct)}% of ideal`, ticks: [55, 70, 85, 100, 115, 130, 145, 160, 175, 190, 205], value: S.weightPct, display: f1(c.w) },
      { label: 'Lean Mass', unit: `kg · ${r0(S.leanPct)}% of ideal`, ticks: [70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170], value: S.leanPct, display: f1(S.lean), zebra: true },
      { label: 'Body Fat Mass', unit: `kg · ${r0(S.fatPct)}% of ideal`, ticks: [40, 60, 80, 100, 160, 220, 280, 340, 400, 460, 520], value: S.fatPct, display: f1(S.fat), color: C.gold }
    ]);
    barBlock('Obesity Analysis', [
      { label: 'BMI', unit: 'kg/m²', ticks: [10, 15, 18.5, 22, 25, 30, 35, 40, 45, 50, 55], value: c.bmi, display: f1(c.bmi) },
      { label: 'Body Fat %', unit: '% (estimated)', ticks: pbfTicks, value: S.pbf, display: f1(S.pbf), zebra: true, color: C.gold }
    ]);

    // --- History ---
    ly = boxTitle(M, ly, LW, 'Body Composition History');
    const hist = c.history.slice(-6).map((e) => ({ d: new Date(e.ts), w: e.weightKg, b: e.bmi, f: e.bodyFat }));
    hist.push({ d: c.now, w: c.w, b: c.bmi, f: S.pbf });
    const hx0 = M + 74, hw = (LW - 74) / 7;
    [['Weight', 'kg', 'w'], ['BMI', 'kg/m²', 'b'], ['Body Fat', '%', 'f']].forEach(([n, u, k], ri) => {
      if (ri % 2) P.rect(M, ly - 18, LW, 18, C.soft);
      P.text(n, M + 6, ly - 10, 8.5, { bold: true, color: C.ink });
      P.text(u, M + 6, ly - 17, 6, { color: C.muted });
      hist.forEach((h, i) => {
        const v = h[k] == null || isNaN(h[k]) ? '—' : f1(h[k]);
        const x = hx0 + hw * i + hw / 2;
        P.text(v, x - P.width(v, 8, i === hist.length - 1) / 2, ly - 12, 8, { bold: i === hist.length - 1, color: i === hist.length - 1 ? C.navy : C.body });
      });
      ly -= 18;
    });
    hist.forEach((h, i) => {
      const t = fmtShort(h.d);
      const x = hx0 + hw * i + hw / 2;
      P.text(t, x - P.width(t, 6.5) / 2, ly - 9, 6.5, { color: C.muted });
    });
    ly -= 12;
    if (hist.length < 2) {
      P.text('Your history fills in each time you download a report on this device.', M, ly - 8, 7, { color: C.muted });
      ly -= 12;
    }

    // ---------------- right column ----------------
    function rbox(title, h) {
      P.rect(RX, ry - h, RW, h, C.soft, C.rule);
      P.text(title, RX + 8, ry - 13, 9.5, { bold: true, color: C.navy });
      P.rect(RX + 8, ry - 17, RW - 16, 0.8, C.gold);
      const top = ry - 22;
      ry -= h + 8;
      return top;
    }
    // score
    let t = rbox('BMI4U Health Score', 84);
    const sc = String(S.score);
    const scColor = S.score >= 80 ? C.green : S.score >= 60 ? C.orange : C.red;
    P.text(sc, RX + 10, t - 30, 30, { bold: true, color: scColor });
    P.text('/ 100 points', RX + 14 + P.width(sc, 30, true), t - 30, 8.5, { bold: true, color: C.muted });
    P.text('Our score from your BMI and', RX + 10, t - 42, 7, { color: C.muted });
    P.text('estimated body fat. Higher is better.', RX + 10, t - 50, 7, { color: C.muted });

    // weight control
    t = rbox('Weight Control', 76);
    [['Target weight', `${f1(S.target)} kg`], ['Weight control', `${signed(S.weightCtl)} kg`], ['Fat control', `${signed(S.fatCtl)} kg`], ['Lean control', `${signed(S.leanCtl)} kg`]].forEach(([a, b], i) => {
      P.text(a, RX + 10, t - 9 - i * 12, 8.2, { color: C.body });
      P.text(b, RX + RW - 10 - P.width(b, 8.2, true), t - 9 - i * 12, 8.2, { bold: true, color: C.ink });
    });

    // obesity evaluation
    t = rbox('Obesity Evaluation', 50);
    [['BMI', S.bmiEval], ['Body fat', S.pbfEval]].forEach(([a, ev], i) => {
      const yy = t - 10 - i * 14;
      P.text(a, RX + 10, yy, 8.2, { bold: true, color: C.ink });
      ['Under', 'Normal', 'Over'].forEach((o, k) => {
        const x = RX + 58 + k * 38;
        const on = ev === o || (o === 'Over' && ev === 'Slightly over');
        P.rect(x, yy - 1, 7, 7, on ? C.navy : C.white, C.muted);
        P.text(o, x + 10, yy, 7, { color: on ? C.navy : C.muted, bold: on });
      });
    });

    // research parameters
    t = rbox('Research Parameters', 70);
    [['Basal metabolic rate', `${fmtInt(c.bmr)} kcal`], ['Ideal weight (BMI 22)', `${f1(S.idealW)} kg`], ['Obesity degree', `${r0(S.obesityDegree)} %`], ['Normal obesity degree', '90 – 110 %']].forEach(([a, b], i) => {
      P.text(a, RX + 10, t - 9 - i * 12, 8, { color: C.body });
      P.text(b, RX + RW - 10 - P.width(b, 8, true), t - 9 - i * 12, 8, { bold: true, color: C.ink });
    });

    // interpretation
    const notes = [
      ['Body composition', 'Weight is the sum of body water, lean mass and fat. These are estimates from your height, weight, age and gender.'],
      ['Muscle-fat', 'Compare the bar lengths. A longer lean bar than fat bar points to a stronger, healthier body.'],
      ['Obesity', 'BMI relates weight to height. Body fat % is the share of your weight that is fat.']
    ];
    let nh = 34;
    const wrapped = notes.map(([h, b]) => { const l = P.wrap(b, 7, RW - 18); nh += 11 + l.length * 8.5 + 3; return [h, l]; });
    t = rbox('Results Interpretation', nh);
    let yy = t - 6;
    wrapped.forEach(([h, l]) => {
      P.text(h, RX + 10, yy - 3, 7.5, { bold: true, color: C.ink });
      yy -= 11;
      l.forEach((ln) => { P.text(ln, RX + 10, yy - 2, 7, { color: C.body }); yy -= 8.5; });
      yy -= 3;
    });

    // QR code
    t = rbox('Recheck Anytime', 96);
    if (window.qrcode) {
      const qr = window.qrcode(0, 'M');
      qr.addData('https://bmi4u.com');
      qr.make();
      const n = qr.getModuleCount();
      const size = 62, cell = size / n;
      const qx = RX + RW - 10 - size, qy = t - 4;
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) P.rect(qx + k * cell, qy - (r + 1) * cell, cell + 0.05, cell + 0.05, C.ink);
    }
    P.wrap('Scan the QR code to recheck your BMI and download a fresh report.', 7, RW - 92).forEach((ln, i) => P.text(ln, RX + 10, t - 12 - i * 9, 7, { color: C.body }));
    P.text('bmi4u.com', RX + 10, t - 56, 8, { bold: true, color: C.navy });

    D.L.y = Math.min(ly, ry) - 6;
  }

  // ---- Health-check style BMI band (6 WHO classes + YOU marker) ----------
  function bmiBand(D, c) {
    const P = D.prim;
    const classes = [
      ['Underweight', 'Below 18.5', [0.231, 0.431, 0.647], 0, 18.5],
      ['Normal', '18.5 – 24.9', C.green, 18.5, 25],
      ['Overweight', '25.0 – 29.9', [0.85, 0.65, 0.13], 25, 30],
      ['Obese I', '30.0 – 34.9', C.orange, 30, 35],
      ['Obese II', '35.0 – 39.9', [0.80, 0.35, 0.17], 35, 40],
      ['Obese III', '40 and above', C.red, 40, 999]
    ];
    D.ensure(110);
    let y = D.L.y;
    const bw = W / 6;
    const idx = classes.findIndex((k) => c.bmi >= k[3] && c.bmi < k[4]);
    P.text(`Your BMI: ${f1(c.bmi)}`, M + W / 2 - P.width(`Your BMI: ${f1(c.bmi)}`, 10, true) / 2, y - 10, 10, { bold: true, color: C.navy });
    y -= 16;
    classes.forEach((k, i) => {
      P.rect(M + i * bw, y - 30, bw, 30, k[2]);
      P.text(k[0], M + i * bw + bw / 2 - P.width(k[0], 8.5, true) / 2, y - 13, 8.5, { bold: true, color: C.white });
      P.text(k[1], M + i * bw + bw / 2 - P.width(k[1], 7.5) / 2, y - 24, 7.5, { color: C.white });
    });
    if (idx >= 0) P.rect(M + idx * bw, y - 30, bw, 30, null, C.navy);
    y -= 30;
    // YOU marker (small house-shaped tag pointing up)
    const mx = M + idx * bw + bw / 2;
    D.L.page.drawSvgPath(`M ${mx} ${-(y - 2)} L ${mx + 16} ${-(y - 12)} L ${mx + 16} ${-(y - 26)} L ${mx - 16} ${-(y - 26)} L ${mx - 16} ${-(y - 12)} Z`, { x: 0, y: 0, color: window.PDFLib.rgb(C.navy[0], C.navy[1], C.navy[2]) });
    P.text('YOU', mx - P.width('YOU', 8, true) / 2, y - 22, 8, { bold: true, color: C.white });
    D.L.y = y - 34;
    let msg;
    if (c.bmi >= 25) msg = `Your BMI is in the ${idx === 2 ? "overweight" : classes[idx][0]} category. To reach the normal category your weight would need to be under ${f1(c.maxHealthy)} kg, which means losing about ${f1(c.w - c.maxHealthy)} kg.`;
    else if (c.bmi < 18.5) msg = `Your BMI is in the underweight category. To reach the normal category your weight would need to be at least ${f1(c.minHealthy)} kg, which means gaining about ${f1(c.minHealthy - c.w)} kg.`;
    else msg = `Your BMI is in the normal category. Your weight can range from ${f1(c.minHealthy)} to ${f1(c.maxHealthy)} kg and still stay in this healthy band.`;
    D.para(msg, { size: 9.3 });
  }

  // ---- 12-week action plan ---------------------------------------------------
  function buildActionPlan(D, c) {
    D.newPage();
    const lose = !c.minor && c.w > c.maxHealthy;
    const gain = !c.minor && c.w < c.minHealthy;
    D.section('Your 12-Week Action Plan', 'A step-by-step plan built from your results. Small, steady changes every week add up to lasting results.');
    const rate = lose ? -0.5 : gain ? 0.25 : 0;
    const at = (wk) => {
      const v = c.w + rate * wk;
      return lose ? Math.max(v, c.maxHealthy) : gain ? Math.min(v, c.minHealthy) : c.w;
    };
    D.tiles([
      { label: 'Weeks 1-4 · Build the base', value: rate ? `${f1(at(4))} kg` : 'Hold steady', note: 'Follow the meal timings, drink your daily water and walk 20-30 minutes a day. Track every day on the tracker sheet.', color: C.navy2 },
      { label: 'Weeks 5-8 · Step it up', value: rate ? `${f1(at(8))} kg` : 'Hold steady', note: 'Add 2 strength sessions a week, reach 7,000+ steps a day and cut fried and sugary food to once a week.', color: C.teal },
      { label: 'Weeks 9-12 · Make it a habit', value: rate ? `${f1(at(12))} kg` : 'Hold steady', note: 'Aim for 150+ active minutes a week. Recheck your BMI, download a fresh report and set your next goal.', color: C.gold }
    ]);
    D.para('Target weight at the end of each phase is shown in each box (at a safe pace).', { size: 8.5, color: C.muted });

    D.section('Weekly Checkpoints');
    const rows = [];
    for (let wk = 0; wk <= 12; wk += 2) rows.push([wk === 0 ? 'Today' : `Week ${wk}`, fmtDate(addDays(c.now, wk * 7)), `${f1(at(wk))} kg`, f1(at(wk) / Math.pow(c.h / 100, 2)), wk === 0 ? 'Start the plan' : wk % 4 === 0 ? 'Recheck BMI, download a report' : 'Weigh in and update tracker']);
    D.table(['Checkpoint', 'Date', 'Target weight', 'BMI', 'To do'], rows, [0.15, 0.18, 0.17, 0.1, 0.4], { align: ['l', 'l', 'r', 'r', 'l'] });

    D.section('Your Daily Habits Checklist');
    D.bullets([
      `Eat about ${fmtInt(c.target)} kcal a day across 3 meals and 2 small snacks`,
      `Drink ${f1(c.water)} L of water, spread through the day`,
      'Fill half your plate with vegetables; include protein in every meal',
      'Move for at least 30 minutes and avoid sitting for more than an hour at a time',
      'Sleep 7-8 hours and keep regular meal and bed times'
    ]);
  }

  // ---- Doctor guidance and recommended tests ---------------------------------
  function buildDoctorPage(D, c) {
    D.newPage();
    const high = c.bmi >= 30 || c.bmi < 17;
    D.section('When to See a Doctor', 'BMI is a screening tool. A doctor can confirm what it means for you and check for related conditions early.');
    if (c.minor) D.callout('Please see a paediatrician', 'For anyone under 18, a doctor should review growth and weight using age-specific charts before any diet change.', C.blue);
    else if (high) D.callout('We recommend a doctor visit soon', `With a BMI of ${f1(c.bmi)}, a check-up in the next few weeks is a good idea. Take this report with you so your doctor can see your numbers.`, CAT[c.catKey].color, CAT[c.catKey].bg);
    else if (c.catKey === 'overweight') D.callout('Plan a routine check-up', 'Your BMI is slightly above the healthy range. A routine check-up in the next 3 months can rule out early signs of blood pressure, sugar or cholesterol problems.', CAT[c.catKey].color, CAT[c.catKey].bg);
    else D.callout('Keep up yearly check-ups', 'Your BMI does not suggest a weight-related problem. A yearly health check is still recommended for everyone.', C.green, CAT.normal.bg);

    D.section('Recommended Health Tests', 'Common tests to discuss with your doctor, based on your BMI group and age. Your doctor will decide what you actually need.');
    const often = (base) => (high || c.catKey === 'overweight' ? base[0] : base[1]);
    const rows = [
      ['Blood pressure', 'Extra weight raises blood pressure, often without symptoms', often(['Every 3-6 months', 'Once a year'])],
      ['Fasting blood sugar / HbA1c', 'Screens for prediabetes and type 2 diabetes', often(['Once a year', 'Every 3 years'])],
      ['Lipid profile', 'Checks cholesterol and triglycerides for heart risk', often(['Once a year', 'Every 3-5 years'])],
      ['Thyroid (TSH)', 'An under- or over-active thyroid can change weight', 'If weight changes without reason']
    ];
    if (c.catKey === 'overweight' || c.catKey === 'obese') rows.push(['Liver function test', 'Screens for fatty liver, common with extra weight', 'As advised by your doctor']);
    if (c.catKey === 'underweight') rows.push(['Complete blood count (CBC)', 'Checks for anaemia and nutrient deficiency', 'Once a year']);
    rows.push(['Vitamin D and B12', 'Low levels are common in India and cause tiredness', 'As advised by your doctor']);
    D.table(['Test', 'Why it matters', 'How often'], rows, [0.28, 0.47, 0.25]);

    D.section('Warning Signs: See a Doctor Promptly');
    D.bullets([
      'Losing or gaining more than 5% of your weight in 6 months without trying',
      'Chest pain, breathlessness on light effort, or swelling in the legs',
      'Excessive thirst, frequent urination or slow-healing wounds',
      'Loud snoring with daytime sleepiness, or constant tiredness'
    ]);
    D.section('Questions to Ask Your Doctor');
    D.bullets([
      'Is my weight affecting my blood pressure, sugar or cholesterol?',
      'What is a realistic target weight for me, and by when?',
      'Which tests should I repeat, and how often?'
    ]);
  }

  const TITLES = { bmi: 'BMI Analysis Report', diet: 'Diet & Nutrition Report', chart: 'Diet Chart', tracker: 'Diet Tracker' };

  async function render(pdfDoc, font, bold, id, insights) {
    const c = insights.calc;
    const D = createLayout(pdfDoc, font, bold, TITLES[id] || 'Health Report', fmtDateTime(c.now));
    if (id === 'bmi') buildBmi(D, c);
    else if (id === 'diet') buildDiet(D, c);
    else if (id === 'tracker') buildTracker(D, c);
    else {
      buildChart(D, c);
      // Diet tracker pages follow the chart in the same PDF.
      D.setTitle(TITLES.tracker);
      buildTracker(D, c);
    }
    const info = c.info || {};
    D.footers({ reportId: info.reportId || '—', generated: fmtDateTime(c.now) });
  }

  return { prepare, render, commit, compute };

})();
