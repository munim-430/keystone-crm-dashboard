// Auth gate for the Gentelella pages. Defence in depth: the Vercel middleware
// (middleware.js) already redirects a signed-out visitor before any page HTML
// is served, and the tenant-config call re-reads the membership. This client
// check remains for `vite dev`, where the middleware does not run.
// The underlying Supabase reads use the publishable key and are protected by
// row-level security, not by this script.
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
