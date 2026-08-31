/* anger.js — the SOS procedure.
   A forced sequence, not a page of advice: intake → 90s lock with a breathing pacer →
   interactive grounding → re-rate → deferred reappraisal → log. */
(function (AM) {
  'use strict';
  var S = AM.store;

  /* The acute physiological surge behind an anger spike burns off in roughly a minute and a half.
     The lock exists so that no decision gets made inside that window. */
  var LOCK_SECONDS = 90;
  var FAST = /[?&]fastlock=1/.test(location.search); // dev only, never persisted
  if (FAST) LOCK_SECONDS = 5;

  /* Physiological sigh — the fastest reliable way to drop autonomic arousal. */
  var PHASES = [
    { label: 'INHALE THROUGH YOUR NOSE', secs: 4, cls: '',     scale: 1.7, tone: 330 },
    { label: 'SIP A LITTLE MORE AIR IN', secs: 1, cls: 'hold', scale: 1.85, tone: 440 },
    { label: 'LONG EXHALE THROUGH YOUR MOUTH', secs: 8, cls: 'out', scale: 1.0, tone: 220 }
  ];

  var SENSES = [
    { n: 5, verb: 'SEE',   hint: 'Name five things in front of you.' },
    { n: 4, verb: 'HEAR',  hint: 'Four sounds. Listen past the loudest one.' },
    { n: 3, verb: 'FEEL',  hint: 'Three physical sensations. Fabric, floor, temperature.' },
    { n: 2, verb: 'SMELL', hint: 'Two. Take an actual breath in first.' },
    { n: 1, verb: 'TASTE', hint: 'One. What is in your mouth right now?' }
  ];

  var TRIGGERS = ['A person', 'Work', 'Myself', 'Traffic', 'Money', 'Family', 'Something else'];

  var ACTIONS = [
    { id: 'leave',   label: 'Leave the room for 10 minutes' },
    { id: 'silence', label: 'Send nothing for 1 hour', cooldown: 60 },
    { id: 'write',   label: 'Write it down and do not send it' },
    { id: 'back',    label: 'Go back to my schedule' }
  ];

  var session = null, timer = null, phaseTimer = null;

  function root() { return document.getElementById('sos'); }
  function inner() { return document.getElementById('sos-inner'); }

  function clearTimers() {
    if (timer) { clearInterval(timer); timer = null; }
    if (phaseTimer) { clearTimeout(phaseTimer); phaseTimer = null; }
  }

  function open() {
    if (session) return;                 // already running
    session = {
      ts: Date.now(), pre: 7, post: null, trigger: null,
      belief: '', cost: '', action: null, completed: false, reachedRerate: false
    };
    root().hidden = false;
    document.body.style.overflow = 'hidden';
    stageIntake();
  }

  function close() {
    clearTimers();
    session = null;
    root().hidden = true;
    inner().innerHTML = '';
    document.body.style.overflow = '';
    AM.app.refresh();
  }

  function beep(f) { AM.ui.beep(f, 0.09); }

  /* ---------- stage 0: intake ---------- */
  function stageIntake() {
    inner().innerHTML =
      '<div class="sos-step">STEP 1 OF 5 &middot; INTAKE</div>' +
      '<h2>How hot is it right now?</h2>' +
      '<div class="slider-val" id="pre-val">7</div>' +
      '<input type="range" id="pre-range" min="1" max="10" step="1" value="7">' +
      '<p class="small muted">1 = irritated &nbsp;&middot;&nbsp; 10 = about to do something you cannot take back</p>' +
      '<h2 style="font-size:18px;margin-top:22px">What set it off?</h2>' +
      '<div class="chips" id="trig-chips">' +
        TRIGGERS.map(function (t) { return '<button class="chip" data-t="' + S.esc(t) + '">' + S.esc(t) + '</button>'; }).join('') +
      '</div>' +
      '<button class="btn btn-alarm btn-block" id="to-lock" disabled>Lock me in for ' + LOCK_SECONDS + ' seconds</button>' +
      '<button class="escape" id="sos-bail">I am not safe right now — let me out</button>';

    var range = document.getElementById('pre-range');
    range.addEventListener('input', function () {
      session.pre = +range.value;
      document.getElementById('pre-val').textContent = range.value;
    });
    document.getElementById('trig-chips').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      Array.prototype.forEach.call(this.children, function (c) { c.classList.remove('on'); });
      b.classList.add('on');
      session.trigger = b.dataset.t;
      document.getElementById('to-lock').disabled = false;
    });
    document.getElementById('to-lock').addEventListener('click', stageLock);
    document.getElementById('sos-bail').addEventListener('click', function () { close(); });
  }

  /* ---------- stage 1: the 90-second lock ---------- */
  function stageLock() {
    var C = 2 * Math.PI * 118;
    inner().innerHTML =
      '<div class="sos-step">STEP 2 OF 5 &middot; LOCKED</div>' +
      '<h2>Breathe with the circle</h2>' +
      '<div class="breath-wrap">' +
        '<svg class="ring" viewBox="0 0 250 250">' +
          '<circle class="track" cx="125" cy="125" r="118"></circle>' +
          '<circle class="prog" cx="125" cy="125" r="118" transform="rotate(-90 125 125)" ' +
            'stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="0" id="ring-prog"></circle>' +
        '</svg>' +
        '<div class="breath" id="breath"></div>' +
        '<div class="breath-phase" id="breath-phase">INHALE THROUGH YOUR NOSE</div>' +
      '</div>' +
      '<div class="lock-count" id="lock-count">' + S.fmtCountdown(LOCK_SECONDS) + '</div>' +
      '<p class="lock-note">Nothing else on this screen works until the counter hits zero. ' +
        'The chemical spike behind this feeling burns off in about ninety seconds — you are not ' +
        'calming down by choice, you are waiting it out. Do not decide anything yet.</p>' +
      '<button class="escape" id="sos-bail">I am not safe right now — let me out</button>';

    document.getElementById('sos-bail').addEventListener('click', function () { close(); });

    var left = LOCK_SECONDS, ring = document.getElementById('ring-prog');
    timer = setInterval(function () {
      left -= 1;
      document.getElementById('lock-count').textContent = S.fmtCountdown(Math.max(0, left));
      ring.style.strokeDashoffset = (C * (1 - Math.max(0, left) / LOCK_SECONDS)).toFixed(1);
      if (left <= 0) { clearTimers(); beep(520); stageGround(0); }
    }, 1000);

    runPhase(0);
  }

  function runPhase(i) {
    var ball = document.getElementById('breath');
    var label = document.getElementById('breath-phase');
    if (!ball || !label) return;
    var p = PHASES[i % PHASES.length];
    ball.className = 'breath ' + p.cls;
    ball.style.transitionDuration = p.secs + 's';
    ball.style.transform = 'scale(' + p.scale + ')';
    label.textContent = p.label;
    beep(p.tone);
    phaseTimer = setTimeout(function () { runPhase(i + 1); }, p.secs * 1000);
  }

  /* ---------- stage 2: grounding 5-4-3-2-1 ---------- */
  function stageGround(idx) {
    if (idx >= SENSES.length) return stageRerate();
    var s = SENSES[idx];
    var fields = '';
    for (var i = 0; i < s.n; i++) fields += '<input type="text" class="gnd" maxlength="40" placeholder="' + (i + 1) + '">';
    inner().innerHTML =
      '<div class="sos-step">STEP 3 OF 5 &middot; GROUNDING ' + (idx + 1) + '/5</div>' +
      '<div class="sense-n">' + s.n + '</div>' +
      '<h2>things you can ' + s.verb + '</h2>' +
      '<p class="small muted">' + s.hint + ' Type each one — this only works if you actually look.</p>' +
      '<div class="ground-inputs">' + fields + '</div>' +
      '<button class="btn btn-ink btn-block" id="gnd-next" disabled>Next</button>' +
      '<button class="escape" id="gnd-quit">Abandon the procedure (costs you)</button>';

    var inputs = Array.prototype.slice.call(document.querySelectorAll('.gnd'));
    var next = document.getElementById('gnd-next');
    function check() {
      next.disabled = inputs.some(function (i) { return !i.value.trim(); });
    }
    inputs.forEach(function (i) { i.addEventListener('input', check); });
    inputs[0].focus();
    next.addEventListener('click', function () { stageGround(idx + 1); });
    document.getElementById('gnd-quit').addEventListener('click', abandon);
  }

  function abandon() {
    AM.xp.penalize('sosAbandon', 1, 'Walked out of the anger procedure');
    S.state.angerLog.unshift({
      ts: session.ts, pre: session.pre, post: null, trigger: session.trigger,
      belief: '', cost: '', action: null, completed: false
    });
    S.save();
    AM.ui.toast('roast', 'Abandoned', 'You started it and walked out at the first bit of effort. That is exactly how the anger keeps winning.');
    close();
  }

  /* ---------- stage 3: re-rate ---------- */
  function stageRerate() {
    session.reachedRerate = true;
    inner().innerHTML =
      '<div class="sos-step">STEP 4 OF 5 &middot; RE-RATE</div>' +
      '<h2>Where is it now?</h2>' +
      '<div class="slider-val" id="post-val">' + session.pre + '</div>' +
      '<input type="range" id="post-range" min="1" max="10" step="1" value="' + session.pre + '">' +
      '<p class="small muted">Be honest. A fake number makes the whole log useless to you.</p>' +
      '<button class="btn btn-ink btn-block" id="to-think">Continue</button>';
    var range = document.getElementById('post-range');
    range.addEventListener('input', function () {
      document.getElementById('post-val').textContent = range.value;
    });
    document.getElementById('to-think').addEventListener('click', function () {
      session.post = +range.value;
      stageThink();
    });
  }

  /* ---------- stage 4: reappraisal, deliberately late ---------- */
  function stageThink() {
    inner().innerHTML =
      '<div class="sos-step">STEP 5 OF 5 &middot; NOW YOU CAN THINK</div>' +
      '<h2>Two questions</h2>' +
      '<p class="small muted">These were useless sixty seconds ago. They are not useless now.</p>' +
      '<label>What did you believe was true in that moment?' +
        '<textarea id="q-belief" rows="2" maxlength="300"></textarea></label>' +
      '<label>What does it cost you in 24 hours if you act on it?' +
        '<textarea id="q-cost" rows="2" maxlength="300"></textarea></label>' +
      '<h2 style="font-size:17px;margin-top:20px">Pick your next move</h2>' +
      '<div class="chips" id="act-chips">' +
        ACTIONS.map(function (a) { return '<button class="chip" data-a="' + a.id + '">' + S.esc(a.label) + '</button>'; }).join('') +
      '</div>' +
      '<button class="btn btn-good btn-block" id="to-done" disabled>Finish</button>' +
      '<button class="escape" id="skip-write">Finish without writing</button>';

    var b = document.getElementById('q-belief'), c = document.getElementById('q-cost');
    var done = document.getElementById('to-done');
    function check() {
      done.disabled = !(b.value.trim().length >= 3 && c.value.trim().length >= 3 && session.action);
    }
    b.addEventListener('input', check); c.addEventListener('input', check);
    document.getElementById('act-chips').addEventListener('click', function (e) {
      var btn = e.target.closest('.chip');
      if (!btn) return;
      Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
      btn.classList.add('on');
      session.action = btn.dataset.a;
      check();
    });
    done.addEventListener('click', function () {
      session.belief = b.value.trim(); session.cost = c.value.trim();
      finish();
    });
    document.getElementById('skip-write').addEventListener('click', finish);
  }

  /* ---------- stage 5: log, pay, close ---------- */
  function finish() {
    var drop = session.post == null ? 0 : session.pre - session.post;
    session.completed = true;

    var counts = S.counts();
    var paid = counts.calmSessions < AM.xp.CAPS.calmSessionsPerDay;
    if (paid) {
      counts.calmSessions += 1;
      AM.xp.award('sosComplete');
      if (drop >= 3) AM.xp.award('sosBigDrop');
    }

    var act = ACTIONS.filter(function (a) { return a.id === session.action; })[0];
    if (act && act.cooldown) {
      S.state.cooldownUntil = Date.now() + act.cooldown * 60000;
    }

    S.state.angerLog.unshift({
      ts: session.ts, pre: session.pre, post: session.post, trigger: session.trigger,
      belief: session.belief, cost: session.cost, action: session.action, completed: true
    });
    if (S.state.angerLog.length > 300) S.state.angerLog.length = 300;
    S.save();

    var pre = session.pre, post = session.post;
    inner().innerHTML =
      '<div class="sos-step">COMPLETE</div>' +
      '<div class="delta-big ' + (drop > 0 ? 'xp-up' : '') + '">' + pre + ' &rarr; ' + post + '</div>' +
      '<h2>' + (drop >= 3 ? 'That is a real drop.' : drop > 0 ? 'It moved. Take it.' : 'It did not move — but you did not act on it either.') + '</h2>' +
      '<p>' + S.esc(drop > 0 ? AM.roast.calmWin() : 'Stay out of the conversation that started this. Run it again in ten minutes if it climbs.') + '</p>' +
      (paid ? '' : '<p class="small muted">Daily cap reached — this one is logged but pays no XP. Three paid sessions a day, so the reward cannot be farmed.</p>') +
      '<button class="btn btn-ink btn-block" id="sos-close">Close</button>';
    document.getElementById('sos-close').addEventListener('click', close);
  }

  /* ---------- analytics for the Anger tab ---------- */
  function stats() {
    var log = S.state.angerLog;
    var done = log.filter(function (e) { return e.completed && e.post != null; });
    var drops = done.map(function (e) { return e.pre - e.post; });
    var avg = drops.length ? drops.reduce(function (a, b) { return a + b; }, 0) / drops.length : 0;
    var wins = done.filter(function (e) { return e.pre - e.post >= 3; }).length;
    return {
      total: log.length,
      completed: done.length,
      abandoned: log.filter(function (e) { return !e.completed; }).length,
      avgDrop: avg,
      winRate: done.length ? wins / done.length : 0
    };
  }

  function triggerRanking() {
    var map = {};
    S.state.angerLog.forEach(function (e) {
      var k = e.trigger || 'Unrecorded';
      if (!map[k]) map[k] = { name: k, count: 0, sum: 0 };
      map[k].count++; map[k].sum += e.pre;
    });
    return Object.keys(map).map(function (k) {
      return { name: k, count: map[k].count, avg: map[k].sum / map[k].count };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  function hourHistogram() {
    var h = new Array(24).fill(0);
    S.state.angerLog.forEach(function (e) { h[new Date(e.ts).getHours()]++; });
    return h;
  }

  /* ---------- Anger tab render ---------- */
  function render() {
    var st = stats();
    document.getElementById('anger-stats').innerHTML =
      AM.ui.tile(st.completed, 'sessions') +
      AM.ui.tile(st.avgDrop.toFixed(1), 'avg drop') +
      AM.ui.tile(Math.round(st.winRate * 100) + '%', 'drops of 3+') +
      AM.ui.tile(st.abandoned, 'walked out', st.abandoned > 0);

    var tr = triggerRanking();
    var top = tr.length ? tr[0].count : 1;
    document.getElementById('anger-triggers').innerHTML = tr.length
      ? tr.slice(0, 6).map(function (t) {
          return '<div class="row"><div class="row-main">' +
            '<div class="row-title">' + S.esc(t.name) + '</div>' +
            '<div class="meter-bar" style="--pc:var(--alarm);margin-top:6px"><i style="width:' +
              Math.round(t.count / top * 100) + '%"></i></div>' +
            '<div class="row-sub">' + t.count + ' episode' + (t.count > 1 ? 's' : '') +
            ' · avg intensity ' + t.avg.toFixed(1) + '</div></div></div>';
        }).join('')
      : AM.ui.emptyState('Nothing logged yet. Run the procedure once and your pattern appears here.');

    var h = hourHistogram(), max = Math.max.apply(null, h) || 1;
    document.getElementById('anger-hours').innerHTML =
      '<div class="hours">' + h.map(function (v, i) {
        return '<i class="' + (v === max && v > 0 ? 'hot' : '') + '" style="height:' +
          Math.max(2, v / max * 100) + '%" title="' + S.pad(i) + ':00 — ' + v +
          ' episode' + (v === 1 ? '' : 's') + '"></i>';
      }).join('') + '</div>' +
      '<div class="hours-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>';

    document.getElementById('anger-log').innerHTML = S.state.angerLog.length
      ? S.state.angerLog.slice(0, 10).map(function (e) {
          var tag = e.completed
            ? '<span class="tag ' + (e.pre - e.post >= 3 ? 'tag-good' : '') + '">' + e.pre + ' → ' + e.post + '</span>'
            : '<span class="tag tag-bad">left at ' + e.pre + '</span>';
          return '<div class="row"><span class="row-time">' +
            new Date(e.ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) +
            '</span><div class="row-main"><div class="row-title">' + tag + ' ' +
            S.esc(e.trigger || '') + '</div>' +
            (e.belief ? '<div class="row-sub" style="font-family:var(--sans);font-size:12.5px">' +
              S.esc(e.belief) + '</div>' : '') +
            '</div><span class="row-sub">' +
            new Date(e.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
            '</span></div>';
        }).join('')
      : AM.ui.emptyState('No sessions yet.');
  }

  AM.anger = {
    open: open, close: close, render: render,
    stats: stats, triggerRanking: triggerRanking, hourHistogram: hourHistogram,
    isOpen: function () { return !!session; },
    LOCK_SECONDS: LOCK_SECONDS
  };
})(window.AM);
