/* BMI4U food calorie chart search (v1.27) */
(function () {
  var q = document.getElementById('foodQ'), t = document.getElementById('foodTable');
  if (!q || !t) return;
  q.addEventListener('input', function () {
    var v = q.value.trim().toLowerCase();
    t.querySelectorAll('tbody tr').forEach(function (r) { r.hidden = v && r.getAttribute('data-q').indexOf(v) < 0; });
  });
})();
