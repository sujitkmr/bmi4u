/* BMI4U - quick BMI calculator on the guide pages (v1.17; v1.25 starts in the unit marked .on; v1.28 Hindi text when data-lang="hi").
   Shows the BMI, the WHO category and the Asian category (v1.29: WHO range first),
   plus the healthy weight range for the entered height. */
(function () {
  var form = document.getElementById('gdCalc');
  if (!form) return;
  var onBtn = form.querySelector('.gd-units button.on');
  var unit = onBtn ? onBtn.getAttribute('data-unit') : 'cm';
  var $ = function (id) { return document.getElementById(id); };
  var HI = (form.getAttribute('data-lang') === 'hi');
  var TXT = HI ? {
    errH: 'कृपया 100 से 250 सेमी के बीच लंबाई डालें।', errW: 'कृपया 20 से 300 किलो के बीच वज़न डालें।',
    cat: { 'Underweight': 'कम वज़न', 'Normal weight': 'सामान्य वज़न', 'Overweight': 'अधिक वज़न', 'Obese': 'मोटापा' },
    asian: 'एशियाई', healthy: function (cm, lo, ha, hw) { return Math.round(cm) + ' सेमी के लिए स्वस्थ वज़न: <strong>' + lo + '–' + hw + ' किलो</strong> (WHO) या ' + lo + '–' + ha + ' किलो (एशियाई सीमा)।'; },
    cta: 'अपनी मुफ़्त BMI रिपोर्ट, डाइट रिपोर्ट और डाइट चार्ट पाएं →'
  } : null;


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
    if (!(cm >= 100 && cm <= 250)) { err.textContent = TXT ? TXT.errH : 'Please enter a height between 100 and 250 cm (3\'4" to 8\'2").'; return; }
    if (!(kg >= 20 && kg <= 300)) { err.textContent = TXT ? TXT.errW : 'Please enter a weight between 20 and 300 kg.'; return; }
    var m = cm / 100;
    var bmi = kg / (m * m);
    var w = who(bmi), a = asian(bmi);
    var lo = 18.5 * m * m, hiAsian = 22.9 * m * m, hiWho = 24.9 * m * m;
    var r = $('gdResult');
    if (TXT) {
      r.innerHTML = '<div class="gd-result-bmi">' + bmi.toFixed(1) + '<small>kg/m²</small></div>' +
        '<div class="gd-tags"><span class="gd-tag ' + w[1] + '">WHO: ' + TXT.cat[w[0]] + '</span><span class="gd-tag ' + a[1] + '">' + TXT.asian + ': ' + TXT.cat[a[0]] + '</span></div>' +
        '<p>' + TXT.healthy(cm, lo.toFixed(1), hiAsian.toFixed(1), hiWho.toFixed(1)) + '</p><p><a href="index.html">' + TXT.cta + '</a></p>';
      r.classList.add('show');
      if (typeof window.gtag === 'function') window.gtag('event', 'guide_bmi_calculated', { page_path: location.pathname });
      return;
    }
    r.innerHTML =
      '<div class="gd-result-bmi">' + bmi.toFixed(1) + '<small>kg/m²</small></div>' +
      '<div class="gd-tags">' +
        '<span class="gd-tag ' + w[1] + '">WHO: ' + w[0] + '</span>' +
        '<span class="gd-tag ' + a[1] + '">Asian cut-offs: ' + a[0] + '</span>' +
      '</div>' +
      '<p>Healthy weight for ' + Math.round(cm) + ' cm: <strong>' + lo.toFixed(1) + '–' + hiWho.toFixed(1) +
      ' kg</strong> (WHO) or ' + lo.toFixed(1) + '–' + hiAsian.toFixed(1) + ' kg (Asian cut-offs).</p>' +
      '<p><a href="index.html">Get your free BMI report, diet report and diet chart →</a></p>';
    r.classList.add('show');
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'guide_bmi_calculated', { page_path: location.pathname });
    }
  });
})();
