/* app.js — boot, routing, the one-second heartbeat, rollover, settings, data in/out. */
(function (AM) {
  'use strict';
  var S = AM.store;

  var current = 'home';
  var tickCount = 0;
  var audio = null;

  /* ---------- sound ---------- */
  function beep(freq, dur, delayMs) {
    if (!S.state.settings.sound) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var t0 = audio.currentTime + (delayMs || 0) / 1000;
      var osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.13, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur || 0.1));
      osc.connect(gain); gain.connect(audio.destination);
      osc.start(t0); osc.stop(t0 + (dur || 0.1) + 0.03);
    } catch (e) { /* audio is a nicety, never a blocker */ }
  }

  function notify(title, body) {
    if (!S.state.settings.notifications) return;
    try {
      if (window.Notification && Notification.permission === 'granted') {
        new Notification(title, { body: body, tag: 'al-moaleg' });
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- toasts ---------- */
  function toast(kind, head, text, ms) {
    var wrap = document.getElementById('toasts');
    var el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = '<div class="toast-head">' + S.esc(head) + '</div>' + S.esc(text);
    el.addEventListener('click', function () { el.remove(); });
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, ms || (kind === 'roast' ? 11000 : 6000));
    while (wrap.children.length > 4) wrap.firstChild.remove();
  }

  /* ---------- routing ---------- */
  function show(tab) {
    current = tab;
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
      v.classList.toggle('is-active', v.id === 'view-' + tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('is-active', t.dataset.tab === tab);
    });
    window.scrollTo(0, 0);
    refresh();
  }

  function refresh() {
    AM.dashboard.render();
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
    ['calm', 'time', 'discipline'].forEach(function (p) {
      Object.keys(S.state.marks[p]).forEach(function (k) { if (k < cutoff) delete S.state.marks[p][k]; });
    });
  }

  /* Report the damage from a rollover once, on the way in. */
  function reportRollover(before) {
    var deltas = AM.xp.PILLARS.map(function (p) {
      return { p: p, d: S.state.pillars[p].xp - before[p].xp, s: before[p].streak - S.state.pillars[p].streak };
    }).filter(function (x) { return x.d < 0 || x.s > 0; });
    if (!deltas.length) return;
    var parts = deltas.map(function (x) {
      return AM.xp.META[x.p].name + ' ' + (x.d < 0 ? x.d + 'xp' : '') + (x.s > 0 ? ' streak ' + before[x.p].streak + '→0' : '');
    });
    toast('roast', 'WHILE YOU WERE GONE', AM.roast.roast('heavy') + ' — ' + parts.join(', '), 14000);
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
      refresh();
      return;
    }

    if (AM.anger.isOpen()) return;                      // never interrupt the procedure

    AM.schedule.sweep();

    if (current === 'home') AM.dashboard.render();
    if (current === 'schedule' && tickCount % 20 === 0) AM.schedule.render();
  }

  function snapshot() {
    var o = {};
    AM.xp.PILLARS.forEach(function (p) {
      o[p] = { xp: S.state.pillars[p].xp, streak: S.state.pillars[p].streak };
    });
    return o;
  }

  /* ---------- settings ---------- */
  /* Controls are wired once; every handler reads S.state.settings fresh, so an import
     or a reset (which swaps the whole state object) cannot leave a stale reference behind. */
  function syncSettings() {
    var st = S.state.settings;
    document.getElementById('set-tier').value = st.roastTier;
    document.getElementById('set-strict').checked = st.strict;
    document.getElementById('set-grace').value = st.graceMinutes;
    document.getElementById('set-sound').checked = st.sound;
    document.getElementById('set-notif').checked = st.notifications;
  }

  function bindSettings() {
    var tier = document.getElementById('set-tier');
    var strict = document.getElementById('set-strict');
    var grace = document.getElementById('set-grace');
    var sound = document.getElementById('set-sound');
    var notif = document.getElementById('set-notif');

    tier.addEventListener('change', function () {
      S.state.settings.roastTier = tier.value; S.save();
      toast('roast', 'TIER: ' + tier.value.toUpperCase(), AM.roast.roast('light'));
    });
    strict.addEventListener('change', function () {
      S.state.settings.strict = strict.checked; S.save(); refresh();
      toast('info', 'STRICT MODE', strict.checked
        ? 'On. Locked days, no late completions, automatic misses.'
        : 'Off. Nothing will stop you now — which is how you got here.');
    });
    grace.addEventListener('change', function () {
      S.state.settings.graceMinutes = Math.max(0, Math.min(60, +grace.value || 0));
      grace.value = S.state.settings.graceMinutes; S.save();
    });
    sound.addEventListener('change', function () {
      S.state.settings.sound = sound.checked; S.save();
      if (sound.checked) beep(660, 0.1);
    });
    notif.addEventListener('change', function () {
      if (!notif.checked) { S.state.settings.notifications = false; S.save(); return; }
      if (!window.Notification) { notif.checked = false; toast('info', 'UNAVAILABLE', 'This browser has no notification support.'); return; }
      Notification.requestPermission().then(function (perm) {
        S.state.settings.notifications = perm === 'granted';
        notif.checked = S.state.settings.notifications;
        S.save();
        if (S.state.settings.notifications) notify('Al-Moaleg', 'You will be told when a block starts and ends.');
        else toast('info', 'BLOCKED', 'Your browser refused notification permission.');
      });
    });
  }

  /* ---------- data in / out ---------- */
  /* Saving a file works differently depending on where the app is running: opened from
     disk or served over HTTP an anchor is enough, but a page hosted inside the Artifact
     viewer cannot start its own download and has to go through the host. Copy JSON is
     the path that works everywhere, including when a save is declined. */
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

  function hostedSave(json, name) {
    window.claude.use('downloads').then(function (downloads) {
      if (!downloads) return anchorDownload(json, name);
      downloads.save({ filename: name, data: json }).then(function () {
        toast('win', 'EXPORTED', 'Saved. Put it somewhere you will find it again.');
      }, function (err) {
        if (err && err.code === 'declined') return;
        toast('info', 'SAVE UNAVAILABLE', 'This page cannot hand you a file. Use Copy JSON instead.');
      });
    }, function () { anchorDownload(json, name); });
  }

  function copyJSON() {
    var json = exportJSON();
    function done() { toast('win', 'COPIED', 'Your whole history is on the clipboard. Paste it into a file and keep it.'); }
    function manual() {
      var ta = document.createElement('textarea');
      ta.value = json;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) done();
      else toast('info', 'COPY BLOCKED', 'Your browser refused clipboard access. Use Export JSON instead.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).then(done, manual);
    } else manual();
  }

  function bindData() {
    document.getElementById('data-export').addEventListener('click', function () {
      var json = exportJSON(), name = exportName();
      if (window.claude && typeof window.claude.use === 'function') hostedSave(json, name);
      else anchorDownload(json, name);
    });

    document.getElementById('data-copy').addEventListener('click', copyJSON);

    var file = document.getElementById('data-file');
    document.getElementById('data-import').addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var data = JSON.parse(r.result);
          if (!data || !data.pillars || !data.settings) throw new Error('not an Al-Moaleg export');
          if (!confirm('Replace everything currently stored with this file?')) return;
          S.replace(data);
          syncSettings(); refresh();
          toast('win', 'IMPORTED', 'Your history is back.');
        } catch (e) {
          toast('info', 'BAD FILE', 'That is not an Al-Moaleg export.');
        }
        file.value = '';
      };
      r.readAsText(f);
    });

    document.getElementById('data-reset').addEventListener('click', function () {
      if (!confirm('Delete every goal, block, session and all XP? This cannot be undone.')) return;
      if (!confirm('Last check. Export first if you want any of it. Erase everything?')) return;
      S.reset(); syncSettings(); AM.schedule.setViewDay(S.today()); refresh();
      toast('info', 'ERASED', 'Clean slate. Do better with it.');
    });
  }

  /* ---------- boot ---------- */
  function init() {
    S.load();

    var before = snapshot();
    var didSettle = rollover();

    AM.schedule.init();
    AM.goals.init();
    AM.rewards.init();
    AM.dashboard.init();
    bindSettings();
    syncSettings();
    bindData();

    document.querySelector('.tabs').addEventListener('click', function (e) {
      var t = e.target.closest('.tab'); if (t) show(t.dataset.tab);
    });
    document.getElementById('nav-settings').addEventListener('click', function () { show('settings'); });
    document.getElementById('sos-fab').addEventListener('click', function () { AM.anger.open(); });
    document.getElementById('start-sos').addEventListener('click', function () { AM.anger.open(); });

    // Double-tap Esc opens the procedure from anywhere; it never closes it.
    var lastEsc = 0;
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (AM.anger.isOpen()) { e.preventDefault(); return; }
      var now = Date.now();
      if (now - lastEsc < 700) { lastEsc = 0; AM.anger.open(); } else { lastEsc = now; }
    });

    show('home');
    if (didSettle) reportRollover(before);
    setInterval(tick, 1000);
    tick();
  }

  AM.app = { init: init, show: show, refresh: refresh, toast: toast, beep: beep, notify: notify, rollover: rollover };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.AM);
