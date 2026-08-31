/* app.js — boot, routing, the one-second heartbeat, daily rollover, settings and data. */
(function (AM) {
  'use strict';
  var S = AM.store;

  var TITLES = { now: 'Now', anger: 'Anger', schedule: 'Your day', goals: 'Goals', rewards: 'Rewards' };
  var current = 'now';
  var tickCount = 0;

  /* ---------- routing ---------- */
  function show(tab) {
    if (!TITLES[tab]) tab = 'now';
    current = tab;
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
      v.classList.toggle('is-active', v.id === 'view-' + tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.rail-item[data-tab]'), function (t) {
      t.classList.toggle('is-active', t.dataset.tab === tab);
    });
    document.getElementById('stage-title').textContent = TITLES[tab];
    window.scrollTo(0, 0);
    refresh();
    if (tab === 'schedule') AM.schedule.scrollToNow();
  }

  function refresh() {
    if (current === 'now') AM.dashboard.render();
    if (current === 'anger') AM.anger.render();
    if (current === 'schedule') AM.schedule.render();
    if (current === 'goals') AM.goals.render();
    if (current === 'rewards') AM.rewards.render();
  }

  /* ---------- rollover: settle every finished day exactly once ---------- */
  function calmResultFor(dayK) {
    var start = S.keyToDate(dayK).getTime(), end = start + 86400000;
    var sessions = S.state.angerLog.filter(function (e) { return e.ts >= start && e.ts < end; });
    if (!sessions.length) return null;                                   // nothing owed — hold the streak
    return !sessions.some(function (e) { return !e.completed; });        // any walk-out fails the day
  }

  function rollover() {
    var t = S.today();
    var from = S.state.lastRollover || S.state.createdDay || t;
    if (S.daysBetween(from, t) > 120) from = S.shiftKey(t, -120);        // do not replay ancient history
    if (from >= t) { S.state.lastRollover = t; return false; }

    var settled = 0;
    for (var k = from; k < t; k = S.shiftKey(k, 1)) {
      var existed = S.hasDay(k);
      var d = S.day(k);
      AM.schedule.settleDay(k);
      AM.goals.settleDay(k);
      AM.xp.markDay('calm', k, calmResultFor(k));
      if (!existed && !d.blocks.length) delete S.state.days[k];          // keep storage lean
      settled++;
    }
    AM.goals.settleGoalDeadlines();
    S.state.lastRollover = t;
    pruneDays();
    S.save();
    return settled > 0;
  }

  function pruneDays() {
    var cutoff = S.shiftKey(S.today(), -180);
    Object.keys(S.state.days).forEach(function (k) { if (k < cutoff) delete S.state.days[k]; });
    AM.xp.PILLARS.forEach(function (p) {
      Object.keys(S.state.marks[p]).forEach(function (k) { if (k < cutoff) delete S.state.marks[p][k]; });
    });
  }

  function snapshot() {
    var o = {};
    AM.xp.PILLARS.forEach(function (p) {
      o[p] = { xp: S.state.pillars[p].xp, streak: S.state.pillars[p].streak };
    });
    return o;
  }

  /* Report the damage from a rollover once, on the way in. */
  function reportRollover(before) {
    var deltas = AM.xp.PILLARS.map(function (p) {
      return { p: p, d: S.state.pillars[p].xp - before[p].xp, s: before[p].streak - S.state.pillars[p].streak };
    }).filter(function (x) { return x.d < 0 || x.s > 0; });
    if (!deltas.length) return;
    var parts = deltas.map(function (x) {
      return AM.xp.META[x.p].name + (x.d < 0 ? ' ' + x.d + 'xp' : '') +
        (x.s > 0 ? ' streak ' + before[x.p].streak + '→0' : '');
    });
    AM.ui.toast('roast', 'While you were gone', AM.roast.roast('heavy') + ' — ' + parts.join(', '), 14000);
  }

  /* ---------- heartbeat ---------- */
  function tick() {
    tickCount++;
    var now = new Date();
    document.getElementById('clock').textContent =
      S.pad(now.getHours()) + ':' + S.pad(now.getMinutes()) + ':' + S.pad(now.getSeconds());

    if (S.state.lastRollover !== S.today()) {          // crossed midnight with the app open
      var before = snapshot();
      if (rollover()) reportRollover(before);
      stampDate();
      refresh();
      return;
    }

    if (AM.anger.isOpen()) return;                      // never interrupt the procedure

    AM.schedule.sweep();

    if (current === 'now') {
      AM.dashboard.tickHero();
      if (tickCount % 15 === 0) AM.dashboard.render();
    }
    if (current === 'schedule' && tickCount % 20 === 0 && !AM.ui.drawer.isOpen()) AM.schedule.render();
  }

  function stampDate() {
    document.getElementById('stage-date').textContent =
      new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /* ---------- settings drawer ---------- */
  function openSettings() {
    var st = S.state.settings;
    AM.ui.drawer.open({
      title: 'Settings',
      html:
        '<div class="setting"><div><b>Roast tier</b><p>How hard the app hits you when you miss.</p></div>' +
          '<select id="s-tier">' +
            '<option value="coach">Coach</option>' +
            '<option value="harsh">Harsh</option>' +
            '<option value="savage">Savage</option>' +
          '</select></div>' +
        '<div class="setting"><div><b>Strict mode</b><p>Locks the day, refuses late completions, auto-misses blocks.</p></div>' +
          '<label class="switch"><input type="checkbox" id="s-strict"><span></span></label></div>' +
        '<div class="setting"><div><b>Grace period</b><p>Minutes after a block ends before it counts as missed.</p></div>' +
          '<input type="number" id="s-grace" min="0" max="60" step="1"></div>' +
        '<div class="setting"><div><b>Sound</b><p>Breathing pacer and block transitions.</p></div>' +
          '<label class="switch"><input type="checkbox" id="s-sound"><span></span></label></div>' +
        '<div class="setting"><div><b>Notifications</b><p>Alerts when a block starts or ends.</p></div>' +
          '<label class="switch"><input type="checkbox" id="s-notif"><span></span></label></div>' +

        '<h2 class="ph" style="margin:26px 0 10px">Your data</h2>' +
        '<p class="hint" style="margin-bottom:12px">Everything lives in this browser only. Export regularly — ' +
          'clearing your browser data deletes your history.</p>' +
        '<div class="chips">' +
          '<button class="chip" id="s-export">Export JSON</button>' +
          '<button class="chip" id="s-copy">Copy JSON</button>' +
          '<button class="chip" id="s-import">Import JSON</button>' +
        '</div>' +
        '<button class="btn btn-quiet btn-block" id="s-reset" style="margin-top:20px;color:var(--alarm);border-color:#f0b9c3">' +
          'Erase everything</button>' +
        '<input type="file" id="s-file" accept="application/json,.json" hidden>',
      onMount: function (body) {
        var tier = body.querySelector('#s-tier'), strict = body.querySelector('#s-strict');
        var grace = body.querySelector('#s-grace'), sound = body.querySelector('#s-sound');
        var notif = body.querySelector('#s-notif');
        tier.value = st.roastTier; strict.checked = st.strict;
        grace.value = st.graceMinutes; sound.checked = st.sound; notif.checked = st.notifications;

        tier.addEventListener('change', function () {
          S.state.settings.roastTier = tier.value; S.save();
          AM.ui.toast('roast', tier.value + ' tier', AM.roast.roast('light'));
        });
        strict.addEventListener('change', function () {
          S.state.settings.strict = strict.checked; S.save(); refresh();
          AM.ui.toast('info', 'Strict mode', strict.checked
            ? 'On. Locked days, no late completions, automatic misses.'
            : 'Off. Nothing will stop you now — which is how you got here.');
        });
        grace.addEventListener('change', function () {
          S.state.settings.graceMinutes = Math.max(0, Math.min(60, +grace.value || 0));
          grace.value = S.state.settings.graceMinutes; S.save();
        });
        sound.addEventListener('change', function () {
          S.state.settings.sound = sound.checked; S.save();
          if (sound.checked) AM.ui.beep(660, 0.1);
        });
        notif.addEventListener('change', function () {
          if (!notif.checked) { S.state.settings.notifications = false; S.save(); return; }
          if (!window.Notification) {
            notif.checked = false;
            AM.ui.toast('info', 'Unavailable', 'This browser has no notification support.');
            return;
          }
          Notification.requestPermission().then(function (perm) {
            S.state.settings.notifications = perm === 'granted';
            notif.checked = S.state.settings.notifications;
            S.save();
            if (S.state.settings.notifications) AM.ui.notify('Al-Moaleg', 'You will be told when a block starts and ends.');
            else AM.ui.toast('info', 'Blocked', 'Your browser refused notification permission.');
          });
        });

        body.querySelector('#s-export').addEventListener('click', doExport);
        body.querySelector('#s-copy').addEventListener('click', doCopy);
        var file = body.querySelector('#s-file');
        body.querySelector('#s-import').addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () { doImport(file); });
        body.querySelector('#s-reset').addEventListener('click', function () {
          AM.ui.confirm('Erase everything?',
            'Every goal, block, session and all XP. Export first if you want any of it. This cannot be undone.',
            'Erase it all').then(function (yes) {
              if (!yes) return;
              S.reset(); AM.schedule.setViewDay(S.today()); AM.ui.drawer.close(); refresh();
              AM.ui.toast('info', 'Erased', 'Clean slate. Do better with it.');
            });
        });
      }
    });
  }

  /* ---------- data in / out ----------
     Saving a file works differently depending on where the app runs: opened from disk or
     served over HTTP an anchor is enough, but a page hosted inside an embedded viewer
     cannot start its own download and has to go through the host. Copy JSON is the path
     that works everywhere, including when a save is declined. */
  function exportName() { return 'al-moaleg-' + S.today() + '.json'; }
  function exportJSON() { return JSON.stringify(S.state, null, 2); }

  function anchorDownload(json, name) {
    var blob = new Blob([json], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function doExport() {
    var json = exportJSON(), name = exportName();
    if (window.claude && typeof window.claude.use === 'function') {
      window.claude.use('downloads').then(function (downloads) {
        if (!downloads) return anchorDownload(json, name);
        downloads.save({ filename: name, data: json }).then(function () {
          AM.ui.toast('win', 'Exported', 'Saved. Put it somewhere you will find it again.');
        }, function (err) {
          if (err && err.code === 'declined') return;
          AM.ui.toast('info', 'Save unavailable', 'This page cannot hand you a file. Use Copy JSON instead.');
        });
      }, function () { anchorDownload(json, name); });
      return;
    }
    anchorDownload(json, name);
  }

  function doCopy() {
    var json = exportJSON();
    function done() { AM.ui.toast('win', 'Copied', 'Your whole history is on the clipboard. Paste it into a file and keep it.'); }
    function manual() {
      var ta = document.createElement('textarea');
      ta.value = json;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) done();
      else AM.ui.toast('info', 'Copy blocked', 'Your browser refused clipboard access. Use Export JSON instead.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(json).then(done, manual);
    else manual();
  }

  function doImport(file) {
    var f = file.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        if (!data || !data.pillars || !data.settings) throw new Error('not an Al-Moaleg export');
        AM.ui.confirm('Replace everything?', 'Everything currently stored is replaced by this file.', 'Import')
          .then(function (yes) {
            if (!yes) return;
            S.replace(data);
            AM.schedule.setViewDay(S.today());
            AM.ui.drawer.close(); refresh();
            AM.ui.toast('win', 'Imported', 'Your history is back.');
          });
      } catch (e) {
        AM.ui.toast('info', 'Bad file', 'That is not an Al-Moaleg export.');
      }
      file.value = '';
    };
    r.readAsText(f);
  }

  /* ---------- boot ---------- */
  function init() {
    S.load();
    AM.ui.init();

    var before = snapshot();
    var didSettle = rollover();

    AM.schedule.init();
    AM.goals.init();
    AM.rewards.init();
    AM.dashboard.init();

    document.getElementById('rail-nav').addEventListener('click', function (e) {
      var t = e.target.closest('.rail-item'); if (t) show(t.dataset.tab);
    });
    document.getElementById('open-settings').addEventListener('click', openSettings);
    document.getElementById('sos-btn').addEventListener('click', function () { AM.anger.open(); });
    document.getElementById('start-sos').addEventListener('click', function () { AM.anger.open(); });

    /* Escape closes whatever is on top; two quick taps with nothing open starts the procedure. */
    var lastEsc = 0;
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (AM.anger.isOpen()) { e.preventDefault(); return; }
      if (AM.ui.confirmIsOpen()) { AM.ui.confirmClose(); return; }
      if (AM.ui.drawer.isOpen()) { AM.ui.drawer.close(); return; }
      var now = Date.now();
      if (now - lastEsc < 700) { lastEsc = 0; AM.anger.open(); } else { lastEsc = now; }
    });

    stampDate();
    show('now');
    if (didSettle) reportRollover(before);
    setInterval(tick, 1000);
    tick();
  }

  AM.app = { init: init, show: show, refresh: refresh, rollover: rollover };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.AM);
