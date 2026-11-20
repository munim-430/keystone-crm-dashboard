// Keystone overlay for the Gentelella pages: branding, sidebar links, the
// placeholder-data badge and sign-out. Runs after the template's shell exists.
(function () {
  var ICONS = {
    dashboard: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="4" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="10" width="7" height="11" rx="1.5"/></svg>',
    centers: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M9 10v9M15 10v9"/></svg>',
    logout: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    crm: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-6h6v6"/></svg>',
    pages: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="4" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="10" width="7" height="11" rx="1.5"/></svg>',
  };

  function el(tag, className, html) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (html != null) node.innerHTML = html;
    return node;
  }

  function brand() {
    var icon = document.querySelector('.sidebar-brand .brand-icon');
    if (icon) icon.textContent = 'K';
    var name = document.querySelector('.sidebar-brand .brand-name');
    if (name) name.innerHTML = 'Keystone <small>CRM</small>';
  }

  function navGroup() {
    var nav = document.querySelector('.sidebar-nav');
    if (!nav || nav.querySelector('.ks-nav-group')) return;
    var group = el('div', 'nav-group ks-nav-group');
    group.appendChild(el('div', 'nav-label', 'Keystone CRM'));
    var links = [
      { href: '/', icon: ICONS.dashboard, text: 'Dashboard' },
      { href: '/centers', icon: ICONS.centers, text: 'Centers' },
      { href: '/pages/', icon: ICONS.pages, text: 'All admin pages' },
    ];
    links.forEach(function (link) {
      var a = el('a', 'nav-link', link.icon + '<span class="nav-text">' + link.text + '</span>');
      a.href = link.href;
      a.setAttribute('data-rail-label', link.text);
      group.appendChild(a);
    });
    var out = el('button', 'nav-link', ICONS.logout + '<span class="nav-text">Sign out</span>');
    out.type = 'button';
    out.style.cssText = 'width:100%;background:none;border:0;text-align:left;font:inherit;cursor:pointer';
    out.setAttribute('data-rail-label', 'Sign out');
    out.addEventListener('click', function () {
      fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
        .then(function (response) { return response.text(); })
        .then(function () { location.replace('/'); })
        .catch(function () { location.replace('/'); });
    });
    group.appendChild(out);
    nav.insertBefore(group, nav.firstChild);
  }

  function topbar() {
    var docs = document.querySelector('.tb-docs');
    if (docs) {
      docs.href = '/';
      docs.title = 'Keystone CRM dashboard';
      docs.innerHTML = ICONS.crm + '<span>CRM</span>';
    }
    var right = document.querySelector('.topbar-right');
    if (!right || right.querySelector('.ks-mark')) return;
    var placeholder = document.body.hasAttribute('data-keystone-placeholder');
    var live = document.body.hasAttribute('data-keystone-live');
    if (!placeholder && !live) return;
    var mark = el('span', placeholder ? 'ks-badge ks-mark' : 'ks-live-mark ks-mark', placeholder ? 'Placeholder data' : 'Live data');
    if (placeholder) {
      mark.title = 'Template content. Not Keystone records. Will be replaced by live data module by module.';
    } else {
      mark.title = 'Read from Supabase';
    }
    right.insertBefore(mark, right.firstChild);
  }

  function user() {
    var name = document.querySelector('.sidebar-user-info .name');
    var role = document.querySelector('.sidebar-user-info .role');
    var avatar = document.querySelector('.sidebar-user .avatar');
    if (name) name.textContent = 'Hasibul Munim';
    if (role) role.textContent = 'Owner';
    if (avatar) {
      avatar.childNodes[0].nodeValue = 'H';
    }
  }

  // Standalone screens (sign-in, 404, maintenance…) have no sidebar. Give them a
  // way back and a clear marker so they are never mistaken for connected pages.
  function standalone() {
    if (document.querySelector('.sidebar')) return;
    if (document.querySelector('.ks-home')) return;
    var home = el('a', 'ks-home', '← Keystone CRM');
    home.href = '/';
    home.style.cssText = 'position:fixed;top:14px;left:16px;z-index:2000;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;background:var(--bg-surface,#fff);border:1px solid var(--border-color,#e6e7eb);color:var(--text,#1e2633);font:600 12px/1 var(--font,sans-serif);text-decoration:none;box-shadow:0 2px 8px rgba(15,23,42,.08)';
    document.body.appendChild(home);
    if (document.body.hasAttribute('data-keystone-placeholder')) {
      var badge = el('span', 'ks-badge', 'Template screen');
      badge.style.cssText = 'position:fixed;top:14px;right:16px;z-index:2000;margin:0';
      document.body.appendChild(badge);
    }
  }

  // The template's own domains are renamed to what these pages now hold.
  var LABELS = {
    'e_commerce.html': 'Services',
    'product_detail.html': 'Service detail',
    'orders.html': 'Candidate files',
    'order_detail.html': 'File detail',
    'invoice.html': 'Fee invoice',
    'pricing_tables.html': 'Fee schedule',
    'chat.html': 'Conversations',
    'inbox.html': 'Message log',
    'kanban.html': 'Recruitment board',
    'file_manager.html': 'Documents',
    'projects.html': 'Employers',
    'project_detail.html': 'Employer detail',
    'notifications.html': 'Alerts',
    'contacts.html': 'Users',
    'index2.html': 'Coverage',
    'index3.html': 'Pipeline',
    'index4.html': 'Data feeds',
    'chartjs.html': 'Districts & carriers',
    'echarts.html': 'Status & notes',
    'other_charts.html': 'Priority & assignment',
  };
  var GROUPS = { 'E-commerce': 'Candidates & fees', 'Apps': 'Outreach', 'Projects': 'Recruitment' };
  var TABLES_SUB = { 'Static': 'All centers', 'Dynamic': 'Searchable' };

  function labels() {
    Object.keys(LABELS).forEach(function (href) {
      document.querySelectorAll('a[href="' + href + '"]').forEach(function (a) {
        var text = a.querySelector('.nav-text') || a;
        if (text) text.textContent = LABELS[href];
        a.setAttribute('data-rail-label', LABELS[href]);
      });
    });
    // Parent menus are buttons, not links; rename them by the page they open.
    var PARENTS = { 'orders.html': 'Candidate files', 'projects.html': 'Employers' };
    Object.keys(PARENTS).forEach(function (href) {
      document.querySelectorAll('.nav-tree').forEach(function (tree) {
        if (!tree.querySelector('a[href="' + href + '"]')) return;
        var text = tree.querySelector('.nav-toggle .nav-text');
        if (text) text.textContent = PARENTS[href];
      });
    });
    document.querySelectorAll('.nav-label').forEach(function (label) {
      var next = GROUPS[label.textContent.trim()];
      if (next) label.textContent = next;
    });
    document.querySelectorAll('.nav-sublink').forEach(function (link) {
      var next = TABLES_SUB[link.textContent.trim()];
      if (next) link.textContent = next;
    });
    var active = document.querySelector('.nav-sublink.active') || document.querySelector('.nav-link.active');
    var path = location.pathname.split('/').pop();
    var FALLBACK = { 'e_commerce.html': 'Services', 'product_detail.html': 'Service detail', 'order_detail.html': 'File detail', 'project_detail.html': 'Employer detail', 'index.html': 'Dashboard' };
    if (!active && FALLBACK[path]) {
      document.title = FALLBACK[path] + ' | Keystone CRM';
      var crumb = document.querySelector('.breadcrumb');
      if (crumb) crumb.innerHTML = '<a href="/">Home</a><span class="sep">›</span><span class="current">' + FALLBACK[path] + '</span>';
      return;
    }
    if (active) {
      var name = active.textContent.replace(/\s+/g, ' ').trim();
      var crumb = document.querySelector('.breadcrumb');
      if (crumb) crumb.innerHTML = '<a href="/">Home</a><span class="sep">›</span><span class="current">' + name + '</span>';
      document.title = name + ' | Keystone CRM';
    } else {
      document.title = document.title.replace('Gentelella 2026 — Free admin template', 'Keystone CRM').replace('Gentelella 2026 v4', 'Keystone CRM');
    }
  }

  function run() {
    brand();
    navGroup();
    topbar();
    user();
    labels();
    standalone();
    // Gentelella's own dashboard is replaced by the React dashboard.
    if (/\/pages\/production\/index\.html$/.test(location.pathname)) {
      location.replace('/');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
