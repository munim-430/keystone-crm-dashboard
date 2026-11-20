// Auth gate for the Gentelella pages. Cosmetic gate only: the underlying
// Supabase reads use the publishable key and are protected by row-level
// security, not by this script.
(function () {
  var settled = false;
  function deny() {
    if (settled) return;
    settled = true;
    var next = location.pathname + location.search;
    location.replace('/?next=' + encodeURIComponent(next));
  }
  function allow() {
    if (settled) return;
    settled = true;
    document.documentElement.classList.remove('ks-auth-pending');
  }
  fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (response) { return response.text().then(function () { return response.ok; }); })
    .then(function (ok) { if (ok) allow(); else deny(); })
    .catch(deny);
  setTimeout(deny, 6000);
})();
