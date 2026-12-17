/* BMI4U - quick BMI calculator on the guide pages (v1.17; v1.25 starts in the unit marked .on).
   Shows the BMI, the WHO category and the Asian-Indian category,
   plus the healthy weight range for the entered height. */
(function () {
  var form = document.getElementById('gdCalc');
  if (!form) return;
  var onBtn = form.querySelector('.gd-units button.on');
  var unit = onBtn ? onBtn.getAttribute('data-unit') : 'cm';
  var $ = function (id) { return document.getElementById(id); };

  form.querySelectorAll('.gd-units button').forEach(function (b) {
    b.addEventListener('click', function () {
      unit = b.getAttribute('data-unit');
      form.querySelectorAll('.gd-units button').forEach(function (x) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
      });
      $('gdCm').hidden = unit !== 'cm';
      $('gdFtIn').hidden = unit !== 'ft';
    });
  });

  function who(b) {
    if (b < 18.5) return ['Underweight', 'under'];
    if (b < 25) return ['Normal weight', 'normal'];
    if (b < 30) return ['Overweight', 'over'];
    return ['Obese', 'obese'];
  }
  function asian(b) {
    if (b < 18.5) return ['Underweight', 'under'];
    if (b < 23) return ['Normal weight', 'normal'];
    if (b < 25) return ['Overweight', 'over'];
    return ['Obese', 'obese'];
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('gdErr');
    err.textContent = '';
    var cm = unit === 'cm'
      ? parseFloat($('gdHeightCm').value)
      : ((parseFloat($('gdFt').value) || 0) * 12 + (parseFloat($('gdIn').value) || 0)) * 2.54;
    var kg = parseFloat($('gdWeight').value);
    if (!(cm >= 100 && cm <= 250)) { err.textContent = 'Please enter a height between 100 and 250 cm (3\'4" to 8\'2").'; return; }
    if (!(kg >= 20 && kg <= 300)) { err.textContent = 'Please enter a weight between 20 and 300 kg.'; return; }
    var m = cm / 100;
    var bmi = kg / (m * m);
    var w = who(bmi), a = asian(bmi);
    var lo = 18.5 * m * m, hiAsian = 22.9 * m * m, hiWho = 24.9 * m * m;
    var r = $('gdResult');
    r.innerHTML =
      '<div class="gd-result-bmi">' + bmi.toFixed(1) + '<small>kg/m²</small></div>' +
      '<div class="gd-tags">' +
        '<span class="gd-tag ' + w[1] + '">WHO: ' + w[0] + '</span>' +
        '<span class="gd-tag ' + a[1] + '">Asian-Indian: ' + a[0] + '</span>' +
      '</div>' +
      '<p>Healthy weight for ' + Math.round(cm) + ' cm: <strong>' + lo.toFixed(1) + '–' + hiAsian.toFixed(1) +
      ' kg</strong> (Asian-Indian cut-off) or ' + lo.toFixed(1) + '–' + hiWho.toFixed(1) + ' kg (WHO).</p>' +
      '<p><a href="index.html">Get your free BMI report, diet report and diet chart →</a></p>';
    r.classList.add('show');
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'guide_bmi_calculated', { page_path: location.pathname });
    }
  });
})();
