/* BMI4U - calculators on the tool pages (v1.18):
   calorie (Mifflin-St Jeor), body fat (US Navy tape method),
   waist-to-height ratio. Each page has one form. Nothing is saved. */
(function () {
  function num(id) { var el = document.getElementById(id); return el ? parseFloat(el.value) : NaN; }
  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function round(n, d) { var p = Math.pow(10, d || 0); return Math.round(n * p) / p; }
  function fmt(n) { return Math.round(n).toLocaleString('en-IN'); }
  function track(name) { if (typeof window.gtag === 'function') window.gtag('event', name, { page_path: location.pathname }); }

  function bind(formId, calc) {
    var form = document.getElementById(formId);
    if (!form) return;
    var err = form.querySelector('.gd-error');
    var res = form.querySelector('.gd-result');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      var out = calc();
      if (typeof out === 'string' && out.indexOf('ERR:') === 0) {
        err.textContent = out.slice(4);
        res.classList.remove('show');
        return;
      }
      res.innerHTML = out;
      res.classList.add('show');
      track(formId + '_calculated');
    });
    return form;
  }

  /* ---------- Calorie calculator ---------- */
  bind('calCalc', function () {
    var age = num('tAge'), h = num('tHeight'), w = num('tWeight'), act = parseFloat(val('tActivity'));
    var male = val('tGender') === 'male';
    if (!(age >= 18 && age <= 100)) return 'ERR:This calculator is for adults: please enter an age from 18 to 100.';
    if (!(h >= 120 && h <= 230)) return 'ERR:Please enter a height between 120 and 230 cm.';
    if (!(w >= 30 && w <= 250)) return 'ERR:Please enter a weight between 30 and 250 kg.';
    var bmr = 10 * w + 6.25 * h - 5 * age + (male ? 5 : -161);
    var tdee = bmr * act;
    var floor = male ? 1500 : 1200;
    var lose = Math.max(tdee - 500, floor);
    return '<div class="gd-result-bmi">' + fmt(tdee) + '<small>kcal / day to maintain</small></div>' +
      '<div class="gd-tags"><span class="gd-tag normal">BMR: ' + fmt(bmr) + ' kcal</span></div>' +
      '<p><strong>To lose about 0.5 kg a week:</strong> ' + fmt(lose) + ' kcal / day' +
      (lose === floor ? ' (kept at the safe minimum)' : '') + '</p>' +
      '<p><strong>To gain weight slowly:</strong> ' + fmt(tdee + 300) + '–' + fmt(tdee + 500) + ' kcal / day</p>' +
      '<p><a href="index.html">Get your free BMI report and diet chart →</a></p>';
  });

  /* ---------- Body fat (US Navy) ---------- */
  var bf = document.getElementById('bfCalc');
  if (bf) {
    var g = document.getElementById('tGender');
    var hipWrap = document.getElementById('tHipWrap');
    var syncHip = function () { hipWrap.hidden = g.value !== 'female'; };
    g.addEventListener('change', syncHip);
    syncHip();
  }
  bind('bfCalc', function () {
    var male = val('tGender') === 'male';
    var h = num('tHeight'), neck = num('tNeck'), waist = num('tWaist'), hip = num('tHip');
    if (!(h >= 120 && h <= 230)) return 'ERR:Please enter a height between 120 and 230 cm.';
    if (!(neck >= 20 && neck <= 70)) return 'ERR:Please enter a neck size between 20 and 70 cm.';
    if (!(waist >= 40 && waist <= 200)) return 'ERR:Please enter a waist size between 40 and 200 cm.';
    if (!male && !(hip >= 50 && hip <= 200)) return 'ERR:Please enter a hip size between 50 and 200 cm.';
    var pct;
    if (male) {
      if (waist - neck <= 0) return 'ERR:Waist must be larger than neck. Please check your measurements.';
      pct = 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(h)) - 450;
    } else {
      if (waist + hip - neck <= 0) return 'ERR:Please check your measurements.';
      pct = 495 / (1.29579 - 0.35004 * Math.log10(waist + hip - neck) + 0.22100 * Math.log10(h)) - 450;
    }
    if (!isFinite(pct) || pct < 2 || pct > 70) return 'ERR:These measurements give an unlikely result. Please measure again.';
    var cuts = male ? [6, 14, 18, 25] : [14, 21, 25, 32];
    var cat = pct < cuts[0] ? ['Essential fat', 'under'] : pct < cuts[1] ? ['Athletes', 'normal'] :
      pct < cuts[2] ? ['Fitness', 'normal'] : pct < cuts[3] ? ['Average', 'over'] : ['Obese', 'obese'];
    return '<div class="gd-result-bmi">' + round(pct, 1) + '<small>% body fat</small></div>' +
      '<div class="gd-tags"><span class="gd-tag ' + cat[1] + '">' + cat[0] + '</span></div>' +
      '<p>Estimated with the US Navy tape method. Usually within about 3–4 points of a lab test.</p>' +
      '<p><a href="index.html">Get your free BMI report with body composition →</a></p>';
  });

  /* ---------- Waist-to-height ratio ---------- */
  bind('whCalc', function () {
    var waist = num('tWaist'), h = num('tHeight');
    var inch = val('tUnit') === 'in';
    var wc = inch ? waist * 2.54 : waist, hc = inch ? h * 2.54 : h;
    if (!(hc >= 100 && hc <= 250)) return 'ERR:Please enter a valid height (100–250 cm or 40–98 in).';
    if (!(wc >= 40 && wc <= 200)) return 'ERR:Please enter a valid waist (40–200 cm or 16–79 in).';
    var r = wc / hc;
    var cat = r < 0.4 ? ['Very slim', 'under'] : r < 0.5 ? ['Healthy', 'normal'] : r < 0.6 ? ['Increased risk', 'over'] : ['High risk', 'obese'];
    var target = hc / 2;
    var tShow = inch ? round(target / 2.54, 1) + ' in' : round(target, 1) + ' cm';
    return '<div class="gd-result-bmi">' + r.toFixed(2) + '<small>waist ÷ height</small></div>' +
      '<div class="gd-tags"><span class="gd-tag ' + cat[1] + '">' + cat[0] + '</span></div>' +
      '<p>For your height, keep your waist under <strong>' + tShow + '</strong>.</p>' +
      '<p><a href="index.html">Check your BMI and get a free health report →</a></p>';
  });
})();
