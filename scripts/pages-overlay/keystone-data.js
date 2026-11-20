// Live data for the Gentelella pages. Reads the same Supabase tables as the
// React app (read-only) and renders Gentelella-markup into .page-wrapper.
(function () {
  var SUPABASE_URL = '__SUPABASE_URL__';
  var SUPABASE_KEY = '__SUPABASE_KEY__';

  var STATUS = {
    new: { label: 'Not called', tone: 'blue' },
    eager: { label: 'Eager', tone: 'green' },
    follow_up: { label: 'Follow-up', tone: 'yellow' },
    cold: { label: 'Cold', tone: 'blue' },
    rejected: { label: 'Rejected', tone: 'red' },
    partnered: { label: 'Partnered', tone: 'green' },
  };
  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var BN = '০১২৩৪৫৬৭৮৯';

  function ascii(value) {
    return String(value == null ? '' : value).replace(/[০-৯]/g, function (d) { return String(BN.indexOf(d)); });
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dayKey(date) { return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }
  function parseNoteDate(raw) {
    if (!raw) return null;
    var m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?)?/i.exec(ascii(raw));
    if (!m) return null;
    var day = +m[1], month = +m[2], year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    var hour = m[4] ? +m[4] : 0, minute = m[5] ? +m[5] : 0, ap = (m[6] || '').toUpperCase();
    if (ap === 'PM' && hour < 12) hour += 12;
    if (ap === 'AM' && hour === 12) hour = 0;
    var d = new Date(year, month - 1, day, hour, minute);
    return d.getMonth() === month - 1 ? d : null;
  }
  function statusOf(raw) {
    var s = String(raw || '').toLowerCase().replace(/[\s-]+/g, '_');
    if (s === 'followup' || s === 'follow_up') return 'follow_up';
    if (s === 'hot') return 'eager';
    return STATUS[s] ? s : 'new';
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function pct(a, b) { return b ? Math.round((a / b) * 1000) / 10 : 0; }
  function initials(name) {
    var w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w[1] || '')[0]).toUpperCase();
  }

  async function rest(path) {
    var res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    });
    if (!res.ok) throw new Error('Supabase ' + res.status);
    return res.json();
  }

  async function load() {
    var results = await Promise.all([
      rest('b2b_partners?select=id,name,district,phone,carrier,whatsapp_type,whatsapp_business_name,status,priority,assigned_caller_pin,notes,updated_at&order=id.asc&limit=1000'),
      rest('users?select=id,name,pin,role,hub,phone,is_active&order=name.asc&limit=50'),
      rest('b2b_call_logs?select=id&limit=1'),
      rest('proposal_review_queue?select=id&limit=1'),
      rest('students?select=id&limit=1'),
      rest('ks_candidate_files?select=*&order=file_no.asc&limit=500'),
      rest('ks_services?select=*&order=stage1_fee.desc&limit=100'),
      rest('ks_outreach_messages?select=*&order=sent_at.desc&limit=500'),
      rest('ks_pipelines?select=*&order=created_at.asc&limit=100'),
      rest('ks_pipeline_cards?select=*&order=position.asc&limit=500'),
      rest('ks_documents?select=*&order=created_at.desc&limit=500'),
    ]);
    var centers = results[0].map(function (r) {
      var notes = Array.isArray(r.notes) ? r.notes.map(function (n) {
        var at = parseNoteDate(n.date);
        var change = n.text && n.text.indexOf('স্ট্যাটাস') !== -1 ? /\(([A-Za-z][A-Za-z -]*)\)/.exec(n.text) : null;
        return { at: at, key: at ? dayKey(at) : '', text: n.text || '', change: change ? change[1].trim() : '' };
      }) : [];
      var stamps = notes.map(function (n) { return n.at ? n.at.getTime() : 0; }).filter(Boolean);
      return {
        id: r.id, name: r.name || 'Unnamed center', district: r.district || 'Unknown', phone: r.phone || '',
        carrier: r.carrier || 'Unknown', whatsappType: r.whatsapp_type || '', whatsappName: r.whatsapp_business_name || '',
        status: statusOf(r.status), priority: r.priority || 'Medium', caller: r.assigned_caller_pin || '',
        notes: notes, lastNote: stamps.length ? new Date(Math.max.apply(null, stamps)) : null,
      };
    });
    var users = results[1];
    var counts = { total: centers.length, notes: 0, called: 0, byStatus: { new: 0, eager: 0, follow_up: 0, cold: 0, rejected: 0, partnered: 0 }, districts: {}, carriers: {}, priorities: {}, perDay: {} };
    centers.forEach(function (c) {
      counts.byStatus[c.status]++;
      if (c.status !== 'new') counts.called++;
      counts.districts[c.district] = (counts.districts[c.district] || 0) + 1;
      counts.carriers[c.carrier] = (counts.carriers[c.carrier] || 0) + 1;
      counts.priorities[c.priority] = (counts.priorities[c.priority] || 0) + 1;
      c.notes.forEach(function (n) {
        counts.notes++;
        if (n.key) counts.perDay[n.key] = (counts.perDay[n.key] || 0) + 1;
      });
    });
    return {
      centers: centers, users: users, counts: counts,
      feeds: { callLogs: results[2].length, reviewQueue: results[3].length, students: results[4].length },
      candidates: results[5], services: results[6], messages: results[7],
      pipelines: results[8], cards: results[9], documents: results[10],
    };
  }

  function sortedEntries(obj) {
    return Object.keys(obj).map(function (k) { return [k, obj[k]]; }).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); });
  }

  // ── markup helpers ───────────────────────────────────────────────
  function pageHeader(pretitle, title, actions) {
    return '<div class="page-header"><div class="page-header-row"><div><div class="page-pretitle">' + esc(pretitle) +
      '</div><h1 class="page-title">' + esc(title) + '</h1></div>' + (actions ? '<div class="page-actions">' + actions + '</div>' : '') + '</div></div>';
  }
  function statusChip(status) {
    var s = STATUS[status];
    return '<span class="status status-' + s.tone + '">' + s.label + '</span>';
  }
  function statCard(tone, label, value, sub, icon) {
    return '<div class="card"><div class="stat"><div class="stat-icon ' + tone + '">' + icon + '</div><div class="stat-content">' +
      '<div class="stat-label">' + esc(label) + '</div><div class="stat-row"><span class="stat-value">' + esc(value) +
      '</span></div><div class="stat-subtext">' + esc(sub) + '</div></div></div></div>';
  }
  function icon(path, extra) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' + path + '</svg>';
  }
  var ICONS = {
    users: icon('<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/>'),
    phone: icon('<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7"/>'),
    flame: icon('<path d="M12 2c1 3.5 4.5 5.5 4.5 9.5a4.5 4.5 0 01-9 0C7.5 9 8 8 9 7c0 1.5 1 2.5 3 3"/>'),
    clock: icon('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
    snow: icon('<path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5l-15.6 11"/>'),
    note: icon('<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
    pin: icon('<path d="M21 10c0 7-9 12-9 12S3 17 3 10a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/>'),
  };
  function bar(label, value, max, suffix) {
    return '<div class="visitor-row"><span class="visitor-name">' + esc(label) + '</span><span class="visitor-pct">' +
      esc(suffix || fmt(value)) + '</span><div class="visitor-bar"><div class="fill" style="width:' +
      (max ? Math.round((value / max) * 100) : 0) + '%"></div></div></div>';
  }
  function activityList(centers, limit) {
    var items = [];
    centers.forEach(function (c) { c.notes.forEach(function (n) { if (n.at) items.push({ c: c, n: n }); }); });
    items.sort(function (a, b) { return b.n.at - a.n.at; });
    var seen = {};
    items = items.filter(function (i) {
      var k = i.c.id + '|' + i.n.at.getTime() + '|' + i.n.text;
      if (seen[k]) return false;
      seen[k] = 1;
      return true;
    }).slice(0, limit || 6);
    return '<ul class="activity-list">' + items.map(function (i) {
      return '<li class="activity-item"><div class="activity-avatar" style="background:linear-gradient(135deg,var(--primary),var(--primary-dk))">' +
        esc(initials(i.c.name)) + '</div><div><div class="activity-body"><strong>' + esc(i.c.name) + '</strong> ' +
        (i.n.change ? 'marked <strong>' + esc(i.n.change) + '</strong>' : '<span lang="bn">— ' + esc(i.n.text) + '</span>') +
        '</div><div class="activity-time">' + i.n.at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · ' + esc(i.c.district) + '</div></div></li>';
    }).join('') + '</ul>';
  }
  function centersTable(centers, opts) {
    opts = opts || {};
    var rows = centers.slice(0, opts.limit || 25);
    return '<div class="card"><div class="card-header"><div><div class="card-title">' + esc(opts.title || 'Centers') +
      '</div><div class="card-subtitle">' + esc(opts.subtitle || 'Live from Supabase') + '</div></div></div><div class="table-responsive">' +
      '<table class="table"><thead><tr><th>ID</th><th>Center</th><th>District</th><th>Phone</th><th>Carrier</th><th>Priority</th><th>Status</th><th>Notes</th><th>Last note</th></tr></thead><tbody>' +
      rows.map(function (c) {
        return '<tr><td class="cell-mono">#' + esc(c.id.replace(/^center-/, '')) + '</td><td class="cell-strong">' + esc(c.name) +
          '</td><td>' + esc(c.district) + '</td><td class="cell-mono">' + esc(c.phone) + '</td><td>' + esc(c.carrier) +
          '</td><td>' + esc(c.priority) + '</td><td>' + statusChip(c.status) + '</td><td>' + c.notes.length + '</td><td>' +
          (c.lastNote ? c.lastNote.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function money(value, currency) {
    var n = Number(value || 0);
    if (currency === 'BDT') return '৳' + n.toLocaleString('en-US');
    return (currency ? currency + ' ' : '') + n.toLocaleString('en-US');
  }
  function stageChip(stage) {
    var map = { lead: 'blue', application: 'yellow', offer: 'green', visa: 'green', enrolled: 'green', cancelled: 'red' };
    return '<span class="status status-' + (map[stage] || 'blue') + '">' + esc(stage.charAt(0).toUpperCase() + stage.slice(1)) + '</span>';
  }
  function payChip(status) {
    var map = { unpaid: 'red', partial: 'yellow', paid: 'green' };
    return '<span class="status status-' + (map[status] || 'blue') + '">' + esc(status.charAt(0).toUpperCase() + status.slice(1)) + '</span>';
  }
  function docIcon(kind) {
    return kind === 'image'
      ? icon('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>')
      : icon('<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/>');
  }
  function kb(n) {
    if (!n) return '0 KB';
    if (n > 1048576) return (n / 1048576).toFixed(1) + ' MB';
    return Math.round(n / 1024) + ' KB';
  }

  // ── page renderers ───────────────────────────────────────────────
  var RENDER = {
    users: function (d) {
      var assigned = {};
      d.centers.forEach(function (c) { if (c.caller) assigned[c.caller] = (assigned[c.caller] || 0) + 1; });
      return pageHeader('Admin', 'Users', '<button class="btn btn-outline" type="button" data-ks-refresh>Refresh</button>') +
        '<div class="card"><div class="card-header"><div><div class="card-title">' + d.users.length + ' system users</div><div class="card-subtitle">Owner and caller accounts from the caller app. PINs are not shown.</div></div></div>' +
        '<div class="table-responsive"><table class="table"><thead><tr><th>User</th><th>Role</th><th>Hub</th><th>Phone</th><th>Centers assigned</th><th>Status</th></tr></thead><tbody>' +
        d.users.map(function (u) {
          return '<tr><td><div class="cell-customer"><div class="cell-avatar" style="background:var(--primary)">' + esc(initials(u.name)) +
            '</div><span class="cell-strong">' + esc(u.name) + '</span></div></td><td>' + esc(u.role) + '</td><td>' + esc(u.hub) +
            '</td><td class="cell-mono">' + esc(u.phone || '—') + '</td><td>' + fmt(assigned[u.pin] || 0) + '</td><td><span class="status status-' +
            (u.is_active === false ? 'red' : 'green') + '">' + (u.is_active === false ? 'Inactive' : 'Active') + '</span></td></tr>';
        }).join('') + '</tbody></table></div></div>';
    },
    user_management: function (d) {
      return RENDER.users(d);
    },
    profile: function (d) {
      var owner = d.users.filter(function (u) { return u.pin === '1001'; })[0] || d.users[0] || {};
      return pageHeader('Account', owner.name || 'Owner') +
        '<div class="row col-4">' +
        statCard('teal', 'Centers', fmt(d.counts.total), 'Nationwide', ICONS.users) +
        statCard('blue', 'Called', fmt(d.counts.called), pct(d.counts.called, d.counts.total) + '% of centers', ICONS.phone) +
        statCard('green', 'Eager', fmt(d.counts.byStatus.eager), 'Ready for a proposal', ICONS.flame) +
        statCard('purple', 'Call notes', fmt(d.counts.notes), 'Across all centers', ICONS.note) + '</div>' +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">Account</div></div><div class="card-body">' +
        '<table class="table"><tbody><tr><th>Name</th><td>' + esc(owner.name || '—') + '</td></tr><tr><th>Role</th><td>' + esc(owner.role || '—') +
        '</td></tr><tr><th>Hub</th><td>' + esc(owner.hub || '—') + '</td></tr><tr><th>Phone</th><td>' + esc(owner.phone || '—') +
        '</td></tr><tr><th>User id</th><td class="cell-mono">' + esc(owner.id || '—') + '</td></tr></tbody></table></div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Recent activity</div></div><div class="card-body">' + activityList(d.centers, 5) + '</div></div></div>';
    },
    tables: function (d) {
      return pageHeader('Tables', 'Centers', '<button class="btn btn-outline" type="button" data-ks-refresh>Refresh</button>') + centersTable(d.centers, { title: 'All centers', subtitle: fmt(d.counts.total) + ' centers, live from Supabase' });
    },
    'tables-dynamic': function (d) {
      return pageHeader('Tables', 'Centers — searchable', '<button class="btn btn-outline" type="button" data-ks-refresh>Refresh</button>') +
        '<div class="card"><div class="card-header"><div><div class="card-title">Centers</div><div class="card-subtitle">' + fmt(d.counts.total) + ' centers. Type to filter.</div></div>' +
        '<div class="dt-search"><input type="search" id="ks-center-search" placeholder="Search…" aria-label="Search centers"></div></div>' +
        '<div id="ks-center-table">' + centersTable(d.centers, { limit: 1000, title: 'All centers' }).replace(/^<div class="card">/, '').replace(/<\/div>$/, '') + '</div></div>';
    },
    notifications: function (d) {
      var items = [
        { tone: 'green', title: d.counts.byStatus.eager + ' eager centers', text: 'Ready for a partnership proposal', href: '/centers?status=eager' },
        { tone: 'yellow', title: d.counts.byStatus.follow_up + ' follow-ups waiting', text: 'Asked to be called back', href: '/centers?status=follow_up' },
        { tone: 'blue', title: d.counts.byStatus.new + ' centers not called', text: 'No call outcome recorded yet', href: '/centers?status=new' },
        { tone: 'red', title: d.counts.byStatus.rejected + ' rejected', text: 'Closed after a call', href: '/centers?status=rejected' },
      ];
      return pageHeader('Admin', 'Notifications') +
        '<div class="card"><div class="card-header"><div class="card-title">Needs attention</div></div><div class="card-body">' +
        items.map(function (i) {
          return '<a class="panel-row" href="' + i.href + '" style="display:flex;gap:12px;align-items:center;padding:12px 4px;border-bottom:1px solid var(--border-color-light);text-decoration:none">' +
            '<span class="panel-icon panel-icon-' + (i.tone === 'green' ? 'task' : i.tone === 'red' ? 'alert' : 'info') + '"></span>' +
            '<span class="panel-body"><span class="panel-from">' + esc(i.title) + '</span><span class="panel-text">' + esc(i.text) + '</span></span></a>';
        }).join('') + '</div></div>';
    },
    calendar: function (d) {
      var now = new Date();
      var first = new Date(now.getFullYear(), now.getMonth(), 1);
      var days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      var lead = first.getDay();
      var cells = '';
      for (var i = 0; i < lead; i++) cells += '<div class="cal-cell muted"></div>';
      for (var day = 1; day <= days; day++) {
        var key = dayKey(new Date(now.getFullYear(), now.getMonth(), day));
        var n = d.counts.perDay[key] || 0;
        cells += '<div class="cal-cell' + (n ? ' has-events' : '') + '"><span class="cal-date">' + day + '</span>' +
          (n ? '<span class="cal-event">' + n + ' note' + (n === 1 ? '' : 's') + '</span>' : '') + '</div>';
      }
      return pageHeader('Apps', 'Call activity — ' + MONTHS[now.getMonth()] + ' ' + now.getFullYear()) +
        '<div class="card"><div class="card-header"><div class="card-title">Call notes by day</div><div class="card-subtitle">' + fmt(d.counts.notes) +
        ' notes in total. Dates come from the caller notes, not a separate events table.</div></div><div class="card-body"><div class="cal-grid">' +
        WEEKDAYS.map(function (w) { return '<div class="cal-head">' + w + '</div>'; }).join('') + cells + '</div></div></div>';
    },
    widgets: function (d) {
      var top = sortedEntries(d.counts.districts).slice(0, 6);
      return pageHeader('UI library', 'Widgets') +
        '<div class="row col-4">' +
        statCard('teal', 'Total centers', fmt(d.counts.total), '49 districts', ICONS.users) +
        statCard('blue', 'Called', fmt(d.counts.called), pct(d.counts.called, d.counts.total) + '% of centers', ICONS.phone) +
        statCard('green', 'Eager', fmt(d.counts.byStatus.eager), 'Ready for a proposal', ICONS.flame) +
        statCard('yellow', 'Follow-up', fmt(d.counts.byStatus.follow_up), 'Callbacks waiting', ICONS.clock) + '</div>' +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">Centers by district</div></div><div class="card-body">' +
        top.map(function (e) { return bar(e[0], e[1], top[0][1]); }).join('') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Recent activity</div></div><div class="card-body">' + activityList(d.centers, 5) + '</div></div></div>';
    },
    'dashboard-2': function (d) {
      var top = sortedEntries(d.counts.districts).slice(0, 10);
      return pageHeader('Overview', 'Analytics') +
        '<div class="row col-3">' +
        statCard('teal', 'Centers', fmt(d.counts.total), '49 districts', ICONS.users) +
        statCard('blue', 'Called', fmt(d.counts.called), pct(d.counts.called, d.counts.total) + '% coverage', ICONS.phone) +
        statCard('green', 'Call notes', fmt(d.counts.notes), 'All time', ICONS.note) + '</div>' +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">Coverage by district</div></div><div class="card-body">' +
        top.map(function (e) { return bar(e[0], e[1], top[0][1]); }).join('') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Status mix</div></div><div class="card-body">' +
        Object.keys(STATUS).map(function (s) { return bar(STATUS[s].label, d.counts.byStatus[s], d.counts.total); }).join('') + '</div></div></div>';
    },
    'dashboard-3': function (d) {
      return pageHeader('Overview', 'Outreach pipeline') +
        '<div class="row col-4">' +
        statCard('green', 'Eager', fmt(d.counts.byStatus.eager), pct(d.counts.byStatus.eager, d.counts.called) + '% of called', ICONS.flame) +
        statCard('yellow', 'Follow-up', fmt(d.counts.byStatus.follow_up), pct(d.counts.byStatus.follow_up, d.counts.called) + '% of called', ICONS.clock) +
        statCard('blue', 'Cold', fmt(d.counts.byStatus.cold), pct(d.counts.byStatus.cold, d.counts.called) + '% of called', ICONS.snow) +
        statCard('red', 'Rejected', fmt(d.counts.byStatus.rejected), 'Closed', ICONS.snow) + '</div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Called centers by outcome</div><div class="card-subtitle">' + fmt(d.counts.called) + ' of ' + fmt(d.counts.total) + ' centers have a call outcome</div></div><div class="card-body">' +
        centersTable(d.centers.filter(function (c) { return c.status !== 'new'; }), { limit: 15, title: 'Called centers' }).replace(/^<div class="card">/, '').replace(/<\/div>$/, '') + '</div></div>';
    },
    'dashboard-4': function (d) {
      var assigned = {};
      d.centers.forEach(function (c) { if (c.caller) assigned[c.caller] = (assigned[c.caller] || 0) + 1; });
      var hubs = {};
      d.centers.forEach(function (c) { hubs[c.district] = (hubs[c.district] || 0) + 1; });
      return pageHeader('Overview', 'Operations') +
        '<div class="row col-3">' +
        statCard('teal', 'Data feeds', fmt(d.counts.total), 'b2b_partners rows', ICONS.note) +
        statCard('blue', 'Call logs', fmt(d.feeds.callLogs), 'b2b_call_logs rows', ICONS.phone) +
        statCard('purple', 'Review queue', fmt(d.feeds.reviewQueue), 'proposal_review_queue rows', ICONS.clock) + '</div>' +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">Caller assignment</div></div><div class="card-body">' +
        Object.keys(assigned).map(function (pin) { return bar('Caller ' + pin, assigned[pin], Math.max.apply(null, Object.keys(assigned).map(function (k) { return assigned[k]; }))); }).join('') +
        (Object.keys(assigned).length ? '' : '<p class="card-subtitle">No centers are assigned to a caller yet.</p>') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Data feeds</div></div><div class="card-body"><table class="table"><tbody>' +
        '<tr><th>Centers</th><td>' + fmt(d.counts.total) + '</td></tr><tr><th>Call logs</th><td>' + fmt(d.feeds.callLogs) + '</td></tr><tr><th>Review queue</th><td>' + fmt(d.feeds.reviewQueue) + '</td></tr><tr><th>Students</th><td>' + fmt(d.feeds.students) + '</td></tr></tbody></table></div></div></div>';
    },
    charts: function (d) {
      var top = sortedEntries(d.counts.districts).slice(0, 8);
      var carriers = sortedEntries(d.counts.carriers);
      return pageHeader('Charts', 'Charts from live data') +
        '<div class="row col-2"><div class="card"><div class="card-header"><div class="card-title">Centers by district</div></div><div class="card-body">' +
        top.map(function (e) { return bar(e[0], e[1], top[0][1]); }).join('') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Centers by carrier</div></div><div class="card-body">' +
        carriers.map(function (e) { return bar(e[0], e[1], carriers[0][1]); }).join('') + '</div></div></div>';
    },
    echarts: function (d) {
      var days = Object.keys(d.counts.perDay).sort().slice(-14);
      var max = Math.max.apply(null, days.map(function (k) { return d.counts.perDay[k]; }).concat([1]));
      return pageHeader('Charts', 'Status and daily notes') +
        '<div class="row col-2"><div class="card"><div class="card-header"><div class="card-title">Status mix</div></div><div class="card-body">' +
        Object.keys(STATUS).map(function (s) { return bar(STATUS[s].label, d.counts.byStatus[s], d.counts.total); }).join('') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Call notes by day</div></div><div class="card-body">' +
        (days.length ? days.map(function (k) { return bar(k, d.counts.perDay[k], max); }).join('') : '<p class="card-subtitle">No notes yet.</p>') + '</div></div></div>';
    },
    'other-charts': function (d) {
      var prio = sortedEntries(d.counts.priorities);
      var assigned = {};
      d.centers.forEach(function (c) { if (c.caller) assigned[c.caller] = (assigned[c.caller] || 0) + 1; });
      var callers = sortedEntries(assigned);
      return pageHeader('Charts', 'Priority and assignment') +
        '<div class="row col-2"><div class="card"><div class="card-header"><div class="card-title">Priority mix</div></div><div class="card-body">' +
        prio.map(function (e) { return bar(e[0], e[1], prio[0][1]); }).join('') + '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Centers by caller</div></div><div class="card-body">' +
        (callers.length ? callers.map(function (e) { return bar('Caller ' + e[0], e[1], callers[0][1]); }).join('') : '<p class="card-subtitle">No centers assigned to a caller yet.</p>') + '</div></div></div>';
    },
    map: function (d) {
      var top = sortedEntries(d.counts.districts);
      return pageHeader('General', 'District coverage', '<span class="card-subtitle">' + top.length + ' districts from center records</span>') +
        '<div class="card"><div class="card-header"><div class="card-title">Centers by district</div></div><div class="card-body">' +
        top.map(function (e) { return bar(e[0], e[1], top[0][1]); }).join('') + '</div></div>';
    },
    orders: function (d) {
      var rows = d.candidates;
      return pageHeader('Candidates & fees', 'Candidate files', '<span class="card-subtitle">' + rows.length + ' files</span>') +
        '<div class="card"><div class="card-header"><div><div class="card-title">Candidate files</div><div class="card-subtitle">Stage 1 and Stage 2 fees tracked per file.</div></div></div>' +
        '<div class="table-responsive"><table class="table"><thead><tr><th>File</th><th>Candidate</th><th>Corridor</th><th>Stage</th><th>Stage 1</th><th>Stage 2</th><th>Payment</th><th>Owner</th></tr></thead><tbody>' +
        rows.map(function (c) {
          return '<tr><td class="cell-mono">' + esc(c.file_no) + '</td><td class="cell-strong">' + esc(c.candidate_name) + '</td><td>' + esc(c.corridor) +
            '</td><td>' + stageChip(c.stage) + '</td><td>' + money(c.stage1_fee, c.currency) + '</td><td>' + money(c.stage2_fee, c.currency) +
            '</td><td>' + payChip(c.payment_status) + '</td><td>' + esc(c.owner) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    },
    'order-detail': function (d) {
      var c = d.candidates[0];
      if (!c) return pageHeader('Candidates & fees', 'No candidate files');
      return pageHeader('Candidates & fees', c.file_no + ' — ' + c.candidate_name) +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">File</div></div><div class="card-body">' +
        '<table class="table"><tbody><tr><th>Candidate</th><td>' + esc(c.candidate_name) + '</td></tr><tr><th>Phone</th><td class="cell-mono">' + esc(c.phone) +
        '</td></tr><tr><th>Corridor</th><td>' + esc(c.corridor) + '</td></tr><tr><th>Stage</th><td>' + stageChip(c.stage) + '</td></tr><tr><th>Owner</th><td>' + esc(c.owner) +
        '</td></tr><tr><th>Notes</th><td>' + esc(c.notes) + '</td></tr></tbody></table></div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Fees</div></div><div class="card-body"><table class="table"><tbody><tr><th>Stage 1</th><td>' + money(c.stage1_fee, c.currency) +
        '</td></tr><tr><th>Stage 2</th><td>' + money(c.stage2_fee, c.currency) + '</td></tr><tr><th>Total</th><td class="cell-strong">' + money(Number(c.stage1_fee) + Number(c.stage2_fee), c.currency) +
        '</td></tr><tr><th>Payment</th><td>' + payChip(c.payment_status) + '</td></tr></tbody></table></div></div></div>';
    },
    invoice: function (d) {
      var c = d.candidates[0];
      if (!c) return pageHeader('Candidates & fees', 'No invoice');
      var total = Number(c.stage1_fee) + Number(c.stage2_fee);
      return pageHeader('Candidates & fees', 'Fee invoice') +
        '<div class="card"><div class="card-header"><div><div class="card-title">' + esc(c.file_no) + '</div><div class="card-subtitle">' + esc(c.candidate_name) + ' · ' + esc(c.corridor) + '</div></div><span class="status status-green">' + esc(c.payment_status) + '</span></div>' +
        '<div class="card-body"><table class="table"><thead><tr><th>Description</th><th style="text-align:right">Amount</th></tr></thead><tbody>' +
        '<tr><td>Stage 1 — file onboarding</td><td style="text-align:right">' + money(c.stage1_fee, c.currency) + '</td></tr>' +
        '<tr><td>Stage 2 — success fee</td><td style="text-align:right">' + money(c.stage2_fee, c.currency) + '</td></tr>' +
        '<tr><th>Total</th><th style="text-align:right">' + money(total, c.currency) + '</th></tr></tbody></table>' +
        '<p class="card-subtitle" style="margin-top:12px">Invoices are issued from the candidate file. This view is read-only.</p></div></div>';
    },
    pages: function (d) {
      return pageHeader('Candidates & fees', 'Services', '<span class="card-subtitle">' + d.services.length + ' corridors</span>') +
        '<div class="row col-3">' + d.services.map(function (s) {
          return '<div class="card"><div class="card-body"><div class="stat-label">' + esc(s.corridor) + '</div><div class="card-title" style="margin:6px 0">' + esc(s.name) +
            '</div><p class="card-subtitle">' + esc(s.description) + '</p><hr style="border:0;border-top:1px solid var(--border-color-light);margin:12px 0">' +
            '<div class="stat-row"><span class="cell-strong">' + money(s.stage1_fee, s.currency) + '</span><span class="card-subtitle">stage 1</span></div>' +
            '<div class="stat-row"><span class="cell-strong">' + money(s.stage2_fee, s.currency) + '</span><span class="card-subtitle">stage 2</span></div></div></div>';
        }).join('') + '</div>';
    },
    product: function (d) {
      var s = d.services[0];
      if (!s) return pageHeader('Candidates & fees', 'No service');
      return pageHeader('Candidates & fees', s.name) +
        '<div class="row col-8-4"><div class="card"><div class="card-header"><div class="card-title">' + esc(s.corridor) + '</div></div><div class="card-body"><p>' + esc(s.description) +
        '</p><table class="table" style="margin-top:12px"><tbody><tr><th>Stage 1</th><td>' + money(s.stage1_fee, s.currency) + '</td></tr><tr><th>Stage 2</th><td>' +
        money(s.stage2_fee, s.currency) + '</td></tr><tr><th>Status</th><td><span class="status status-' + (s.active ? 'green' : 'red') + '">' + (s.active ? 'Active' : 'Paused') +
        '</span></td></tr></tbody></table></div></div><div class="card"><div class="card-header"><div class="card-title">Other corridors</div></div><div class="card-body">' +
        d.services.slice(1, 7).map(function (x) { return '<div class="toggle-row"><div><div class="label">' + esc(x.name) + '</div></div><span class="card-subtitle">' + esc(x.corridor) + '</span></div>'; }).join('') +
        '</div></div></div>';
    },
    pricing: function (d, tenant) {
      var currency = tenant && tenant.fees && tenant.fees.currency ? tenant.fees.currency : '';
      var note = currency ? 'Fees in ' + esc(currency) + '. Stage 2 is charged on visa success.' : 'Stage 2 is charged on visa success.';
      return pageHeader('Candidates & fees', 'Fee schedule') +
        '<div class="card"><div class="card-header"><div><div class="card-title">Stage 1 and Stage 2 by corridor</div><div class="card-subtitle">' + note + '</div></div></div>' +
        '<div class="table-responsive"><table class="table"><thead><tr><th>Service</th><th>Corridor</th><th>Stage 1</th><th>Stage 2</th><th>Total</th><th>Status</th></tr></thead><tbody>' +
        d.services.map(function (s) {
          return '<tr><td class="cell-strong">' + esc(s.name) + '</td><td>' + esc(s.corridor) + '</td><td>' + money(s.stage1_fee, s.currency) + '</td><td>' +
            money(s.stage2_fee, s.currency) + '</td><td class="cell-strong">' + money(Number(s.stage1_fee) + Number(s.stage2_fee), s.currency) + '</td><td><span class="status status-' +
            (s.active ? 'green' : 'red') + '">' + (s.active ? 'Active' : 'Paused') + '</span></td></tr>';
        }).join('') + '</tbody></table></div></div>';
    },
    inbox: function (d) {
      var threads = {};
      d.messages.forEach(function (m) {
        if (!threads[m.thread_key]) threads[m.thread_key] = { name: m.center_name, messages: [] };
        threads[m.thread_key].messages.push(m);
      });
      var keys = Object.keys(threads).sort(function (a, b) { return new Date(threads[b].messages[0].sent_at) - new Date(threads[a].messages[0].sent_at); });
      return pageHeader('Outreach', 'Message log', '<span class="card-subtitle">' + d.messages.length + ' messages</span>') +
        '<div class="card"><div class="card-header"><div class="card-title">Threads</div></div><div class="card-body" style="padding:0">' +
        keys.map(function (k) {
          var t = threads[k]; var last = t.messages[0];
          return '<div class="panel-row"><span class="panel-icon panel-icon-info">' + (last.channel === 'call' ? '☎' : last.channel === 'email' ? '✉' : '💬') +
            '</span><span class="panel-body"><span class="panel-from">' + esc(t.name) + '</span><span class="panel-text">' + esc(last.body) +
            '</span></span><span class="panel-time">' + new Date(last.sent_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + '</span></div>';
        }).join('') + '</div></div>';
    },
    chat: function (d) {
      var first = d.messages[0];
      if (!first) return pageHeader('Outreach', 'No conversations');
      var thread = d.messages.filter(function (m) { return m.thread_key === first.thread_key; }).reverse();
      return pageHeader('Outreach', first.center_name) +
        '<div class="card"><div class="card-header"><div><div class="card-title">' + esc(first.center_name) + '</div><div class="card-subtitle">' + thread.length + ' messages</div></div></div>' +
        '<div class="card-body"><div class="ks-chat">' + thread.map(function (m) {
          return '<div class="ks-msg ' + m.direction + '"><div class="ks-bubble">' + esc(m.body) + '</div><div class="ks-meta">' +
            esc(m.channel) + ' · ' + new Date(m.sent_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) +
            ' · ' + esc(m.status) + '</div></div>';
        }).join('') + '</div></div></div>';
    },
    projects: function (d) {
      return pageHeader('Recruitment', 'Employers', '<span class="card-subtitle">' + d.pipelines.length + ' pipelines</span>') +
        '<div class="card"><div class="card-header"><div class="card-title">Employer pipelines</div></div><div class="table-responsive"><table class="table"><thead><tr><th>Pipeline</th><th>Employer</th><th>Country</th><th>Quota</th><th>Cards</th><th>Status</th></tr></thead><tbody>' +
        d.pipelines.map(function (p) {
          var cards = d.cards.filter(function (c) { return c.pipeline_id === p.id; });
          return '<tr><td class="cell-strong">' + esc(p.name) + '</td><td>' + esc(p.employer) + '</td><td>' + esc(p.country) + '</td><td>' + fmt(p.quota) +
            '</td><td>' + cards.length + '</td><td><span class="status status-' + (p.status === 'open' ? 'green' : p.status === 'paused' ? 'yellow' : 'red') + '">' + esc(p.status) + '</span></td></tr>';
        }).join('') + '</tbody></table></div></div>';
    },
    'project-detail': function (d) {
      var p = d.pipelines[0];
      if (!p) return pageHeader('Recruitment', 'No pipeline');
      var cards = d.cards.filter(function (c) { return c.pipeline_id === p.id; });
      return pageHeader('Recruitment', p.name) +
        '<div class="row col-4">' + statCard('teal', 'Quota', fmt(p.quota), 'Approved seats', ICONS.users) +
        statCard('blue', 'Cards', fmt(cards.length), 'Candidates in pipeline', ICONS.note) +
        statCard('green', 'Employer', p.employer, p.country, ICONS.pin) +
        statCard('purple', 'Status', p.status, 'Pipeline state', ICONS.clock) + '</div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Candidates</div></div><div class="table-responsive"><table class="table"><thead><tr><th>Candidate</th><th>Stage</th><th>Notes</th></tr></thead><tbody>' +
        cards.map(function (c) { return '<tr><td class="cell-strong">' + esc(c.candidate_name || c.title) + '</td><td>' + esc(c.stage) + '</td><td>' + esc(c.notes) + '</td></tr>'; }).join('') +
        '</tbody></table></div></div>';
    },
    kanban: function (d) {
      var stages = ['sourced', 'screened', 'interview', 'offer', 'visa', 'deployed'];
      return pageHeader('Recruitment', 'Board') +
        '<div class="ks-board">' + stages.map(function (stage) {
          var cards = d.cards.filter(function (c) { return c.stage === stage; });
          return '<div class="ks-col"><div class="ks-col-head">' + esc(stage.charAt(0).toUpperCase() + stage.slice(1)) + ' <span>' + cards.length + '</span></div>' +
            cards.map(function (c) { return '<div class="ks-card"><div class="cell-strong">' + esc(c.title) + '</div><div class="card-subtitle">' + esc(c.notes) + '</div></div>'; }).join('') + '</div>';
        }).join('') + '</div>';
    },
    files: function (d) {
      return pageHeader('Documents', 'Files', '<span class="card-subtitle">' + d.documents.length + ' files</span>') +
        '<div class="card"><div class="card-header"><div class="card-title">Documents</div></div><div class="table-responsive"><table class="table"><thead><tr><th>Name</th><th>Folder</th><th>Kind</th><th>Size</th><th>Added</th></tr></thead><tbody>' +
        d.documents.map(function (f) {
          return '<tr><td class="cell-strong">' + esc(f.name) + '</td><td>' + esc(f.folder) + '</td><td>' + esc(f.kind) + '</td><td>' + kb(f.size_bytes) +
            '</td><td>' + new Date(f.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    },
    media: function (d) {
      return pageHeader('Documents', 'Media') +
        '<div class="ks-media">' + d.documents.map(function (f) {
          return '<div class="ks-tile"><div class="ks-tile-icon">' + docIcon(f.kind) + '</div><div class="cell-strong">' + esc(f.name) + '</div><div class="card-subtitle">' +
            esc(f.folder) + ' · ' + kb(f.size_bytes) + '</div></div>';
        }).join('') + '</div>';
    },
    settings: function () {
      return pageHeader('Admin', 'Settings') +
        '<div class="card"><div class="card-header"><div class="card-title">Appearance</div></div><div class="card-body">' +
        '<div class="toggle-row"><div><div class="label">Dark theme</div></div><button class="toggle" type="button" id="ks-dark-toggle" aria-label="Toggle dark theme"></button></div>' +
        '<div class="toggle-row"><div><div class="label">Reduced motion</div><div class="desc">Follow the operating system setting</div></div><span class="status status-green">System</span></div>' +
        '</div></div>' +
        '<div class="card"><div class="card-header"><div class="card-title">Data</div></div><div class="card-body"><p class="card-subtitle">The dashboard reads live Supabase tables. Changes are made in the caller app or the Centers screen.</p>' +
        '<a class="btn btn-primary" href="/centers">Open Centers</a></div></div>';
    },
  };

  // Pages whose numbers come straight from live CRM records. The rest of the
  // wired pages read the seeded module tables and keep the placeholder badge.
  var LIVE_PAGES = { users: 1, user_management: 1, profile: 1, tables: 1, 'tables-dynamic': 1, notifications: 1, calendar: 1, widgets: 1, 'dashboard-2': 1, 'dashboard-3': 1, 'dashboard-4': 1, charts: 1, echarts: 1, 'other-charts': 1, map: 1, settings: 1 };

  async function render() {
    var page = document.body.dataset.page;
    var fn = RENDER[page];
    if (!fn) return;
    var wrapper = document.querySelector('.page-wrapper');
    if (!wrapper) return;
    document.documentElement.setAttribute('data-ks-loading', '1');
    try {
      // The shell's single tenant request serves this module too; no second
      // tenants query from the page overlay.
      var tenant = window.KeystoneTenant ? await window.KeystoneTenant.ready : null;
      // The middleware allowed a stale cookie and the fresh role lost the page:
      // the shell has already started the redirect. Do not read a row.
      if (window.KeystoneTenant && window.KeystoneTenant.blocked && window.KeystoneTenant.blocked()) return;
      var data = await load();
      wrapper.innerHTML = fn(data, tenant);
      if (LIVE_PAGES[page]) {
        document.body.removeAttribute('data-keystone-placeholder');
        var badge = document.querySelector('.ks-badge');
        if (badge) { badge.className = 'ks-live-mark ks-mark'; badge.textContent = 'Live data'; badge.title = 'Read from Supabase'; }
      }
      var search = document.getElementById('ks-center-search');
      if (search) {
        var all = data.centers;
        search.addEventListener('input', function () {
          var q = ascii(search.value).toLowerCase().trim();
          var rows = !q ? all : all.filter(function (c) {
            return [c.id, c.name, c.district, c.phone, c.carrier, STATUS[c.status].label].join(' ').toLowerCase().indexOf(q) !== -1;
          });
          var host = document.getElementById('ks-center-table');
          if (host) {
            var body = '<div class="table-responsive"><table class="table"><thead><tr><th>ID</th><th>Center</th><th>District</th><th>Phone</th><th>Carrier</th><th>Priority</th><th>Status</th><th>Notes</th><th>Last note</th></tr></thead><tbody>' +
              rows.slice(0, 1000).map(function (c) {
                return '<tr><td class="cell-mono">#' + esc(c.id.replace(/^center-/, '')) + '</td><td class="cell-strong">' + esc(c.name) + '</td><td>' + esc(c.district) +
                  '</td><td class="cell-mono">' + esc(c.phone) + '</td><td>' + esc(c.carrier) + '</td><td>' + esc(c.priority) + '</td><td>' + statusChip(c.status) +
                  '</td><td>' + c.notes.length + '</td><td>' + (c.lastNote ? c.lastNote.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—') + '</td></tr>';
              }).join('') + '</tbody></table></div>';
            host.innerHTML = body;
          }
        });
      }
      var dark = document.getElementById('ks-dark-toggle');
      if (dark) {
        var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        dark.classList.toggle('on', isDark);
        dark.addEventListener('click', function () {
          var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
          document.documentElement.setAttribute('data-theme', next);
          try { localStorage.setItem('theme', next); } catch (e) {}
          dark.classList.toggle('on', next === 'dark');
        });
      }
      document.querySelectorAll('[data-ks-refresh]').forEach(function (button) {
        button.addEventListener('click', function () { render(); });
      });
    } catch (error) {
      wrapper.innerHTML = pageHeader('Error', 'Could not load live data') +
        '<div class="card"><div class="card-body"><p class="card-subtitle">' + esc(error.message || String(error)) +
        '.</p><button class="btn btn-outline" type="button" onclick="location.reload()">Try again</button></div></div>';
    } finally {
      document.documentElement.removeAttribute('data-ks-loading');
    }
  }

  window.KeystoneData = { load: load, render: render };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
