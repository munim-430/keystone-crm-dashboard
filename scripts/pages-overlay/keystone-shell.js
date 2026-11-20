// Tenant overlay for the Gentelella pages: branding, sidebar links, the
// placeholder-data badge and sign-out. Runs after the template's shell exists.
// Branding comes from /api/tenant/config so a tenant's name and logo change
// without rebuilding these pages.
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

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function str(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function brandName() {
    return tenantConfig.branding.brandName || 'CRM';
  }

  // The neutral default. A tenant without settings gets "CRM" and no logo, so
  // no customer's brand leaks into another deployment.
  var DEFAULT_TENANT = {
    slug: '',
    name: '',
    branding: { brandName: 'CRM', legalName: '', logo: null, mark: null, favicon: null, primaryColor: null },
    title: 'CRM',
    fees: null,
    mode: 'public',
    role: null,
    hub: null,
  };
  var tenantConfig = DEFAULT_TENANT;

  var ROLES = ['owner', 'admin', 'caller', 'viewer'];
  var ROLE_LABELS = { owner: 'Owner', admin: 'Admin', caller: 'Caller', viewer: 'Viewer' };

  function roleOf(value) {
    var role = str(value);
    return ROLES.indexOf(role) === -1 ? null : role;
  }

  function normalizeTenant(body) {
    var tenant = body && body.tenant ? body.tenant : {};
    var branding = body && body.branding ? body.branding : {};
    var brandName = str(branding.brandName) || str(branding.legalName) || str(tenant.name) || 'CRM';
    return {
      slug: str(tenant.slug),
      name: str(tenant.name),
      branding: {
        brandName: brandName,
        legalName: str(branding.legalName) || str(tenant.name),
        logo: str(branding.logo) || null,
        mark: str(branding.mark) || null,
        favicon: str(branding.favicon) || null,
        primaryColor: str(branding.primaryColor) || null,
      },
      title: str(body && body.title) || (brandName === 'CRM' || /(^|\s)CRM$/i.test(brandName) ? brandName : brandName + ' CRM'),
      fees: body && body.fees ? body.fees : null,
      mode: body && (body.mode === 'member' || body.mode === 'legacy') ? body.mode : 'public',
      role: roleOf(body && body.role),
      hub: str(body && body.hub) || null,
    };
  }

  // One config request per page. keystone-data.js reads the same promise
  // instead of querying tenants again.
  var roleBlocked = false;
  // A page shell is only safe when the config call confirms who the caller is.
  // A rejected request or the signed-out public shape is a denial, not a
  // neutral page: the membership may have been disabled since the cookie was
  // minted. `ok` is set only after a parseable response.
  var configState = { ok: false };
  var tenantReady = fetch('/api/tenant/config', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (response) {
      if (!response.ok) throw new Error('Tenant config ' + response.status);
      return response.json();
    })
    .then(function (body) {
      tenantConfig = normalizeTenant(body);
      configState.ok = true;
      return tenantConfig;
    })
    .catch(function () {
      configState.ok = false;
      return tenantConfig;
    });

  window.KeystoneTenant = {
    ready: tenantReady,
    config: function () { return tenantConfig; },
    title: function () { return tenantConfig.title || 'CRM'; },
    brandName: function () { return tenantConfig.branding.brandName || 'CRM'; },
    // True when the fresh role lost the page the middleware let through. The
    // data module checks this before reading a single row.
    blocked: function () { return roleBlocked; },
  };

  function brand() {
    var branding = tenantConfig.branding;
    var label = tenantConfig.title || branding.brandName || 'CRM';

    var mark = document.querySelector('.sidebar-brand .ks-brand-mark');
    if (!mark) {
      var template = document.querySelector('.sidebar-brand .brand-icon');
      if (template) {
        mark = document.createElement('span');
        mark.className = 'ks-brand-mark';
        template.replaceWith(mark);
      }
    }
    if (mark) {
      if (branding.mark) {
        mark.className = 'ks-brand-mark';
        mark.innerHTML = '<img class="ks-brand-img" src="' + esc(branding.mark) + '" alt="">';
      } else {
        mark.className = 'ks-brand-mark ks-brand-letter';
        mark.textContent = (branding.brandName || 'C').charAt(0).toUpperCase();
      }
    }

    var name = document.querySelector('.sidebar-brand .brand-name');
    if (name) name.textContent = branding.brandName;

    var dirMark = document.querySelector('.dir-brand [data-tenant-mark]');
    if (dirMark) dirMark.innerHTML = branding.mark ? '<img src="' + esc(branding.mark) + '" alt="">' : '';
    var dirName = document.querySelector('.dir-brand [data-tenant-name]');
    if (dirName) dirName.textContent = branding.brandName;

    var navLabel = document.querySelector('.ks-nav-group .nav-label');
    if (navLabel) navLabel.textContent = label;

    var home = document.querySelector('.ks-home');
    if (home) home.textContent = '← ' + label;

    var docs = document.querySelector('.tb-docs');
    if (docs) docs.title = label + ' dashboard';

    var iconHref = branding.favicon || branding.logo || branding.mark;
    var favicon = document.querySelector('link[rel="icon"]');
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }
    favicon.href = iconHref || 'data:,';

    if (branding.primaryColor) {
      var root = document.documentElement;
      root.style.setProperty('--primary', branding.primaryColor);
      root.style.setProperty('--primary-lt', 'color-mix(in srgb, ' + branding.primaryColor + ' 8%, transparent)');
      root.style.setProperty('--primary-dk', 'color-mix(in srgb, ' + branding.primaryColor + ' 78%, #000)');
    }
  }

  function navGroup() {
    var nav = document.querySelector('.sidebar-nav');
    if (!nav || nav.querySelector('.ks-nav-group')) return;
    var group = el('div', 'nav-group ks-nav-group');
    group.appendChild(el('div', 'nav-label', esc(tenantConfig.title || 'CRM')));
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
      docs.title = (tenantConfig.title || 'CRM') + ' dashboard';
      docs.innerHTML = ICONS.crm + '<span>CRM</span>';
    }
    var right = document.querySelector('.topbar-right');
    if (!right || right.querySelector('.ks-mark')) return;
    var placeholder = document.body.hasAttribute('data-keystone-placeholder');
    var live = document.body.hasAttribute('data-keystone-live');
    if (!placeholder && !live) return;
    var mark = el('span', placeholder ? 'ks-badge ks-mark' : 'ks-live-mark ks-mark', placeholder ? 'Placeholder data' : 'Live data');
    if (placeholder) {
      mark.title = 'Template content. Not tenant records. Will be replaced by live data module by module.';
    } else {
      mark.title = 'Read from Supabase';
    }
    right.insertBefore(mark, right.firstChild);
  }

  // The signed-in role comes from the fresh config response, so a role change
  // shows on the next page load without a new token.
  function user() {
    var name = document.querySelector('.sidebar-user-info .name');
    var role = document.querySelector('.sidebar-user-info .role');
    var avatar = document.querySelector('.sidebar-user .avatar');
    var current = tenantConfig.role;
    var label = current ? ROLE_LABELS[current] : tenantConfig.mode === 'legacy' ? 'Owner' : 'Member';
    if (name) name.textContent = label;
    if (role) {
      role.textContent = current === 'caller' && tenantConfig.hub
        ? tenantConfig.hub
        : tenantConfig.mode === 'legacy'
          ? 'Deployment owner'
          : current
            ? ROLE_LABELS[current] + ' access'
            : 'Tenant member';
    }
    if (avatar) {
      avatar.childNodes[0].nodeValue = label.charAt(0).toUpperCase();
    }
    var tbAvatar = document.querySelector('.tb-avatar');
    if (tbAvatar) tbAvatar.textContent = label.charAt(0).toUpperCase();
  }

  // The build annotates every restricted link with the roles that may open it
  // (from shared/roles.js). Hide the links this role cannot use and, if the
  // cookie outlived a role change, leave the page before it can read anything.
  function hideLinks(role) {
    document.querySelectorAll('[data-roles]').forEach(function (node) {
      var allowed = (node.getAttribute('data-roles') || '').split(/\s+/).filter(Boolean);
      if (role && allowed.length && allowed.indexOf(role) === -1) node.style.display = 'none';
    });
  }

  function block() {
    roleBlocked = true;
    location.replace('/');
    return false;
  }

  function applyRole() {
    // No config, a rejected config, or the signed-out public shape: a page
    // shell must not proceed. The config call is the fresh authority (ticket
    // 07/08); failing open would paint data for a revoked membership.
    if (!configState.ok || tenantConfig.mode === 'public') return block();

    // The shared-password session is the deployment owner during the
    // transition; it has no account role to check.
    if (tenantConfig.mode === 'legacy') {
      hideLinks(null);
      return true;
    }

    var role = tenantConfig.role;
    if (!role) return block();

    var required = (document.body.getAttribute('data-keystone-roles') || '').split(/\s+/).filter(Boolean);
    if (required.length && required.indexOf(role) === -1) return block();

    hideLinks(role);
    return true;
  }

  // Standalone screens (sign-in, 404, maintenance…) have no sidebar. Give them a
  // way back and a clear marker so they are never mistaken for connected pages.
  function standalone() {
    if (document.querySelector('.sidebar')) return;
    if (document.querySelector('.ks-home')) return;
    var home = el('a', 'ks-home', '← ' + esc(tenantConfig.title || 'CRM'));
    home.href = '/';
    home.style.cssText = 'position:fixed;top:14px;left:16px;z-index:2000;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;background:var(--bg-surface,#fff);border:1px solid var(--border-color,#e6e7eb);color:var(--text,#1e2633);font:600 12px/1 var(--font,sans-serif);text-decoration:none;box-shadow:0 2px 8px rgba(15,23,42,.08)';
    document.body.appendChild(home);
    if (document.body.hasAttribute('data-keystone-placeholder')) {
      var badge = el('span', 'ks-badge', 'Template screen');
      badge.style.cssText = 'position:fixed;top:14px;right:16px;z-index:2000;margin:0';
      document.body.appendChild(badge);
    }
  }

  var SUPABASE_URL = '__SUPABASE_URL__';
  var SUPABASE_KEY = '__SUPABASE_KEY__';
  var alertsPromise = null;
  var threadsPromise = null;

  function rest(path) {
    return fetch(SUPABASE_URL + '/rest/v1/' + path, {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    }).then(function (r) { if (!r.ok) throw new Error('Supabase ' + r.status); return r.json(); });
  }

  function loadAlerts() {
    if (!alertsPromise) {
      alertsPromise = rest('b2b_partners?select=status&limit=1000').then(function (rows) {
        var c = { eager: 0, follow_up: 0, cold: 0, rejected: 0, new: 0, total: rows.length };
        rows.forEach(function (r) { var s = String(r.status || 'new').toLowerCase(); if (s === 'followup') s = 'follow_up'; if (s === 'hot') s = 'eager'; if (c[s] == null) s = 'new'; c[s]++; });
        return c;
      }).catch(function () { return null; });
    }
    return alertsPromise;
  }

  function loadThreads() {
    if (!threadsPromise) {
      threadsPromise = rest('ks_outreach_messages?select=thread_key,center_name,body,channel,sent_at&order=sent_at.desc&limit=40').then(function (rows) {
        var seen = {}, out = [];
        rows.forEach(function (m) { if (seen[m.thread_key]) return; seen[m.thread_key] = 1; out.push(m); });
        return out.slice(0, 5);
      }).catch(function () { return []; });
    }
    return threadsPromise;
  }

  function closePanel() {
    var panel = document.querySelector('.ks-panel');
    if (panel) panel.remove();
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onPanelKey, true);
  }
  function onOutside(e) { var p = document.querySelector('.ks-panel'); if (p && !p.contains(e.target)) closePanel(); }
  function onPanelKey(e) { if (e.key === 'Escape') closePanel(); }

  function openPanel(trigger, html, width) {
    closePanel();
    var panel = el('div', 'menu-popover menu-panel ks-panel');
    panel.style.width = (width || 340) + 'px';
    panel.innerHTML = html;
    document.body.appendChild(panel);
    var r = trigger.getBoundingClientRect();
    var top = r.bottom + 6;
    if (top + panel.offsetHeight > window.innerHeight - 8) top = r.top - panel.offsetHeight - 6;
    panel.style.top = Math.max(8, Math.round(top)) + 'px';
    panel.style.left = Math.max(8, Math.round(r.right - panel.offsetWidth)) + 'px';
    setTimeout(function () { document.addEventListener('mousedown', onOutside, true); }, 0);
    document.addEventListener('keydown', onPanelKey, true);
    return panel;
  }

  function rowsHtml(items) {
    return items.map(function (i) {
      return '<a class="panel-row" href="' + i.href + '"><span class="panel-icon panel-icon-' + (i.tone || 'info') + '">' + (i.icon || '') +
        '</span><span class="panel-body"><span class="panel-from">' + i.from + '</span><span class="panel-text">' + i.text +
        '</span></span><span class="panel-time">' + (i.time || '') + '</span></a>';
    }).join('');
  }

  function bellPanel(trigger) {
    openPanel(trigger, '<div class="panel-content"><div class="panel-header"><span class="panel-title">' + esc(brandName()) + ' alerts</span><span class="panel-badge">Loading</span></div><div class="panel-list"><div class="panel-row"><span class="panel-body"><span class="panel-text">Reading centers…</span></span></div></div></div>');
    loadAlerts().then(function (c) {
      var panel = document.querySelector('.ks-panel');
      if (!panel) return;
      if (!c) { panel.querySelector('.panel-list').innerHTML = '<div class="panel-row"><span class="panel-body"><span class="panel-text">Could not load alerts.</span></span></div>'; return; }
      var items = [
        c.eager ? { href: '/centers?status=eager', tone: 'task', icon: '✓', from: c.eager + ' eager centers', text: 'Ready for a partnership proposal', time: 'Eager' } : null,
        c.follow_up ? { href: '/centers?status=follow_up', tone: 'info', icon: '↻', from: c.follow_up + ' follow-ups waiting', text: 'Asked to be called back', time: 'Follow-up' } : null,
        c.new ? { href: '/centers?status=new', tone: 'alert', icon: '!', from: c.new + ' centers not called', text: 'No call outcome recorded yet', time: 'Not called' } : null,
        c.rejected ? { href: '/centers?status=rejected', tone: 'alert', icon: '×', from: c.rejected + ' rejected', text: 'Closed after a call', time: 'Rejected' } : null,
      ].filter(Boolean);
      panel.innerHTML = '<div class="panel-content"><div class="panel-header"><span class="panel-title">' + esc(brandName()) + ' alerts</span><span class="panel-badge">' + items.length + ' live</span></div>' +
        '<div class="panel-list">' + (items.length ? rowsHtml(items) : '<div class="panel-row"><span class="panel-body"><span class="panel-text">Nothing needs attention.</span></span></div>') +
        '</div><div class="panel-footer"><a class="panel-link" href="/pages/production/notifications.html">Open the alerts page</a></div></div>';
    });
    return true;
  }

  function mailPanel(trigger) {
    openPanel(trigger, '<div class="panel-content"><div class="panel-header"><span class="panel-title">Message log</span><span class="panel-badge">Loading</span></div><div class="panel-list"><div class="panel-row"><span class="panel-body"><span class="panel-text">Reading messages…</span></span></div></div></div>');
    loadThreads().then(function (threads) {
      var panel = document.querySelector('.ks-panel');
      if (!panel) return;
      var items = threads.map(function (m) {
        return { href: '/pages/production/chat.html', tone: 'info', icon: m.channel === 'call' ? '☎' : m.channel === 'email' ? '✉' : '💬', from: m.center_name, text: m.body, time: new Date(m.sent_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) };
      });
      panel.innerHTML = '<div class="panel-content"><div class="panel-header"><span class="panel-title">Message log</span><span class="panel-badge">Placeholder data</span></div>' +
        '<div class="panel-list">' + (items.length ? rowsHtml(items) : '<div class="panel-row"><span class="panel-body"><span class="panel-text">No messages yet.</span></span></div>') +
        '</div><div class="panel-footer"><a class="panel-link" href="/pages/production/inbox.html">Open the message log</a></div></div>';
    });
    return true;
  }

  function accountMenu(trigger) {
    var role = tenantConfig.role;
    var settings = !role || role === 'owner'
      ? '<button class="menu-item" type="button" data-go="/pages/production/settings.html">Settings</button>'
      : '';
    openPanel(trigger, '<button class="menu-item" type="button" data-go="/">Dashboard</button>' +
      '<button class="menu-item" type="button" data-go="/centers">Centers</button>' +
      '<button class="menu-item" type="button" data-go="/pages/">All admin pages</button>' +
      '<div class="menu-separator"></div>' +
      '<button class="menu-item" type="button" data-go="/pages/production/profile.html">Profile</button>' +
      settings +
      '<div class="menu-separator"></div>' +
      '<button class="menu-item" type="button" data-signout>Sign out</button>', 200);
    var panel = document.querySelector('.ks-panel');
    panel.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { location.href = b.getAttribute('data-go'); }); });
    panel.querySelector('[data-signout]').addEventListener('click', function () {
      // /api/logout clears the page cookie and the legacy cookie server-side.
      fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }).then(function () { location.replace('/'); }).catch(function () { location.replace('/'); });
    });
    return true;
  }

  // Take over the template's fabricated topbar panels and menus.
  function takeoverPanels() {
    function bind(selector, handler) {
      document.querySelectorAll(selector).forEach(function (node) {
        node.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopImmediatePropagation();
          handler(node);
        }, true);
      });
    }
    bind('.tb-notifications', bellPanel);
    bind('.tb-messages', mailPanel);
    bind('.tb-avatar', accountMenu);
    bind('.sidebar-user .more-btn', accountMenu);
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
    // Template marketing badges ("Hot", "New", "3") are not tenant counts.
    document.querySelectorAll('.sidebar-nav .badge').forEach(function (b) { b.remove(); });
    var active = document.querySelector('.nav-sublink.active') || document.querySelector('.nav-link.active');
    var path = location.pathname.split('/').pop();
    var brandTitle = tenantConfig.title || 'CRM';
    var FALLBACK = { 'e_commerce.html': 'Services', 'product_detail.html': 'Service detail', 'order_detail.html': 'File detail', 'project_detail.html': 'Employer detail', 'index.html': 'Dashboard' };
    if (!active && FALLBACK[path]) {
      document.title = FALLBACK[path] + ' | ' + brandTitle;
      var crumb = document.querySelector('.breadcrumb');
      if (crumb) crumb.innerHTML = '<a href="/">Home</a><span class="sep">›</span><span class="current">' + FALLBACK[path] + '</span>';
      return;
    }
    if (active) {
      var name = active.textContent.replace(/\s+/g, ' ').trim();
      var crumb = document.querySelector('.breadcrumb');
      if (crumb) crumb.innerHTML = '<a href="/">Home</a><span class="sep">›</span><span class="current">' + name + '</span>';
      document.title = name + ' | ' + brandTitle;
    } else {
      document.title = document.title
        .replace('Gentelella 2026 — Free admin template', brandTitle)
        .replace('Gentelella 2026 v4', brandTitle)
        .replace(/\|\s*CRM\s*$/, '| ' + brandTitle);
    }
  }

  function run() {
    brand();
    navGroup();
    topbar();
    user();
    labels();
    standalone();
    takeoverPanels();
    // The tenant's own name, logo and the caller's role arrive together. If the
    // configuration does not answer, the neutral lockup above stays and the
    // middleware remains the check.
    tenantReady.then(function () {
      if (!applyRole()) return;
      brand();
      labels();
      user();
    });
    // Gentelella's own dashboard is replaced by the React dashboard.
    if (/\/pages\/production\/index\.html$/.test(location.pathname)) {
      location.replace('/');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
