/* dashboard.js — the home view: where the three pillars, the current block and the record all meet. */
(function (AM) {
  'use strict';
  var S = AM.store;

  function pillarCards() {
    return AM.xp.PILLARS.map(function (p) {
      var d = S.state.pillars[p], m = AM.xp.META[p];
      var lvl = AM.xp.levelFor(d.xp);
      var prog = AM.xp.levelProgress(d.xp);
      return '<div class="pillar" style="--pc:' + m.color + '">' +
        '<div class="pillar-head"><span class="pillar-name">' + m.name + '</span>' +
        '<span class="pillar-lvl">LVL ' + lvl + '</span></div>' +
        '<div class="pillar-rank">' + AM.xp.rankFor(p, lvl) + '</div>' +
        '<div class="bar"><i style="width:' + Math.round(prog * 100) + '%"></i></div>' +
        '<div class="pillar-foot"><span>' + d.xp + ' xp</span>' +
        '<span class="' + (d.streak >= 3 ? 'streak-hot' : '') + '">' +
          (d.streak ? '🔥 ' + d.streak + 'd' : 'no streak') + '</span>' +
        '<span>' + d.bank + ' bank</span></div></div>';
    }).join('');
  }

  function nowPanel() {
    var cur = AM.schedule.currentBlock(S.today());
    var nxt = AM.schedule.nextBlock(S.today());
    var out = '';

    if (cur) {
      var s = S.toMin(cur.start), e = S.toMin(cur.end);
      var secsLeft = (e * 60) - (S.nowMin() * 60 + new Date().getSeconds());
      out += '<div class="now"><div class="now-label">' + (cur.done ? 'CLOSED' : 'ON THE CLOCK') + '</div>' +
        '<div class="now-title">' + S.esc(cur.title) + '</div>' +
        '<div class="now-time">' + cur.start + ' – ' + cur.end + '</div>' +
        '<div class="now-remain">' + (cur.done ? 'closed' : S.fmtCountdown(secsLeft) + ' left') + '</div>' +
        '<div class="bar" style="--pc:var(--time);margin-top:8px"><i style="width:' +
          Math.round((S.nowMin() - s) / (e - s) * 100) + '%"></i></div>' +
        (cur.done ? '' : '<button class="btn btn-good btn-sm" style="margin-top:12px" id="now-done">Mark it done</button>') +
        '</div>';
    } else {
      var blocks = S.day(S.today()).blocks;
      out += '<div class="now"><div class="now-label" style="color:var(--bad)">UNPLANNED TIME</div>' +
        '<div class="now-title">' + (blocks.length ? 'Nothing scheduled right now' : 'You have no plan today') + '</div>' +
        '<p class="small muted" style="margin:6px 0 0">' +
        (blocks.length ? 'This gap is not rest — it is unaccounted for. Put something in it or start the next block early.'
                       : 'Open the Schedule tab and build the day before it builds itself.') + '</p></div>';
    }

    if (nxt) {
      out += '<div class="next-line">UP NEXT · <b>' + S.esc(nxt.title) + '</b> at ' + nxt.start +
        ' (in ' + S.fmtDur(S.toMin(nxt.start) - S.nowMin()) + ')</div>';
    }

    var st = AM.schedule.dayStats(S.day(S.today()).blocks);
    if (st.total) {
      out += '<div class="next-line">Today: ' + st.done + '/' + st.total + ' closed · ' +
        '<span class="' + (st.unplannedMinutes > 60 ? 'overdue' : '') + '">' +
        S.fmtDur(st.unplannedMinutes) + ' unplanned</span></div>';
    }
    return out;
  }

  function duePanel() {
    var due = AM.goals.dueOn(S.today());
    if (!due.length) {
      var anyGoal = AM.goals.active().length;
      return '<div class="empty">' + (anyGoal
        ? 'Nothing due today. That is either a clear day or an empty plan — you know which.'
        : 'No goals yet. The Goals tab is where commitment gets teeth.') + '</div>';
    }
    return due.map(function (p) {
      return '<div class="item"><div class="item-main"><div class="item-title">' + S.esc(p.task.title) + '</div>' +
        '<div class="item-sub">' + S.esc(p.goal.title) + ' · ' + AM.goals.WEIGHTS[p.task.weight] + '</div></div>' +
        '<div class="item-actions"><button class="btn btn-good btn-sm" data-act="due-done" data-g="' +
        p.goal.id + '" data-t="' + p.task.id + '">Done</button></div></div>';
    }).join('');
  }

  function streakStrip() {
    var t = S.today();
    return AM.xp.PILLARS.map(function (p) {
      var m = AM.xp.META[p], marks = S.state.marks[p];
      var dots = '';
      for (var i = 29; i >= 0; i--) {
        var k = S.shiftKey(t, -i);
        var v = marks[k];
        dots += '<i class="' + (v === true ? 'on' : v === false ? 'off' : '') + '" title="' + k + '"></i>';
      }
      var d = S.state.pillars[p];
      return '<div style="--dc:' + m.color + '">' +
        '<div class="row-between"><span class="dotrow-name">' + m.name + '</span>' +
        '<span class="small muted mono">now ' + d.streak + 'd · best ' + d.bestStreak + 'd</span></div>' +
        '<div class="dots">' + dots + '</div></div>';
    }).join('');
  }

  function feed() {
    var ev = S.state.events.slice(0, 15);
    if (!ev.length) return '<div class="empty">Nothing yet. Do something and it lands here.</div>';
    return ev.map(function (e) {
      var d = new Date(e.ts);
      var xp = e.xp ? '<span class="feed-xp ' + (e.xp > 0 ? 'xp-up' : 'xp-down') + '">' +
        (e.xp > 0 ? '+' : '') + e.xp + '</span>' : '<span class="feed-xp"></span>';
      return '<div class="feed-row"><span class="feed-ts">' +
        d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) +
        '</span><span style="flex:1">' + S.esc(e.text) + '</span>' + xp + '</div>';
    }).join('');
  }

  function cooldown() {
    var until = S.state.cooldownUntil;
    var card = document.getElementById('home-cooldown-card');
    if (!until || until < Date.now()) { card.hidden = true; return; }
    card.hidden = false;
    document.getElementById('home-cooldown').innerHTML =
      S.fmtCountdown((until - Date.now()) / 1000) +
      '<p class="small muted" style="font-family:var(--font);font-weight:400">You committed to sending nothing until this hits zero. Hold it.</p>';
  }

  function render() {
    document.getElementById('pillar-cards').innerHTML = pillarCards();
    document.getElementById('home-now').innerHTML = nowPanel();
    document.getElementById('home-due').innerHTML = duePanel();
    document.getElementById('home-streaks').innerHTML = streakStrip();
    document.getElementById('home-feed').innerHTML = feed();
    cooldown();

    var nd = document.getElementById('now-done');
    if (nd) nd.addEventListener('click', function () {
      var cur = AM.schedule.currentBlock(S.today());
      if (!cur) return;
      var err = AM.schedule.markDone(S.today(), cur.id);
      if (err) AM.app.toast('info', 'REFUSED', err);
      AM.app.refresh();
    });
  }

  function init() {
    document.getElementById('home-due').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b || b.dataset.act !== 'due-done') return;
      var err = AM.goals.completeTask(b.dataset.g, b.dataset.t);
      if (err) AM.app.toast('info', 'REFUSED', err);
      AM.app.refresh();
    });
  }

  AM.dashboard = { init: init, render: render };
})(window.AM);
