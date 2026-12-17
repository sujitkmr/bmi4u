/* BMI4U - Contact Us form.
   v1.30: sends the message by email through FormSubmit (free, no account)
   to info@bmi4u.com with a copy (_cc) to the second inbox. The info@
   inbox owner must click FormSubmit's one-time activation email first.
   If sending fails, the visitor's email app opens with the message
   pre-filled, so nothing is lost. */
(function () {
  "use strict";
  var TO = "info@bmi4u.com";
  var CC = "thewinningmind025@gmail.com";
  var ENDPOINT = "https://formsubmit.co/ajax/" + TO;
  var form = document.getElementById("contactForm");
  if (!form) return;

  function $(id) { return document.getElementById(id); }
  function setErr(inputId, errId, msg) {
    var err = $(errId), box = $(inputId).closest(".ct-input");
    err.textContent = msg || "";
    if (box) box.classList.toggle("invalid", !!msg);
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("ctName").value.trim();
    var email = $("ctEmail").value.trim();
    var subject = $("ctSubject").value;
    var message = $("ctMessage").value.trim();
    var ok = true;

    setErr("ctName", "ctNameErr", name ? "" : "Please enter your name.");
    if (!name) ok = false;

    var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    setErr("ctEmail", "ctEmailErr", emailOk ? "" : "Please enter a valid email address.");
    if (!emailOk) ok = false;

    setErr("ctMessage", "ctMessageErr", message ? "" : "Please tell us how we can help.");
    if (!message) ok = false;

    $("ctAgreeErr").textContent = $("ctAgree").checked ? "" : "Please accept the Terms & Privacy Policy to continue.";
    if (!$("ctAgree").checked) ok = false;

    if (!ok) return;

    var subj = "BMI4U Contact: " + (subject || "General Question");
    var body = message + "\n\n— " + name + " (" + email + ")";
    var btn = form.querySelector(".ct-submit");

    function mailFallback() {
      window.location.href = "mailto:" + TO + "?cc=" + encodeURIComponent(CC) +
        "&subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(body);
      $("ctNote").textContent = "We couldn't send this automatically, so your email app is opening with your message filled in. Please press Send, or write to us at " + TO + ".";
    }

    if (btn) btn.disabled = true;
    $("ctNote").textContent = "Sending…";
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        name: name, email: email, subject: subject || "General Question", message: message,
        source: "bmi4u.com/contact", submittedAt: new Date().toISOString(),
        _subject: subj, _replyto: email, _cc: CC, _template: "table", _captcha: "false"
      })
    })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json().catch(function () { return {}; });
      })
      .then(function (data) {
        if (data && String(data.success) === "false") throw new Error(data.message || "Not delivered");
        $("ctNote").textContent = "Thank you, " + name + "! Your message has been sent. We'll reply to " + email + " soon.";
        form.reset();
      })
      .catch(function () { mailFallback(); })
      .then(function () { if (btn) btn.disabled = false; });
  });
})();
