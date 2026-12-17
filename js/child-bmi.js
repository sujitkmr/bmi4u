/* BMI4U child & teen BMI calculator (v1.26). WHO 2007 BMI-for-age z-score and percentile. */
(function () {
  var form = document.getElementById('kidCalc');
  if (!form || !window.BMI4U_WHO_BFA) return;
  var $ = function (id) { return document.getElementById(id); };
  function erf(x) { var t = 1 / (1 + 0.3275911 * Math.abs(x)); var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
  function pct(z) { return 50 * (1 + erf(z / Math.SQRT2)); }
  function bmiAt(r, z) { return r[1] * Math.pow(1 + r[0] * r[2] * z, 1 / r[0]); }
  function zscore(r, bmi) {
    var L = r[0], M = r[1], S = r[2];
    var z = (Math.pow(bmi / M, L) - 1) / (L * S);
    // WHO restricted application of the LMS method beyond +/-3 SD
    if (z > 3) { var sd3 = bmiAt(r, 3), sd23 = sd3 - bmiAt(r, 2); z = 3 + (bmi - sd3) / sd23; }
    if (z < -3) { var sdm3 = bmiAt(r, -3), sd23n = bmiAt(r, -2) - sdm3; z = -3 + (bmi - sdm3) / sd23n; }
    return z;
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('kidErr'); err.textContent = '';
    var sex = form.querySelector('input[name="kidSex"]:checked');
    var y = parseInt($('kidYears').value, 10), mo = parseInt($('kidMonths').value || '0', 10);
    var cm = parseFloat($('kidHeight').value), kg = parseFloat($('kidWeight').value);
    if (!sex) { err.textContent = 'Please choose boy or girl.'; return; }
    var months = y * 12 + (isNaN(mo) ? 0 : mo);
    if (!(months >= 61 && months <= 228)) { err.textContent = 'This calculator is for ages 5 years 1 month to 19 years. For adults use the regular BMI calculator.'; return; }
    if (!(cm >= 80 && cm <= 220)) { err.textContent = 'Please enter a height between 80 and 220 cm.'; return; }
    if (!(kg >= 10 && kg <= 200)) { err.textContent = 'Please enter a weight between 10 and 200 kg.'; return; }
    var r = window.BMI4U_WHO_BFA[sex.value][months - 61];
    var m = cm / 100, bmi = kg / (m * m), z = zscore(r, bmi), p = pct(z);
    var cat, cls, tip;
    if (z < -3) { cat = 'Severe thinness'; cls = 'under'; tip = 'Please see a paediatrician soon to check growth and nutrition.'; }
    else if (z < -2) { cat = 'Thinness (underweight)'; cls = 'under'; tip = 'Talk to a paediatrician about growth and a calorie-rich, balanced diet.'; }
    else if (z <= 1) { cat = 'Healthy weight'; cls = 'normal'; tip = 'Keep up active play (60 minutes a day) and balanced home meals.'; }
    else if (z <= 2) { cat = 'Overweight'; cls = 'over'; tip = 'Focus on more activity, less screen time and fewer sugary drinks and fried snacks. Do not put a child on a strict diet without a doctor.'; }
    else { cat = 'Obese'; cls = 'obese'; tip = 'Please see a paediatrician. They can check blood pressure and blood sugar and plan healthy changes for the whole family.'; }
    var lo = bmiAt(r, -2) * m * m, hi = bmiAt(r, 1) * m * m;
    var pr = p < 1 ? 'below the 1st' : p > 99 ? 'above the 99th' : Math.round(p) + (Math.round(p) % 10 === 1 && Math.round(p) !== 11 ? 'st' : Math.round(p) % 10 === 2 && Math.round(p) !== 12 ? 'nd' : Math.round(p) % 10 === 3 && Math.round(p) !== 13 ? 'rd' : 'th');
    $('kidResult').innerHTML =
      '<div class="gd-result-bmi">' + bmi.toFixed(1) + '<small>kg/m²</small></div>' +
      '<div class="gd-tags"><span class="gd-tag ' + cls + '">' + cat + '</span><span class="gd-tag normal" style="background:#eef3fb;color:#123a7a">' + pr + ' percentile</span></div>' +
      '<p>BMI-for-age z-score: <strong>' + z.toFixed(2) + '</strong>. ' + tip + '</p>' +
      '<p>Healthy weight for this age and ' + Math.round(cm) + ' cm: about <strong>' + lo.toFixed(1) + '–' + hi.toFixed(1) + ' kg</strong>.</p>';
    $('kidResult').classList.add('show');
    if (typeof window.gtag === 'function') window.gtag('event', 'child_bmi_calculated', { page_path: location.pathname });
  });
})();
