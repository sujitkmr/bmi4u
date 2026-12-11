/* =========================================================
   REPORT-INSIGHTS.JS
   Extra sections for the three PDF reports (BMI / Diet /
   Diet Chart). Adds 30 items on top of what the reports
   already show, without changing the existing rows:

     Group A (from data the calculator already has)
       BMI report : BMI Prime, Ponderal Index, BMI scale bar,
                    Asian/Indian BMI cut-offs, weight to reach
                    healthy range, ideal body weight (4 formulas),
                    body surface area, lean body mass, health
                    risks, age-specific note, activity guideline
       Diet report: BMR, calories at each activity level,
                    calorie target for your goal, macronutrients,
                    fibre, salt & sugar limits, time to reach
                    healthy range at a safe pace
       Diet Chart : one-day meal plan with calories per meal,
                    water schedule, body composition (fat / lean
                    mass + body fat category)

     Group B (only when the optional popup fields are filled)
       waist-to-height ratio, waist-to-hip ratio, US Navy body
       fat estimate, calories for your activity level, meal plan
       for your diet preference, target weight / date plan

     Group C (history saved in this browser's localStorage)
       change since last report, progress to goal, trend chart

   Every optional input is optional: with all of them blank the
   reports still build, and the matching sections show a short
   "add X to see this" note instead.

   Depends on: pdf-lib (window.PDFLib), bmi-calculator.js
   (window.GymBMI.lastResult with heightCm/weightKg/gender).

   Exposes window.GymBMIInsights:
     prepare(lastResult) -> insights object (sections per report)
     draw(page, y, ctx, sections) -> { page, y }
     commit(insights)   -> saves this report to local history
     prefillForm()      -> fills optional popup fields from the
                           last saved profile
   ========================================================= */

window.GymBMIInsights = (function () {

  const PAGE_WIDTH = 595.28;
  const PAGE_HEIGHT = 841.89;
  const MARGIN = 50;
  const CONTENT_W = PAGE_WIDTH - 2 * MARGIN;

  const COLOR_TEXT = [0.07, 0.09, 0.15];
  const COLOR_HEADING = [0.15, 0.35, 0.85];
  const COLOR_MUTED = [0.45, 0.45, 0.5];
  const COLOR_RULE = [0.82, 0.85, 0.9];
  const COLOR_NAVY = [0.06, 0.09, 0.20];
  const COLOR_WHITE = [1, 1, 1];
  const COLOR_ROW_ALT = [0.97, 0.97, 0.98];
  const COLOR_HIGHLIGHT = [0.89, 0.93, 1.0];
  const COLOR_TRACK = [0.90, 0.90, 0.92];
  const BAND_COLORS = [
    [0.23, 0.51, 0.96], // underweight - blue
    [0.10, 0.55, 0.25], // healthy - green
    [0.90, 0.55, 0.10], // overweight - orange
    [0.80, 0.15, 0.15]  // obese - red
  ];

  const HISTORY_KEY = 'bmi4u.history.v1';
  const PROFILE_KEY = 'bmi4u.profile.v1';
  const HISTORY_MAX = 50;
  const SAME_SESSION_MS = 60 * 60 * 1000; // reports within 1h count as one

  const ACTIVITY = {
    sedentary: { label: 'Sedentary', factor: 1.2 },
    light: { label: 'Light (1-3 days/week)', factor: 1.375 },
    moderate: { label: 'Moderate (3-5 days/week)', factor: 1.55 },
    active: { label: 'Very active (6-7 days/week)', factor: 1.725 },
    extra: { label: 'Extra active', factor: 1.9 }
  };

  const DIET_LABELS = {
    veg: 'Vegetarian', egg: 'Eggetarian', nonveg: 'Non-vegetarian', vegan: 'Vegan'
  };

  // ---- small helpers ------------------------------------------------

  const r0 = (n) => Math.round(n);
  const r1 = (n) => Math.round(n * 10) / 10;
  const r2 = (n) => Math.round(n * 100) / 100;
  const r10 = (n) => Math.round(n / 10) * 10;
  const fmtInt = (n) => Math.round(n).toLocaleString('en-IN');
  const signed = (n, digits = 1) => (n > 0 ? '+' : '') + n.toFixed(digits);

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(d) {
    return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function fmtShortDate(d) {
    return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
  }
  function addDays(d, n) {
    const c = new Date(d.getTime());
    c.setDate(c.getDate() + n);
    return c;
  }

  // pdf-lib's standard fonts only encode WinAnsi; replace anything else.
  function safe(text) {
    return String(text)
      .replace(/[≥]/g, '>=').replace(/[≤]/g, '<=')
      .replace(/[→]/g, '->').replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
      .replace(/[^\x20-\x7E -ÿ–—•·…]/g, '?');
  }

  // Gender-weighted value: male, female, or the average for "other".
  function bySex(gender, male, female) {
    if (gender === 'male') return male;
    if (gender === 'female') return female;
    return (male + female) / 2;
  }

  function categoryKeyFor(bmi) {
    if (bmi < 18.5) return 'underweight';
    if (bmi < 25) return 'normal';
    if (bmi < 30) return 'overweight';
    return 'obese';
  }

  function readJson(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* storage full or blocked: history is optional */ }
  }

  function domVal(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }
  function domNum(id, min, max) {
    const n = parseFloat(domVal(id));
    if (isNaN(n) || n < min || n > max) return undefined;
    return n;
  }

  // ---- optional inputs ---------------------------------------------

  function readExtras() {
    const extras = {
      waist: domNum('reportWaist', 30, 250),
      hip: domNum('reportHip', 30, 250),
      neck: domNum('reportNeck', 15, 80),
      activity: ACTIVITY[domVal('reportActivity')] ? domVal('reportActivity') : undefined,
      diet: DIET_LABELS[domVal('reportDiet')] ? domVal('reportDiet') : undefined,
      targetWeight: domNum('reportTargetWeight', 20, 500),
      targetDate: undefined
    };
    const td = domVal('reportTargetDate');
    if (/^\d{4}-\d{2}-\d{2}$/.test(td)) {
      const [y, m, d] = td.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      if (!isNaN(date.getTime())) extras.targetDate = date;
    }
    return extras;
  }

  function prefillForm() {
    const p = readJson(PROFILE_KEY, null);
    if (!p) return;
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el && !el.value && v !== undefined && v !== null && v !== '') el.value = v;
    };
    set('reportNeck', p.neck);
    set('reportActivity', p.activity);
    set('reportDiet', p.diet);
    set('reportTargetWeight', p.targetWeight);
    set('reportTargetDate', p.targetDate);
  }

  // ---- calculations --------------------------------------------------

  function compute(r, extras, history, now) {
    const h = r.heightCm;
    const w = r.weightKg;
    const age = r.age;
    const g = r.gender;
    const hM = h / 100;
    const bmi = w / (hM * hM);
    const catKey = r.categoryKey || categoryKeyFor(bmi);
    const minHealthy = 18.5 * hM * hM;
    const maxHealthy = 24.9 * hM * hM;

    const c = { h, w, age, g, bmi, catKey, minHealthy, maxHealthy, now };

    // Group A ----------------------------------------------------
    c.bmiPrime = bmi / 25;
    c.ponderal = w / Math.pow(hM, 3);
    c.bsa = Math.sqrt((h * w) / 3600);
    c.leanBoer = bySex(g, 0.407 * w + 0.267 * h - 19.2, 0.252 * w + 0.473 * h - 48.3);

    if (bmi < 18.5) c.asian = 'Underweight';
    else if (bmi < 23) c.asian = 'Normal';
    else if (bmi < 25) c.asian = 'Overweight';
    else c.asian = 'Obese';

    if (w > maxHealthy) c.rangeMsg = `Lose about ${r1(w - maxHealthy)} kg to reach the healthy range`;
    else if (w < minHealthy) c.rangeMsg = `Gain about ${r1(minHealthy - w)} kg to reach the healthy range`;
    else c.rangeMsg = 'You are within the healthy range';

    const inchesOver60 = Math.max(0, h / 2.54 - 60);
    c.ibw = {
      devine: bySex(g, 50 + 2.3 * inchesOver60, 45.5 + 2.3 * inchesOver60),
      robinson: bySex(g, 52 + 1.9 * inchesOver60, 49 + 1.7 * inchesOver60),
      miller: bySex(g, 56.2 + 1.41 * inchesOver60, 53.1 + 1.36 * inchesOver60),
      hamwi: bySex(g, 48 + 2.7 * inchesOver60, 45.5 + 2.2 * inchesOver60),
      bmi22: 22 * hM * hM,
      valid: h >= 152.4
    };

    c.bmr = bySex(g, 10 * w + 6.25 * h - 5 * age + 5, 10 * w + 6.25 * h - 5 * age - 161);
    c.tdee = {};
    Object.keys(ACTIVITY).forEach((k) => { c.tdee[k] = c.bmr * ACTIVITY[k].factor; });

    // Calorie base: the user's activity level if given (group B),
    // otherwise the site's existing "light activity" estimate.
    const base = extras.activity ? r10(c.tdee[extras.activity]) : (r.calories || r10(c.tdee.light));
    c.calorieBase = base;
    const floor = r10(bySex(g, 1500, 1200));
    c.minor = age < 18;
    if (c.minor) c.calorieTarget = base; // no deficits/surpluses for under-18s
    else if (catKey === 'underweight') c.calorieTarget = base + 300;
    else if (catKey === 'normal') c.calorieTarget = base;
    else c.calorieTarget = Math.max(floor, base - 500);
    c.calorieTarget = r10(c.calorieTarget);

    const proteinPerKg = catKey === 'normal' ? 1.2 : 1.6;
    const proteinRefWeight = catKey === 'overweight' || catKey === 'obese' ? Math.min(w, maxHealthy) : w;
    c.protein = proteinPerKg * proteinRefWeight;
    c.proteinPerKg = proteinPerKg;
    c.fat = (c.calorieTarget * 0.25) / 9;
    c.carbs = Math.max(0, (c.calorieTarget - c.protein * 4 - c.fat * 9) / 4);
    c.fibre = (c.calorieTarget / 1000) * 14;
    c.sugarMax = (c.calorieTarget * 0.10) / 4;
    c.sugarIdeal = (c.calorieTarget * 0.05) / 4;

    if (c.minor) {
      // weight-change timelines are not appropriate for under-18s
    } else if (w > maxHealthy) {
      c.paceKg = 0.5;
      c.paceWeeks = Math.ceil((w - maxHealthy) / 0.5);
      c.paceVerb = 'lose';
    } else if (w < minHealthy) {
      c.paceKg = 0.25;
      c.paceWeeks = Math.ceil((minHealthy - w) / 0.25);
      c.paceVerb = 'gain';
    }

    c.bodyFat = parseFloat(r.bodyFat);
    c.fatMass = w * c.bodyFat / 100;
    c.leanMass = w - c.fatMass;
    c.water = parseFloat(r.water);

    // Group B ----------------------------------------------------
    c.extras = extras;
    if (extras.waist) {
      c.whtr = extras.waist / h;
      if (c.whtr < 0.4) c.whtrMsg = 'Below the usual range';
      else if (c.whtr < 0.5) c.whtrMsg = 'Healthy';
      else if (c.whtr < 0.6) c.whtrMsg = 'Increased health risk';
      else c.whtrMsg = 'High health risk';
    }
    if (extras.waist && extras.hip) {
      c.whr = extras.waist / extras.hip;
      const limit = g === 'male' ? 0.90 : 0.85;
      c.whrLimit = limit;
      c.whrMsg = c.whr > limit ? 'Raised risk (abdominal fat)' : 'Low risk';
    }
    if (extras.waist && extras.neck) {
      let navy;
      if (g === 'male' && extras.waist > extras.neck) {
        navy = 495 / (1.0324 - 0.19077 * Math.log10(extras.waist - extras.neck) + 0.15456 * Math.log10(h)) - 450;
      } else if (g !== 'male' && extras.hip && extras.waist + extras.hip > extras.neck) {
        navy = 495 / (1.29579 - 0.35004 * Math.log10(extras.waist + extras.hip - extras.neck) + 0.22100 * Math.log10(h)) - 450;
      }
      if (navy !== undefined && isFinite(navy) && navy > 2 && navy < 70) c.navyBf = navy;
    }

    if (extras.targetWeight && !c.minor) {
      const t = extras.targetWeight;
      c.target = { weight: t, bmi: t / (hM * hM), diff: t - w };
      const absDiff = Math.abs(c.target.diff);
      const isGain = c.target.diff > 0;
      const safeRate = isGain ? 0.5 : 1.0;
      if (extras.targetDate && extras.targetDate > now) {
        const weeks = (extras.targetDate - now) / (7 * 86400000);
        c.target.weeks = weeks;
        c.target.rate = absDiff / Math.max(weeks, 0.1);
        if (c.target.rate <= safeRate / 2) c.target.pace = 'Realistic';
        else if (c.target.rate <= safeRate) c.target.pace = 'Ambitious but safe';
        else c.target.pace = 'Too fast - consider a later date';
      } else {
        const rate = isGain ? 0.25 : 0.5;
        c.target.suggestedDate = addDays(now, Math.ceil((absDiff / rate) * 7));
        c.target.suggestedRate = rate;
      }
      c.target.dailyCalories = absDiff < 0.5
        ? c.calorieBase
        : r10(isGain ? c.calorieBase + 300 : Math.max(floor, c.calorieBase - 500));
    }

    // Group C ----------------------------------------------------
    // Previous reports (ignore ones from this same sitting).
    const past = history.filter((e) => now.getTime() - e.ts > SAME_SESSION_MS);
    c.history = past;
    c.prev = past.length ? past[past.length - 1] : null;
    const start = past.length ? past[0] : null;
    let goalWeight = extras.targetWeight;
    let goalLabel = 'your target weight';
    if (!goalWeight) {
      if (w > maxHealthy) { goalWeight = maxHealthy; goalLabel = 'the top of your healthy range'; }
      else if (w < minHealthy) { goalWeight = minHealthy; goalLabel = 'the bottom of your healthy range'; }
    }
    if (goalWeight && !c.minor) {
      const startW = start ? start.weightKg : w;
      const total = startW - goalWeight;
      const done = startW - w;
      let pct = 0;
      if (Math.abs(w - goalWeight) < 0.1) pct = 100;
      else if (Math.abs(total) >= 0.1) pct = Math.max(0, Math.min(100, (done / total) * 100));
      c.progress = {
        startW, startDate: start ? new Date(start.ts) : now, goalWeight, goalLabel,
        pct, remaining: goalWeight - w
      };
    }
    return c;
  }

  // ---- static content -------------------------------------------------

  const RISKS = {
    underweight: 'Being underweight can raise the risk of nutrient deficiencies, low bone density, weaker immunity, tiredness and hormonal problems.',
    normal: 'Your weight carries the lowest weight-related health risk. Keep it up with regular activity and balanced meals.',
    overweight: 'Being overweight raises the risk of high blood pressure, type 2 diabetes, high cholesterol, fatty liver and joint strain.',
    obese: 'Obesity carries a high risk of type 2 diabetes, heart disease, high blood pressure, sleep apnoea, fatty liver and joint problems.'
  };

  const MEALS = {
    veg: [
      'Vegetable poha or 2 besan chillas with curd',
      '1 fruit and a small handful of nuts',
      '2 rotis, dal, seasonal sabzi, salad and curd',
      'Roasted chana or sprouts chaat with green tea',
      '2 rotis or 1 cup rice, paneer or dal curry, vegetables'
    ],
    egg: [
      '2-egg omelette with 2 slices whole-wheat toast',
      '1 fruit and a small handful of nuts',
      '2 rotis, dal, seasonal sabzi, salad and curd',
      '1 boiled egg or sprouts chaat with green tea',
      '2 rotis, egg curry and vegetables'
    ],
    nonveg: [
      '2-egg omelette or chicken sandwich on whole-wheat bread',
      '1 fruit and a small handful of nuts',
      '1 cup rice or 2 rotis, chicken or fish curry, salad',
      'Buttermilk with roasted chana',
      '2 rotis, grilled chicken or fish, sauteed vegetables'
    ],
    vegan: [
      'Oats cooked in soy milk with fruit and seeds',
      '1 fruit and a small handful of nuts',
      '2 rotis, dal, seasonal sabzi and salad',
      'Roasted chana or peanut chaat with lemon tea',
      '2 rotis or 1 cup rice, tofu or chana curry, vegetables'
    ]
  };
  const MEAL_SLOTS = [
    ['Breakfast', '8:00 AM', 0.25],
    ['Mid-morning', '11:00 AM', 0.10],
    ['Lunch', '1:30 PM', 0.30],
    ['Evening snack', '5:00 PM', 0.10],
    ['Dinner', '8:00 PM', 0.25]
  ];
  const WATER_SLOTS = ['7:00 AM', '9:00 AM', '11:00 AM', '1:00 PM', '3:00 PM', '5:00 PM', '7:00 PM', '9:00 PM'];

  // ---- section builders ---------------------------------------------

  function addHint(list, text) {
    list.push({ type: 'para', text, muted: true });
  }

  function bmiSections(c) {
    const s = [];
    const ex = c.extras;

    s.push({ type: 'heading', text: 'Where You Are on the BMI Scale' });
    s.push({ type: 'scale', bmi: c.bmi });
    s.push({
      type: 'rows', rows: [
        ['BMI Prime', `${r2(c.bmiPrime).toFixed(2)} (1.00 = top of healthy range)`],
        ['Ponderal Index', `${r1(c.ponderal)} kg/m³ (typical adult 11-15)`],
        ['Asian / Indian BMI Cut-offs', `${c.asian} (normal 18.5-22.9, overweight 23-24.9, obese 25+)`],
        ['Healthy Range Gap', c.rangeMsg]
      ]
    });

    s.push({ type: 'heading', text: 'Ideal Body Weight' });
    if (c.ibw.valid) {
      s.push({
        type: 'table',
        head: ['Formula', 'Ideal weight'],
        widths: [0.6, 0.4],
        rows: [
          ['Devine (1974)', `${r1(c.ibw.devine)} kg`],
          ['Robinson (1983)', `${r1(c.ibw.robinson)} kg`],
          ['Miller (1983)', `${r1(c.ibw.miller)} kg`],
          ['Hamwi (1964)', `${r1(c.ibw.hamwi)} kg`],
          ['BMI 22 (mid healthy range)', `${r1(c.ibw.bmi22)} kg`]
        ]
      });
    } else {
      s.push({ type: 'rows', rows: [['BMI 22 (mid healthy range)', `${r1(c.ibw.bmi22)} kg`]] });
      addHint(s, 'The classic ideal-weight formulas are designed for heights of 152 cm (5 ft) and above.');
    }

    s.push({ type: 'heading', text: 'Body Size' });
    s.push({
      type: 'rows', rows: [
        ['Body Surface Area (Mosteller)', `${r2(c.bsa).toFixed(2)} m²`],
        ['Lean Body Mass (Boer)', `${r1(c.leanBoer)} kg`]
      ]
    });

    s.push({ type: 'heading', text: 'Body Measurements' });
    const m = [];
    if (c.whtr !== undefined) m.push(['Waist-to-Height Ratio', `${r2(c.whtr).toFixed(2)} - ${c.whtrMsg} (healthy 0.40-0.49)`]);
    if (c.whr !== undefined) m.push(['Waist-to-Hip Ratio', `${r2(c.whr).toFixed(2)} - ${c.whrMsg} (limit ${c.whrLimit.toFixed(2)})`]);
    if (c.navyBf !== undefined) m.push(['Body Fat (US Navy method)', `${r1(c.navyBf)}%`]);
    if (m.length) s.push({ type: 'rows', rows: m });
    const missing = [];
    if (!ex.waist) missing.push('waist');
    if (!ex.hip) missing.push('hip');
    if (!ex.neck) missing.push('neck');
    if (missing.length) {
      addHint(s, `Add your ${missing.join(', ')} measurement${missing.length > 1 ? 's' : ''} in the report form to see waist-to-height ratio, waist-to-hip ratio and a tape-measure body fat estimate.`);
    }

    s.push({ type: 'heading', text: 'What Your BMI Means for Your Health' });
    s.push({ type: 'para', text: RISKS[c.catKey] });
    if (c.age < 18) {
      s.push({ type: 'para', text: 'Age note: for anyone under 18, BMI should be read against age- and sex-specific percentile charts. The adult categories above are shown for reference only.' });
    } else if (c.age >= 65) {
      s.push({ type: 'para', text: 'Age note: for adults over 65, a BMI slightly above 25 is often considered acceptable, and keeping muscle strength matters as much as the number on the scale.' });
    } else {
      s.push({ type: 'para', text: 'Age note: BMI does not tell muscle from fat. Very muscular people can score as overweight without carrying excess fat.' });
    }

    s.push({ type: 'heading', text: 'Recommended Physical Activity' });
    if (c.age < 18) {
      s.push({ type: 'bullets', items: ['At least 60 minutes a day of moderate to vigorous activity', 'Muscle- and bone-strengthening activity at least 3 days a week', 'Limit recreational screen time'] });
    } else {
      const items = ['150-300 minutes a week of moderate activity (brisk walking, cycling) or 75-150 minutes of vigorous activity', 'Muscle-strengthening exercise on 2 or more days a week', 'Break up long periods of sitting; aim for 7,000-10,000 steps a day'];
      if (c.age >= 65) items.push('Balance and strength training on 3 or more days a week to prevent falls');
      s.push({ type: 'bullets', items });
    }

    // Group C
    s.push({ type: 'heading', text: 'Your Progress' });
    if (c.prev) {
      const prevDate = new Date(c.prev.ts);
      const days = Math.max(1, Math.round((c.now - prevDate) / 86400000));
      const rows = [
        ['Last Report', `${fmtDate(prevDate)} (${days} day${days > 1 ? 's' : ''} ago)`],
        ['Weight Change', `${signed(c.w - c.prev.weightKg)} kg (${r1(c.prev.weightKg)} -> ${r1(c.w)} kg)`],
        ['BMI Change', `${signed(c.bmi - c.prev.bmi)} (${r1(c.prev.bmi)} -> ${r1(c.bmi)})`]
      ];
      if (c.prev.bodyFat !== undefined && !isNaN(c.bodyFat)) rows.push(['Body Fat Change', `${signed(c.bodyFat - c.prev.bodyFat, 0)}%`]);
      if (c.prev.waist && c.extras.waist) rows.push(['Waist Change', `${signed(c.extras.waist - c.prev.waist)} cm`]);
      s.push({ type: 'rows', rows });
    } else {
      addHint(s, 'This is your first report on this device. Download a report again after your next weigh-in to see what changed.');
    }
    if (c.progress) {
      const p = c.progress;
      s.push({
        type: 'progress', pct: p.pct,
        label: `${r0(p.pct)}% of the way from ${r1(p.startW)} kg (${fmtDate(p.startDate)}) to ${r1(p.goalWeight)} kg, ${p.goalLabel}`
      });
      if (Math.abs(p.remaining) >= 0.1) {
        s.push({ type: 'rows', rows: [['Still to Go', `${Math.abs(r1(p.remaining))} kg to ${p.remaining < 0 ? 'lose' : 'gain'}`]] });
      }
    }
    const points = c.history.slice(-9).map((e) => ({ date: new Date(e.ts), weight: e.weightKg, bmi: e.bmi }));
    points.push({ date: c.now, weight: c.w, bmi: c.bmi });
    if (points.length >= 2) {
      s.push({ type: 'subheading', text: 'Weight Trend' });
      s.push({ type: 'chart', points });
    } else {
      addHint(s, 'Your weight trend chart will appear from your second report onwards. History is saved only in this browser.');
    }

    s.push({ type: 'heading', text: 'Next Steps' });
    s.push({
      type: 'bullets', items: [
        'Weigh yourself at the same time of day, once a week',
        'Recheck your BMI and download a fresh report in 4 weeks to track progress',
        'Share this report with your doctor or dietitian if you have any health conditions'
      ]
    });
    return s;
  }

  function dietSections(c) {
    const s = [];
    const ex = c.extras;

    s.push({ type: 'heading', text: 'Your Energy Needs' });
    s.push({ type: 'rows', rows: [['Basal Metabolic Rate (BMR)', `${fmtInt(c.bmr)} kcal/day (calories burned at complete rest)`]] });
    const keys = Object.keys(ACTIVITY);
    s.push({
      type: 'table',
      head: ['Activity level', 'Calories to maintain weight'],
      widths: [0.6, 0.4],
      rows: keys.map((k) => [ACTIVITY[k].label, `${fmtInt(r10(c.tdee[k]))} kcal`]),
      highlight: keys.indexOf(ex.activity || 'light')
    });
    if (ex.activity) {
      s.push({ type: 'rows', rows: [['Your Activity Level', `${ACTIVITY[ex.activity].label} - ${fmtInt(c.calorieBase)} kcal/day to maintain`]] });
    } else {
      addHint(s, 'Choose your activity level in the report form to base your targets on it. Light activity is assumed for now (highlighted row).');
    }

    s.push({ type: 'heading', text: 'Your Daily Targets' });
    const goalText = c.minor ? 'support healthy growth'
      : c.catKey === 'underweight' ? 'gain weight (+300 kcal surplus)'
      : c.catKey === 'normal' ? 'maintain weight' : 'lose weight (-500 kcal deficit)';
    s.push({
      type: 'rows', rows: [
        ['Calorie Target', `${fmtInt(c.calorieTarget)} kcal/day to ${goalText}`],
        ['Protein', `${r0(c.protein)} g/day (${c.proteinPerKg} g per kg)`],
        ['Carbohydrates', `${r0(c.carbs)} g/day`],
        ['Fat', `${r0(c.fat)} g/day (25% of calories)`],
        ['Fibre', `${r0(c.fibre)} g/day or more`],
        ['Salt', 'Under 5 g/day (about 1 teaspoon, 2,000 mg sodium)'],
        ['Added Sugar', `Under ${r0(c.sugarMax)} g/day; ideally under ${r0(c.sugarIdeal)} g`]
      ]
    });
    s.push({ type: 'macrobar', protein: c.protein * 4, carbs: c.carbs * 4, fat: c.fat * 9 });

    s.push({ type: 'heading', text: 'Time to Reach a Healthy Weight' });
    if (c.minor) {
      s.push({ type: 'para', text: 'For anyone under 18, weight goals should be set with a doctor or paediatric dietitian, since growth needs extra energy. Focus on balanced meals and daily activity rather than calorie cutting.' });
    } else if (c.paceWeeks) {
      s.push({
        type: 'para',
        text: `At a safe pace of ${c.paceKg} kg a week you could ${c.paceVerb} the ${c.paceVerb === 'lose' ? 'extra' : 'needed'} weight in about ${c.paceWeeks} weeks, around ${fmtDate(addDays(c.now, c.paceWeeks * 7))}.`
      });
    } else {
      s.push({ type: 'para', text: 'You are already in the healthy weight range. Focus on keeping your weight steady within it.' });
    }

    s.push({ type: 'heading', text: 'Your Target Plan' });
    if (c.target) {
      const t = c.target;
      const rows = [
        ['Target Weight', `${r1(t.weight)} kg (${signed(t.diff)} kg from today)`],
        ['BMI at Target', `${r1(t.bmi)} (${categoryLabel(categoryKeyFor(t.bmi))})`]
      ];
      if (t.weeks !== undefined) {
        rows.push(['Target Date', `${fmtDate(ex.targetDate)} (${Math.max(1, Math.round(t.weeks))} weeks away)`]);
        rows.push(['Weekly Change Needed', `${r2(t.rate).toFixed(2)} kg/week - ${t.pace}`]);
      } else if (t.suggestedDate) {
        rows.push(['Suggested Target Date', `${fmtDate(t.suggestedDate)} at ${t.suggestedRate} kg/week`]);
      }
      rows.push(['Daily Calories for This Plan', `${fmtInt(t.dailyCalories)} kcal`]);
      s.push({ type: 'rows', rows });
      if (t.bmi < 18.5) addHint(s, 'Your target weight is below the healthy BMI range. Please check it with a doctor.');
    } else if (c.minor) {
      addHint(s, 'Personal weight targets are not calculated for under-18s.');
    } else {
      addHint(s, 'Add a target weight (and optionally a target date) in the report form to get a personal plan with weekly targets.');
    }
    return s;
  }

  function categoryLabel(key) {
    return { underweight: 'Underweight', normal: 'Healthy Weight', overweight: 'Overweight', obese: 'Obese' }[key];
  }

  function chartSections(c) {
    const s = [];
    const ex = c.extras;
    const diet = ex.diet || 'veg';

    s.push({ type: 'heading', text: 'Sample One-Day Meal Plan' });
    s.push({
      type: 'para',
      text: `Built around ${fmtInt(c.calorieTarget)} kcal/day${ex.diet ? ` for a ${DIET_LABELS[diet].toLowerCase()} diet` : ''}. Adjust portion sizes so each meal stays close to its calorie figure.`
    });
    s.push({
      type: 'table',
      head: ['Meal', 'Time', 'Calories', 'What to eat'],
      widths: [0.17, 0.13, 0.13, 0.57],
      rows: MEAL_SLOTS.map(([name, time, share], i) => [name, time, `${fmtInt(r10(c.calorieTarget * share))} kcal`, MEALS[diet][i]])
    });
    if (!ex.diet) addHint(s, 'Shown as vegetarian. Choose your diet preference in the report form to get a plan that matches it.');

    s.push({ type: 'heading', text: 'Water Schedule' });
    const totalMl = (isNaN(c.water) ? c.w * 0.033 : c.water) * 1000;
    const per = r10(totalMl / WATER_SLOTS.length);
    s.push({
      type: 'table',
      head: WATER_SLOTS,
      widths: WATER_SLOTS.map(() => 1 / WATER_SLOTS.length),
      rows: [WATER_SLOTS.map(() => `${per} ml`)]
    });
    s.push({ type: 'para', text: 'Drink more on hot days and when you exercise. Plain water, buttermilk and unsweetened drinks all count.', muted: true });

    s.push({ type: 'heading', text: 'Body Composition' });
    if (!isNaN(c.bodyFat)) {
      const male = c.g === 'male';
      const bands = male
        ? [['Essential fat', '2-5%', 2, 5], ['Athletes', '6-13%', 6, 13], ['Fitness', '14-17%', 14, 17], ['Average', '18-24%', 18, 24], ['Obese', '25% +', 25, 100]]
        : [['Essential fat', '10-13%', 10, 13], ['Athletes', '14-20%', 14, 20], ['Fitness', '21-24%', 21, 24], ['Average', '25-31%', 25, 31], ['Obese', '32% +', 32, 100]];
      const bf = Math.round(c.bodyFat);
      let idx = bands.findIndex((b) => bf <= b[3]);
      if (idx === -1) idx = bands.length - 1;
      s.push({
        type: 'rows', rows: [
          ['Estimated Body Fat', `${bf}% - ${bands[idx][0]}`],
          ['Fat Mass', `${r1(c.fatMass)} kg`],
          ['Lean Mass (muscle, bone, water)', `${r1(c.leanMass)} kg`]
        ]
      });
      s.push({
        type: 'table',
        head: ['Category', male ? 'Men' : (c.g === 'female' ? 'Women' : 'Women (shown)')],
        widths: [0.6, 0.4],
        rows: bands.map((b) => [b[0], b[1]]),
        highlight: idx
      });
    }
    return s;
  }

  function prepare(lastResult) {
    if (!lastResult || !lastResult.heightCm || !lastResult.weightKg) return null;
    const now = new Date();
    const extras = readExtras();
    const history = readJson(HISTORY_KEY, []).filter((e) => e && typeof e.ts === 'number');
    const c = compute(lastResult, extras, history, now);
    return {
      calc: c,
      sections: {
        bmi: bmiSections(c),
        diet: dietSections(c),
        chart: chartSections(c)
      }
    };
  }

  // Saves this report to local history + remembers the optional profile.
  function commit(insights) {
    if (!insights) return;
    const c = insights.calc;
    let history = readJson(HISTORY_KEY, []).filter((e) => e && typeof e.ts === 'number');
    const entry = {
      ts: c.now.getTime(),
      weightKg: r1(c.w),
      bmi: r1(c.bmi),
      bodyFat: isNaN(c.bodyFat) ? undefined : c.bodyFat,
      waist: c.extras.waist
    };
    // Several downloads in one sitting count as one entry.
    const last = history[history.length - 1];
    if (last && entry.ts - last.ts < SAME_SESSION_MS) history[history.length - 1] = Object.assign({}, entry, { ts: last.ts });
    else history.push(entry);
    history = history.slice(-HISTORY_MAX);
    writeJson(HISTORY_KEY, history);

    const ex = c.extras;
    const td = ex.targetDate
      ? `${ex.targetDate.getFullYear()}-${String(ex.targetDate.getMonth() + 1).padStart(2, '0')}-${String(ex.targetDate.getDate()).padStart(2, '0')}`
      : undefined;
    writeJson(PROFILE_KEY, {
      neck: ex.neck, activity: ex.activity, diet: ex.diet, targetWeight: ex.targetWeight, targetDate: td
    });
  }

  // ---- drawing -----------------------------------------------------------

  function wrap(text, font, size, maxWidth) {
    const words = safe(text).split(' ');
    const lines = [];
    let line = '';
    words.forEach((word) => {
      const test = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    });
    if (line) lines.push(line);
    return lines;
  }

  function draw(page, y, ctx, sections) {
    const { font, fontBold, addPage } = ctx;
    const { rgb } = window.PDFLib;
    const col = (c) => rgb(c[0], c[1], c[2]);

    function ensure(h) {
      if (y - h < MARGIN) {
        page = addPage();
        y = PAGE_HEIGHT - MARGIN;
      }
    }
    function text(str, x, yy, size, bold, color) {
      page.drawText(safe(str), { x, y: yy, size, font: bold ? fontBold : font, color: col(color || COLOR_TEXT) });
    }

    (sections || []).forEach((sec, i) => {
      switch (sec.type) {
        case 'heading': {
          ensure(60); // keep a heading with at least a little content
          y -= i === 0 ? 4 : 10;
          text(sec.text, MARGIN, y, 12.5, true, COLOR_HEADING);
          page.drawLine({
            start: { x: MARGIN, y: y - 5 }, end: { x: PAGE_WIDTH - MARGIN, y: y - 5 },
            thickness: 0.6, color: col(COLOR_RULE)
          });
          y -= 21;
          break;
        }
        case 'subheading': {
          ensure(40);
          y -= 4;
          text(sec.text, MARGIN, y, 10.5, true, COLOR_TEXT);
          y -= 16;
          break;
        }
        case 'rows': {
          sec.rows.forEach(([label, value]) => {
            const lines = wrap(`${label}: ${value}`, font, 10.5, CONTENT_W);
            ensure(lines.length * 15);
            lines.forEach((ln) => { text(ln, MARGIN, y, 10.5, false); y -= 15; });
          });
          y -= 3;
          break;
        }
        case 'para': {
          const size = sec.muted ? 9 : 10.5;
          const lh = sec.muted ? 12.5 : 15;
          const lines = wrap(sec.text, font, size, CONTENT_W);
          ensure(lines.length * lh);
          lines.forEach((ln) => { text(ln, MARGIN, y, size, false, sec.muted ? COLOR_MUTED : COLOR_TEXT); y -= lh; });
          y -= 3;
          break;
        }
        case 'bullets': {
          sec.items.forEach((item) => {
            const lines = wrap(item, font, 10.5, CONTENT_W - 14);
            ensure(lines.length * 15);
            text('•', MARGIN + 2, y, 10.5, false);
            lines.forEach((ln) => { text(ln, MARGIN + 14, y, 10.5, false); y -= 15; });
          });
          y -= 3;
          break;
        }
        case 'table': {
          const size = 9;
          const pad = 5;
          const widths = sec.widths.map((f) => f * CONTENT_W);
          const cellLines = (row, bold) => row.map((cell, ci) => wrap(cell, bold ? fontBold : font, size, widths[ci] - 2 * pad));
          const drawRow = (row, kind, ri) => {
            const lines = cellLines(row, kind !== 'body');
            const rowH = Math.max(...lines.map((l) => l.length)) * 11 + 8;
            if (y - rowH < MARGIN) {
              page = addPage();
              y = PAGE_HEIGHT - MARGIN;
            }
            let bg = null;
            if (kind === 'head') bg = COLOR_NAVY;
            else if (kind === 'highlight') bg = COLOR_HIGHLIGHT;
            else if (ri % 2 === 1) bg = COLOR_ROW_ALT;
            if (bg) page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT_W, height: rowH, color: col(bg) });
            page.drawRectangle({
              x: MARGIN, y: y - rowH, width: CONTENT_W, height: rowH,
              borderColor: col(COLOR_RULE), borderWidth: 0.6
            });
            let x = MARGIN;
            lines.forEach((cl, ci) => {
              cl.forEach((ln, li) => {
                text(ln, x + pad, y - 11 - li * 11, size, kind !== 'body', kind === 'head' ? COLOR_WHITE : COLOR_TEXT);
              });
              x += widths[ci];
            });
            y -= rowH;
          };
          ensure(40);
          drawRow(sec.head, 'head', -1);
          sec.rows.forEach((row, ri) => drawRow(row, ri === sec.highlight ? 'highlight' : 'body', ri));
          y -= 18;
          break;
        }
        case 'scale': {
          ensure(62);
          const lo = 15, hi = 40;
          const cuts = [lo, 18.5, 25, 30, hi];
          const labels = ['Underweight', 'Healthy', 'Overweight', 'Obese'];
          const xFor = (v) => MARGIN + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * CONTENT_W;
          const barTop = y - 18;
          const barH = 12;
          // marker label above the bar
          const mx = xFor(sec.bmi);
          const label = `You: ${r1(sec.bmi).toFixed(1)}`;
          const lw = fontBold.widthOfTextAtSize(label, 9);
          text(label, Math.min(PAGE_WIDTH - MARGIN - lw, Math.max(MARGIN, mx - lw / 2)), y - 6, 9, true);
          for (let k = 0; k < 4; k++) {
            const x0 = xFor(cuts[k]);
            const x1 = xFor(cuts[k + 1]);
            page.drawRectangle({ x: x0, y: barTop - barH, width: x1 - x0, height: barH, color: col(BAND_COLORS[k]) });
            const tw = font.widthOfTextAtSize(labels[k], 8);
            text(labels[k], (x0 + x1) / 2 - tw / 2, barTop - barH - 11, 8, false, COLOR_MUTED);
          }
          [18.5, 25, 30].forEach((v) => {
            const t = String(v);
            const tw = font.widthOfTextAtSize(t, 7.5);
            text(t, xFor(v) - tw / 2, barTop - barH - 21, 7.5, false, COLOR_MUTED);
          });
          // marker: dot above the bar + line through it
          page.drawCircle({ x: mx, y: barTop + 2, size: 3, color: col(COLOR_NAVY) });
          page.drawLine({ start: { x: mx, y: barTop + 2 }, end: { x: mx, y: barTop - barH - 2 }, thickness: 2, color: col(COLOR_NAVY) });
          y = barTop - barH - 42;
          break;
        }
        case 'progress': {
          const lines = wrap(sec.label, font, 9.5, CONTENT_W);
          ensure(24 + lines.length * 13);
          const barH = 10;
          page.drawRectangle({ x: MARGIN, y: y - barH, width: CONTENT_W, height: barH, color: col(COLOR_TRACK) });
          const fillW = (Math.max(0, Math.min(100, sec.pct)) / 100) * CONTENT_W;
          if (fillW > 0) page.drawRectangle({ x: MARGIN, y: y - barH, width: fillW, height: barH, color: col(BAND_COLORS[1]) });
          y -= barH + 14;
          lines.forEach((ln) => { text(ln, MARGIN, y, 9.5, false); y -= 13; });
          y -= 4;
          break;
        }
        case 'macrobar': {
          ensure(34);
          const total = sec.protein + sec.carbs + sec.fat;
          if (total <= 0) break;
          const parts = [['Protein', sec.protein, BAND_COLORS[0]], ['Carbs', sec.carbs, BAND_COLORS[1]], ['Fat', sec.fat, BAND_COLORS[2]]];
          let x = MARGIN;
          const barH = 12;
          parts.forEach(([name, kcal, color]) => {
            const wPart = (kcal / total) * CONTENT_W;
            page.drawRectangle({ x, y: y - barH, width: wPart, height: barH, color: col(color) });
            const lbl = `${name} ${Math.round((kcal / total) * 100)}%`;
            const tw = font.widthOfTextAtSize(lbl, 8);
            if (tw + 6 < wPart) text(lbl, x + wPart / 2 - tw / 2, y - barH + 3.5, 8, true, COLOR_WHITE);
            x += wPart;
          });
          y -= barH + 14;
          break;
        }
        case 'chart': {
          const chartH = 120;
          ensure(chartH + 30);
          const pts = sec.points;
          const ws = pts.map((p) => p.weight);
          let minW = Math.min(...ws);
          let maxW = Math.max(...ws);
          if (maxW - minW < 2) { minW -= 1; maxW += 1; }
          const padV = (maxW - minW) * 0.15;
          minW -= padV; maxW += padV;
          const left = MARGIN + 34;
          const right = PAGE_WIDTH - MARGIN - 10;
          const top = y - 6;
          const bottom = y - chartH;
          // axes + grid
          page.drawRectangle({ x: MARGIN, y: bottom - 22, width: CONTENT_W, height: chartH + 28, borderColor: col(COLOR_RULE), borderWidth: 0.6 });
          [0, 0.5, 1].forEach((f) => {
            const gy = bottom + f * (top - bottom);
            page.drawLine({ start: { x: left, y: gy }, end: { x: right, y: gy }, thickness: 0.4, color: col(COLOR_RULE) });
            text(`${r1(minW + f * (maxW - minW))}`, MARGIN + 4, gy - 3, 7.5, false, COLOR_MUTED);
          });
          const step = pts.length > 1 ? (right - left - 20) / (pts.length - 1) : 0;
          const coords = pts.map((p, k) => [left + 10 + k * step, bottom + ((p.weight - minW) / (maxW - minW)) * (top - bottom)]);
          for (let k = 1; k < coords.length; k++) {
            page.drawLine({ start: { x: coords[k - 1][0], y: coords[k - 1][1] }, end: { x: coords[k][0], y: coords[k][1] }, thickness: 1.6, color: col(COLOR_HEADING) });
          }
          coords.forEach(([cx, cy], k) => {
            page.drawCircle({ x: cx, y: cy, size: 2.8, color: col(COLOR_HEADING) });
            const v = `${r1(pts[k].weight)}`;
            const vw = font.widthOfTextAtSize(v, 7.5);
            text(v, cx - vw / 2, cy + 6, 7.5, true);
            const d = fmtShortDate(pts[k].date);
            const dw = font.widthOfTextAtSize(d, 7);
            text(d, cx - dw / 2, bottom - 10, 7, false, COLOR_MUTED);
            const b = `BMI ${r1(pts[k].bmi)}`;
            const bw = font.widthOfTextAtSize(b, 6.5);
            text(b, cx - bw / 2, bottom - 18, 6.5, false, COLOR_MUTED);
          });
          y = bottom - 34;
          break;
        }
        default:
          break;
      }
    });

    return { page, y };
  }

  return { prepare, draw, commit, prefillForm, compute };

})();
