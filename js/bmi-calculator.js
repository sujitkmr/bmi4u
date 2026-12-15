/* =========================================================
   BMI-CALCULATOR.JS
   Powers the hero section's calculator card:
   - unit conversion (cm/ft, kg/lb)
   - BMI + category calculation
   - live BMI preview (ring, category, tip, figures)
   - BMI preview card
   - BMI Categories card highlighting
   - Your Health Summary card values (weight range, calories,
     body fat, water, goal)
   Stores the result on window.GymBMI.lastResult so the
   report-download module can use it.
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {

  const form = document.getElementById('bmiForm');
  if (!form) return;

  const heightInput = document.getElementById('height');
  const heightUnit = document.getElementById('heightUnit');
  const weightInput = document.getElementById('weight');
  const weightUnit = document.getElementById('weightUnit');
  const dobInput = document.getElementById('dob');
  const genderInput = document.getElementById('gender');

  const bmiValueEl = document.getElementById('bmiValue');
  const categoryPill = document.getElementById('categoryPill');
  const healthyRangeText = document.getElementById('healthyRangeText');
  const previewCard = document.getElementById('bmiPreview');
  const bmiRing = document.getElementById('bmiRing');
  const bmiBadge = document.getElementById('bmiBadge');
  const bmiCatIcon = document.getElementById('bmiCatIcon');
  const bmiCatDesc = document.getElementById('bmiCatDesc');
  const bmiTip = document.getElementById('bmiTip');
  const healthyKgText = document.getElementById('healthyKgText');
  const genderButtons = document.querySelectorAll('.bp-g');
  const stepNumber = document.getElementById('stepNumber');
  const stepDots = document.querySelectorAll('.step-dots .dot');

  const sumBmi = document.getElementById('sumBmi');
  const sumBmiCat = document.getElementById('sumBmiCat');
  const sumWeightRange = document.getElementById('sumWeightRange');
  const sumCalories = document.getElementById('sumCalories');
  const sumBodyFat = document.getElementById('sumBodyFat');
  const sumWater = document.getElementById('sumWater');
  const sumGoal = document.getElementById('sumGoal');
  const sumRangeSub = document.getElementById('sumRangeSub');
  const sumCaloriesSub = document.getElementById('sumCaloriesSub');
  const sumBodyFatSub = document.getElementById('sumBodyFatSub');
  const sumWaterSub = document.getElementById('sumWaterSub');
  const sumGoalSub = document.getElementById('sumGoalSub');

  const categoryCards = document.querySelectorAll('.category-card');

  const MIN_BMI = 15;
  const MAX_BMI = 40;

  // Upper input limits (and their unit-converted equivalents)
  const MAX_HEIGHT_FT = 10;                                    // 10 ft
  const MAX_HEIGHT_CM = Math.round(MAX_HEIGHT_FT * 30.48 * 10) / 10; // 304.8 cm
  const MAX_WEIGHT_KG = 500;                                   // 500 kg
  const MAX_WEIGHT_LB = Math.round((MAX_WEIGHT_KG / 0.453592) * 10) / 10; // 1102.3 lb
  const MAX_AGE = 100;                                         // 100 years

  /* ---------- helpers ---------- */

  function toMeters(value, unit) {
    // 'cm' -> value in cm; 'ft' -> value entered as decimal feet
    if (unit === 'cm') return value / 100;
    if (unit === 'ft') return value * 0.3048;
    return value;
  }

  function toKg(value, unit) {
    if (unit === 'kg') return value;
    if (unit === 'lb') return value * 0.453592;
    return value;
  }

  function parseDob(value) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;

    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const year = parseInt(match[3], 10);

    const date = new Date(year, month - 1, day);
    const isRealDate =
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day;

    return isRealDate ? date : null;
  }

  function calculateAge(dob) {
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return age;
  }

  function getCategory(bmi) {
    if (bmi < 18.5) return { key: 'underweight', label: 'Underweight' };
    if (bmi < 25) return { key: 'normal', label: 'Healthy Weight' };
    if (bmi < 30) return { key: 'overweight', label: 'Overweight' };
    return { key: 'obese', label: 'Obese' };
  }

  // Text, icon and tip shown in the live preview card per category
  const PREVIEW_INFO = {
    underweight: { icon: '🌱', badge: '↑', desc: 'Your BMI is below the healthy range.',
      tip: 'Add nutrient-rich meals and strength training.' },
    normal: { icon: '🌿', badge: '✓', desc: 'Your BMI is within the healthy range.',
      tip: 'Maintain a balanced diet and regular exercise.' },
    overweight: { icon: '🍃', badge: '!', desc: 'Your BMI is slightly above the healthy range.',
      tip: 'Daily walks and smaller portions add up.' },
    obese: { icon: '❤️', badge: '!', desc: 'Your BMI is well above the healthy range.',
      tip: 'A doctor can help you plan safe, steady weight loss.' }
  };
  const RING_LENGTH = 2 * Math.PI * 58;

  // Updates the whole preview card (number, ring, colours, figures,
  // category, tip). heightM is optional: when known, the healthy
  // weight range for that height is shown under 18.5 – 24.9.
  function updatePreview(bmi, heightM) {
    const category = getCategory(bmi);
    const info = PREVIEW_INFO[category.key];
    const clamped = Math.min(Math.max(bmi, MIN_BMI), MAX_BMI);
    const frac = 0.06 + 0.94 * ((clamped - MIN_BMI) / (MAX_BMI - MIN_BMI));

    bmiValueEl.textContent = (Math.round(bmi * 10) / 10).toFixed(1);
    categoryPill.textContent = category.label;
    categoryPill.className = 'category-pill cat-' + category.key;
    healthyRangeText.textContent = '18.5 – 24.9';
    if (!previewCard || !bmiRing) return;

    previewCard.classList.remove('cat-underweight', 'cat-normal', 'cat-overweight', 'cat-obese');
    previewCard.classList.add('cat-' + category.key);
    bmiRing.setAttribute('stroke-dasharray', `${(RING_LENGTH * frac).toFixed(1)} ${RING_LENGTH.toFixed(1)}`);
    bmiBadge.textContent = info.badge;
    bmiCatIcon.textContent = info.icon;
    bmiCatDesc.textContent = info.desc;
    bmiTip.textContent = info.tip;
    healthyKgText.textContent = heightM
      ? `≈ ${Math.round(18.5 * heightM * heightM)}–${Math.round(24.9 * heightM * heightM)} kg for your height`
      : '';
  }

  // Male / Female toggle in the preview mirrors the Gender field
  function syncGender() {
    const g = genderInput.value;
    if (previewCard) previewCard.dataset.gender = g || '';
    genderButtons.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.gender === g)));
  }

  function setText(el, text) { if (el) el.textContent = text; }
  // Colour of a grey/green sub-label: '' (green, good), 'warn' (orange), 'bad' (red), 'muted' (grey)
  function setTone(el, tone) {
    if (!el) return;
    el.classList.remove('is-warn', 'is-bad', 'is-muted');
    if (tone) el.classList.add('is-' + tone);
  }

  // Body-fat band (general adult ranges): Low / Healthy / High
  function bodyFatLabel(bf, gender) {
    const low = gender === 'male' ? 6 : 14;
    const high = gender === 'male' ? 25 : 32;
    if (bf < low) return 'Low';
    if (bf >= high) return 'High';
    return 'Healthy';
  }

  // Fills the "Your Health Summary" row. age/gender are optional:
  // without them calories and body fat show "—" until they are entered.
  function updateSummary(bmi, heightM, weightKg, age, gender) {
    const category = getCategory(bmi);
    const minKg = 18.5 * heightM * heightM;
    const maxKg = 24.9 * heightM * heightM;
    const water = weightKg * 0.033;
    const hasPerson = age >= 1 && (gender === 'male' || gender === 'female' || gender === 'other');

    setText(sumBmi, (Math.round(bmi * 10) / 10).toFixed(1));
    setText(sumBmiCat, category.label);
    setText(sumWeightRange, `${Math.round(minKg)} – ${Math.round(maxKg)} kg`);
    if (weightKg > maxKg) setText(sumRangeSub, `${Math.ceil(weightKg - maxKg)} kg above range`);
    else if (weightKg < minKg) setText(sumRangeSub, `${Math.ceil(minKg - weightKg)} kg below range`);
    else setText(sumRangeSub, 'You are in range ✓');

    if (hasPerson) {
      const calories = estimateCalories(weightKg, heightM * 100, age, gender);
      const bf = estimateBodyFat(bmi, age, gender);
      setText(sumCalories, `${calories.toLocaleString()} kcal`);
      setText(sumCaloriesSub, 'To maintain current weight');
      setText(sumBodyFat, `${bf.toFixed(0)} %`);
      setText(sumBodyFatSub, `${bodyFatLabel(bf, gender)} (estimate)`);
    } else {
      setText(sumCalories, '—');
      setText(sumCaloriesSub, 'Add date of birth & gender');
      setText(sumBodyFat, '—');
      setText(sumBodyFatSub, 'Add date of birth & gender');
    }

    setText(sumWater, `${water.toFixed(1)} L`);
    setText(sumWaterSub, 'Daily goal for your weight');
    setText(sumGoal, goalForCategory(category.key));
    if (category.key === 'normal') setText(sumGoalSub, 'Keep your current weight');
    else if (weightKg > maxKg) setText(sumGoalSub, `About ${Math.ceil(weightKg - maxKg)} kg to healthy range`);
    else setText(sumGoalSub, `About ${Math.ceil(minKg - weightKg)} kg to healthy range`);
    const tone = { normal: '', underweight: 'warn', overweight: 'warn', obese: 'bad' }[category.key];
    [sumBmiCat, sumRangeSub, sumGoalSub].forEach(el => setTone(el, tone));
    setTone(sumCaloriesSub, hasPerson ? '' : 'muted');
    setTone(sumBodyFatSub, !hasPerson ? 'muted'
      : { Low: 'warn', Healthy: '', High: 'bad' }[bodyFatLabel(estimateBodyFat(bmi, age, gender), gender)]);
    highlightCategoryCard(category.key);
  }

  // Age from the DOB field if it is complete and valid, else null
  function currentAge() {
    const v = dobInput.value.trim();
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(v)) return null;
    const dob = parseDob(v);
    if (!dob || dob > new Date()) return null;
    const age = calculateAge(dob);
    return age >= 1 && age <= MAX_AGE ? age : null;
  }

  // Live preview while typing: needs only height + weight within limits
  function livePreview() {
    const h = parseFloat(heightInput.value);
    const w = parseFloat(weightInput.value);
    if (!(h > 0) || !(w > 0)) return;
    if (h > (heightUnit.value === 'cm' ? MAX_HEIGHT_CM : MAX_HEIGHT_FT)) return;
    if (w > (weightUnit.value === 'kg' ? MAX_WEIGHT_KG : MAX_WEIGHT_LB)) return;
    const heightM = toMeters(h, heightUnit.value);
    const weightKg = toKg(w, weightUnit.value);
    if (heightM < 0.5) return; // ignore half-typed heights (e.g. "1" while typing 170)
    const bmi = weightKg / (heightM * heightM);
    if (bmi < 5 || bmi > 120) return;
    updatePreview(bmi, heightM);
    updateSummary(bmi, heightM, weightKg, currentAge(), genderInput.value);
  }

  function highlightCategoryCard(catKey) {
    categoryCards.forEach(card => {
      card.classList.toggle('active-cat', card.dataset.cat === catKey);
    });
  }

  function estimateBodyFat(bmi, age, gender) {
    const genderFactor = gender === 'male' ? 1 : 0;
    let bf = (1.20 * bmi) + (0.23 * age) - (10.8 * genderFactor) - 5.4;
    return Math.max(3, Math.min(60, bf));
  }

  function estimateCalories(weightKg, heightCm, age, gender) {
    // Mifflin-St Jeor, light activity multiplier
    let bmr;
    if (gender === 'male') {
      bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + 5;
    } else {
      bmr = 10 * weightKg + 6.25 * heightCm - 5 * age - 161;
    }
    return Math.round((bmr * 1.375) / 10) * 10;
  }

  function goalForCategory(catKey) {
    if (catKey === 'underweight') return 'Gain Weight';
    if (catKey === 'normal') return 'Maintain';
    return 'Lose Weight';
  }

  function updateHeightMax() {
    heightInput.max = heightUnit.value === 'cm' ? MAX_HEIGHT_CM : MAX_HEIGHT_FT;
  }

  function updateWeightMax() {
    weightInput.max = weightUnit.value === 'kg' ? MAX_WEIGHT_KG : MAX_WEIGHT_LB;
  }

  /* ---------- main calculation ---------- */

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const rawHeight = parseFloat(heightInput.value);
    const rawWeight = parseFloat(weightInput.value);
    const dobValue = dobInput.value.trim();
    const gender = genderInput.value;

    if (!rawHeight || !rawWeight || !dobValue || !gender) return;

    const heightMax = heightUnit.value === 'cm' ? MAX_HEIGHT_CM : MAX_HEIGHT_FT;
    const weightMax = weightUnit.value === 'kg' ? MAX_WEIGHT_KG : MAX_WEIGHT_LB;

    if (rawHeight > heightMax) {
      alert(`Height can't be more than ${MAX_HEIGHT_FT} ft (${MAX_HEIGHT_CM} cm). Please re-check your entry.`);
      heightInput.focus();
      return;
    }
    if (rawWeight > weightMax) {
      alert(`Weight can't be more than ${MAX_WEIGHT_KG} kg (${MAX_WEIGHT_LB} lb). Please re-check your entry.`);
      weightInput.focus();
      return;
    }

    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dobValue)) {
      alert('Please enter your date of birth in DD/MM/YYYY format.');
      dobInput.focus();
      return;
    }
    const dob = parseDob(dobValue);
    if (!dob) {
      alert('Please enter a valid date of birth.');
      dobInput.focus();
      return;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (dob > today) {
      alert('Date of birth cannot be in the future.');
      dobInput.focus();
      return;
    }

    const age = calculateAge(dob);

    if (age > MAX_AGE) {
      alert(`Age can't be more than ${MAX_AGE} years. Please re-check your date of birth.`);
      dobInput.focus();
      return;
    }
    if (age < 1) {
      alert('Please enter a valid date of birth.');
      dobInput.focus();
      return;
    }

    const heightM = toMeters(rawHeight, heightUnit.value);
    const weightKg = toKg(rawWeight, weightUnit.value);

    if (heightM <= 0 || weightKg <= 0) return;

    const bmi = weightKg / (heightM * heightM);
    const bmiRounded = Math.round(bmi * 10) / 10;
    const category = getCategory(bmi);

    // --- update preview card ---
    updatePreview(bmi, heightM);
    highlightCategoryCard(category.key);

    // step indicator -> step 2
    stepNumber.textContent = '2';
    stepDots.forEach(dot => dot.classList.toggle('active', dot.dataset.step === '2'));

    // --- update health summary ---
    const heightCm = heightM * 100;
    const calories = estimateCalories(weightKg, heightCm, age, gender);
    const bodyFat = estimateBodyFat(bmi, age, gender);
    const water = weightKg * 0.033;
    updateSummary(bmi, heightM, weightKg, age, gender);

    window.GymBMI.lastResult = {
      bmi: bmiRounded,
      category: category.label,
      weightRange: sumWeightRange.textContent,
      calories,
      bodyFat: bodyFat.toFixed(0),
      water: water.toFixed(1),
      goal: sumGoal.textContent,
      age,
      dob: dobValue,
      // Extra raw values (always metric) used by the extended
      // report sections in report-insights.js.
      heightCm: Math.round(heightCm * 10) / 10,
      weightKg: Math.round(weightKg * 10) / 10,
      gender,
      categoryKey: category.key
    };

    // Reveal the "Download Your Health Report" button (hidden until now)
    const calcReportBtn = document.getElementById('calcReportBtn');
    if (calcReportBtn) calcReportBtn.style.display = '';

    document.getElementById('bmiPreview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  /* ---------- DOB auto-formatting ---------- */
  dobInput.addEventListener('input', () => {
    let digits = dobInput.value.replace(/\D/g, '').slice(0, 8);
    let formatted = digits;

    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }

    dobInput.value = formatted;
  });

  /* ---------- unit label swap ---------- */
  heightUnit.addEventListener('change', () => {
    heightInput.placeholder = heightUnit.value === 'cm' ? 'Enter height' : 'Enter height (ft)';
    updateHeightMax();
  });
  weightUnit.addEventListener('change', () => {
    weightInput.placeholder = weightUnit.value === 'kg' ? 'Enter weight' : 'Enter weight (lb)';
    updateWeightMax();
  });

  /* ---------- initial state ---------- */
  updateHeightMax();
  updateWeightMax();
  [heightInput, weightInput].forEach(el => el.addEventListener('input', livePreview));
  [heightUnit, weightUnit].forEach(el => el.addEventListener('change', livePreview));
  genderInput.addEventListener('change', () => { syncGender(); livePreview(); });
  dobInput.addEventListener('input', livePreview);
  genderButtons.forEach(btn => btn.addEventListener('click', () => {
    genderInput.value = btn.dataset.gender;
    genderInput.dispatchEvent(new Event('change', { bubbles: true }));
  }));
  syncGender();
  updatePreview(23.5);
});
