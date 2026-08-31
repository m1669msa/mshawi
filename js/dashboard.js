/* dashboard.js — the Now view: one hero that answers "what am I supposed to be doing",
   with progress, the rest of the day, and the record beside it. */
(function (AM) {
  'use strict';
  var S = AM.store;

  /* ---------- hero ---------- */
  function hero() {
    var t = S.today();
    var blocks = AM.schedule.sorted(S.day(t).blocks);
    var cur = AM.schedule.currentBlock(t);
    var nxt = AM.schedule.nextBlock(t);
    var m = S.nowMin();
    var cool = S.state.cooldownUntil && S.state.cooldownUntil > Date.now();

    var body, foot = '';

    if (cur && !cur.done) {
      var s = S.toMin(cur.start), e = S.toMin(cur.end);
      var secs = e * 60 - (m * 60 + new Date().getSeconds());
      body =
        '<div class="hero-eyebrow live"><span>On the clock</span></div>' +
        '<div class="hero-title">' + S.esc(cur.title) + '</div>' +
        '<div class="hero-sub">' + cur.start + ' – ' + cur.end + ' · ' + S.fmtDur(e - s) + '</div>' +
        '<div class="hero-count">' + S.fmtCountdown(secs) + ' <small>left</small></div>' +
        '<div class="track"><i style="width:' + Math.round((m - s) / (e - s) * 100) + '%"></i></div>';
      foot = '<button class="btn btn-good" data-act="close-block">Mark it done</button>';
    } else if (cur && cur.done) {
      body =
        '<div class="hero-eyebrow done"><span>Closed</span></div>' +
        '<div class="hero-title">' + S.esc(cur.title) + '</div>' +
        '<div class="hero-sub">' + cur.start + ' – ' + cur.end + '</div>' +
        '<p class="hero-body">Done inside its window. Nothing owed until the next block.</p>';
    } else if (!blocks.length) {
      body =
        '<div class="hero-eyebrow idle"><span>No plan today</span></div>' +
        '<div class="hero-title">The day is unclaimed</div>' +
        '<p class="hero-body">Every hour you do not assign is an hour something trivial will take. ' +
          'Build the day before it builds itself.</p>';
      foot = '<button class="btn btn-ink" data-goto="schedule">Build the day</button>';
    } else if (nxt) {
      body =
        '<div class="hero-eyebrow idle"><span>Unplanned right now</span></div>' +
        '<div class="hero-title">Nothing is scheduled</div>' +
        '<div class="hero-count">' + S.fmtDur(S.toMin(nxt.start) - m) + ' <small>until the next block</small></div>' +
        '<p class="hero-body">This gap is not rest — it is unaccounted for. Fill it or start the next block early.</p>';
      foot = '<button class="btn btn-quiet" data-goto="schedule">Open the day</button>';
    } else {
      var st = AM.schedule.dayStats(blocks);
      body =
        '<div class="hero-eyebrow ' + (st.rate >= 0.8 ? 'done' : 'idle') + '"><span>Day finished</span></div>' +
        '<div class="hero-title">' + st.done + ' of ' + st.total + ' blocks closed</div>' +
        '<div class="hero-count">' + Math.round(st.rate * 100) + '%<small> of the strict plan held</small></div>' +
        '<p class="hero-body">' + (st.rate >= 0.8
          ? 'The day is settled tonight and your TIME streak survives.'
          : 'Below 80%. The streak breaks when this day settles.') + '</p>';
    }

    if (nxt && cur) {
      foot += '<span class="hero-next">Up next · <b>' + S.esc(nxt.title) + '</b> at ' + nxt.start + '</span>';
    }
    if (cool) {
      foot += '<span class="hero-next" style="color:var(--alarm)">Silence held · <b class="num">' +
        S.fmtCountdown((S.state.cooldownUntil - Date.now()) / 1000) + '</b></span>';
    }

    var cls = cur && !cur.done ? 'is-live' : (!blocks.length || (!cur && nxt)) ? 'is-idle' : '';
    return '<div class="hero ' + cls + '">' + body +
      (foot ? '<div class="hero-foot">' + foot + '</div>' : '') + '</div>';
  }

  /* ---------- pillars ---------- */
  function pillars() {
    return AM.xp.PILLARS.map(function (p) {
      var d = S.state.pillars[p], meta = AM.xp.META[p];
      var lvl = AM.xp.levelFor(d.xp);
      return '<div class="meter" style="--pc:' + meta.color + '">' +
        '<div class="meter-top"><span class="meter-name">' + meta.name + '</span>' +
        '<span class="meter-lvl">LVL ' + lvl + '</span></div>' +
        '<div class="meter-rank">' + AM.xp.rankFor(p, lvl) + '</div>' +
        '<div class="meter-bar"><i style="width:' + Math.round(AM.xp.levelProgress(d.xp) * 100) + '%"></i></div>' +
        '<div class="meter-foot"><span>' + d.xp + ' xp</span>' +
        '<span class="' + (d.streak >= 3 ? 'flame' : '') + '">' +
          (d.streak ? d.streak + 'd streak' : 'no streak') + '</span>' +
        '<span>' + d.bank + ' bank</span></div></div>';
    }).join('');
  }

  /* ---------- rest of today ---------- */
  function agenda() {
    var t = S.today(), m = S.nowMin();
    var rest = AM.schedule.sorted(S.day(t).blocks).filter(function (b) {
      return S.toMin(b.end) > m;
    });
    if (!rest.length) {
      return AM.ui.emptyState(S.day(t).blocks.length
        ? 'Every block on today is behind you.'
        : 'Nothing planned for today.');
    }
    return rest.slice(0, 6).map(function (b) {
      var live = m >= S.toMin(b.start) && m < S.toMin(b.end);
      return '<div class="row' + (b.done ? ' is-done' : '') + '">' +
        '<span class="row-time">' + b.start + '</span>' +
        '<div class="row-main"><div class="row-title">' + S.esc(b.title) + '</div>' +
        '<div class="row-sub">' + S.fmtDur(S.toMin(b.end) - S.toMin(b.start)) +
          (b.strict ? ' · strict' : '') + '</div></div>' +
        '<div class="row-actions">' +
          (b.done ? '<span class="tag tag-good">Done</span>'
                  : live ? '<button class="btn btn-good btn-sm" data-act="close-block">Done</button>'
                  : '<span class="tag">' + S.fmtDur(S.toMin(b.start) - m) + '</span>') +
        '</div></div>';
    }).join('') + (rest.length > 6 ? '<p class="ph-note" style="margin-top:10px">+' +
      (rest.length - 6) + ' more today</p>' : '');
  }

  /* ---------- due today ---------- */
  function due() {
    var list = AM.goals.dueOn(S.today());
    if (!list.length) {
      return AM.ui.emptyState(AM.goals.active().length
        ? 'Nothing due today.'
        : 'No goals yet. That is where commitment gets teeth.');
    }
    return list.map(function (p) {
      return '<div class="row"><div class="row-main">' +
        '<div class="row-title">' + S.esc(p.task.title) + '</div>' +
        '<div class="row-sub">' + S.esc(p.goal.title) + ' · ' + AM.goals.WEIGHTS[p.task.weight] + '</div></div>' +
        '<div class="row-actions"><button class="btn btn-good btn-sm" data-act="task-done" data-g="' +
        p.goal.id + '" data-t="' + p.task.id + '">Done</button></div></div>';
    }).join('');
  }

  /* ---------- streaks ---------- */
  function streaks() {
    var t = S.today();
    return AM.xp.PILLARS.map(function (p) {
      var meta = AM.xp.META[p], marks = S.state.marks[p], d = S.state.pillars[p];
      var dots = '';
      for (var i = 29; i >= 0; i--) {
        var k = S.shiftKey(t, -i), v = marks[k];
        dots += '<i class="' + (v === true ? 'on' : v === false ? 'off' : '') + '" title="' + k + '"></i>';
      }
      return '<div class="dotrow" style="--dc:' + meta.color + '">' +
        '<div class="dotrow-top"><span class="dotrow-name">' + meta.name + '</span>' +
        '<span class="dotrow-meta">' + d.streak + 'd · best ' + d.bestStreak + 'd</span></div>' +
        '<div class="dots">' + dots + '</div></div>';
    }).join('');
  }

  /* ---------- record ---------- */
  function feed() {
    var ev = S.state.events.slice(0, 18);
    if (!ev.length) return AM.ui.emptyState('Nothing yet. Do something and it lands here.');
    return ev.map(function (e) {
      var xp = e.xp
        ? '<span class="feed-xp ' + (e.xp > 0 ? 'up' : 'down') + '">' + (e.xp > 0 ? '+' : '') + e.xp + '</span>'
        : '<span class="feed-xp"></span>';
      return '<div class="feed-row"><span class="feed-ts">' +
        new Date(e.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) +
        '</span><span class="feed-txt">' + S.esc(e.text) + '</span>' + xp + '</div>';
    }).join('');
  }

  function render() {
    document.getElementById('now-hero').innerHTML = hero();
    document.getElementById('now-pillars').innerHTML = pillars();
    document.getElementById('now-agenda').innerHTML = agenda();
    document.getElementById('now-due').innerHTML = due();
    document.getElementById('now-streaks').innerHTML = streaks();
    document.getElementById('now-feed').innerHTML = feed();
  }

  /* Only the hero ticks every second; the rest of the view is rebuilt on real changes. */
  function tickHero() {
    document.getElementById('now-hero').innerHTML = hero();
  }

  function closeCurrentBlock() {
    var cur = AM.schedule.currentBlock(S.today());
    if (!cur) return;
    var err = AM.schedule.markDone(S.today(), cur.id);
    if (err) AM.ui.toast('info', 'Refused', err);
    AM.app.refresh();
  }

  function init() {
    document.getElementById('view-now').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.goto) return AM.app.show(b.dataset.goto);
      if (b.dataset.act === 'close-block') return closeCurrentBlock();
      if (b.dataset.act === 'task-done') {
        var err = AM.goals.completeTask(b.dataset.g, b.dataset.t);
        if (err) AM.ui.toast('info', 'Refused', err);
        AM.app.refresh();
      }
    });
  }

  AM.dashboard = { init: init, render: render, tickHero: tickHero };
})(window.AM);
