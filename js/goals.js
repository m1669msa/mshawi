/* goals.js — commitment. A goal needs a reason, tasks need dates and weight,
   and a miss costs XP and the streak, with the reason shown back to you. */
(function (AM) {
  'use strict';
  var S = AM.store;

  var WEIGHTS = { 1: 'Small', 3: 'Real', 5: 'Heavy' };

  function goals() { return S.state.goals; }
  function active() { return goals().filter(function (g) { return !g.archived && !g.completedAt; }); }
  function allTasks() {
    return goals().reduce(function (acc, g) {
      g.tasks.forEach(function (t) { acc.push({ goal: g, task: t }); });
      return acc;
    }, []);
  }

  function addGoal(title, why, deadline) {
    if (!title.trim()) return 'Name the goal.';
    if (why.trim().length < 5) return 'Write why it matters. If you cannot, you do not want it.';
    if (!deadline) return 'A goal without a deadline is a daydream. Set a date.';
    if (deadline < S.today()) return 'Pick a deadline in the future.';
    goals().unshift({
      id: S.uid(), title: title.trim(), why: why.trim(), deadline: deadline,
      createdAt: Date.now(), archived: false, completedAt: null, settled: false, tasks: []
    });
    S.save();
    S.logEvent('info', 'discipline', 'New goal: ' + title.trim(), 0);
    return null;
  }

  function addTask(goalId, title, due, weight) {
    var g = goals().filter(function (x) { return x.id === goalId; })[0];
    if (!g) return 'Goal not found.';
    if (!title.trim()) return 'Name the task.';
    if (!due) return 'Every task gets a date. That is the point.';
    if (due < S.today()) return 'You cannot schedule something into the past.';
    g.tasks.push({
      id: S.uid(), title: title.trim(), due: due, weight: +weight || 1,
      done: false, doneAt: null, missed: false, settled: false
    });
    S.save();
    return null;
  }

  function completeTask(goalId, taskId) {
    var g = goals().filter(function (x) { return x.id === goalId; })[0];
    if (!g) return 'Goal not found.';
    var t = g.tasks.filter(function (x) { return x.id === taskId; })[0];
    if (!t || t.done) return null;
    if (t.missed) return 'That one is already marked missed. It does not get to count now.';
    t.done = true; t.doneAt = Date.now(); t.settled = true;
    AM.xp.award('taskDone', t.weight, 'Task done: ' + t.title);
    S.save();
    AM.app.toast('win', 'TASK CLOSED', AM.roast.praise());
    if (g.tasks.length && g.tasks.every(function (x) { return x.done; })) {
      AM.app.toast('win', 'GOAL READY', 'Every task under "' + g.title + '" is closed. Go finish the goal.');
    }
    return null;
  }

  function removeTask(goalId, taskId) {
    var g = goals().filter(function (x) { return x.id === goalId; })[0];
    if (!g) return;
    var t = g.tasks.filter(function (x) { return x.id === taskId; })[0];
    if (t && t.due <= S.today() && !t.done && S.state.settings.strict) {
      return 'Strict mode: you cannot delete a task that is already due. Do it or wear the miss.';
    }
    g.tasks = g.tasks.filter(function (x) { return x.id !== taskId; });
    S.save();
    return null;
  }

  function completeGoal(goalId) {
    var g = goals().filter(function (x) { return x.id === goalId; })[0];
    if (!g || g.completedAt) return;
    g.completedAt = Date.now(); g.settled = true;
    AM.xp.award('goalDone', 1, 'GOAL COMPLETED: ' + g.title);
    S.save();
    AM.app.toast('win', 'GOAL COMPLETED', '"' + g.title + '" is done. That is the one that counts.');
  }

  function archiveGoal(goalId) {
    var g = goals().filter(function (x) { return x.id === goalId; })[0];
    if (!g) return;
    g.archived = true; g.settled = true;
    S.save();
  }

  function progress(g) {
    var total = g.tasks.reduce(function (s, t) { return s + t.weight; }, 0);
    if (!total) return 0;
    var done = g.tasks.filter(function (t) { return t.done; }).reduce(function (s, t) { return s + t.weight; }, 0);
    return done / total;
  }

  function dueOn(dayK) {
    return allTasks().filter(function (p) {
      return !p.goal.archived && !p.goal.completedAt && p.task.due === dayK && !p.task.done && !p.task.missed;
    });
  }

  /* ---------- settlement ---------- */
  function settleDay(dayK) {
    var due = allTasks().filter(function (p) { return p.task.due === dayK; });
    var missed = 0;

    allTasks().forEach(function (p) {
      var t = p.task;
      if (t.settled || t.done) return;
      if (t.due > dayK) return;
      t.missed = true; t.settled = true;
      AM.xp.grant('discipline', AM.xp.RULES.taskMissed.xp * t.weight, 'Missed task: ' + t.title);
      if (t.due === dayK) missed++;
      S.logEvent('roast', 'discipline', 'Why it mattered: "' + p.goal.why + '"', 0);
    });

    if (due.length) AM.xp.markDay('discipline', dayK, missed === 0);
    return missed;
  }

  /* Blown goal deadlines — the biggest single penalty in the app. */
  function settleGoalDeadlines() {
    var t = S.today(), hit = [];
    goals().forEach(function (g) {
      if (g.archived || g.completedAt || g.settled) return;
      if (g.deadline < t) {
        g.settled = true;
        AM.xp.penalize('goalBlown', 1, 'Deadline blown: ' + g.title);
        hit.push(g);
      }
    });
    return hit;
  }

  /* ---------- render ---------- */
  function render() {
    var list = goals().filter(function (g) { return !g.archived && !g.completedAt; });
    document.getElementById('goal-list').innerHTML = list.length
      ? list.map(card).join('')
      : '<div class="card"><div class="empty">No goals yet. Write one above — the app cannot push you toward nothing.</div></div>';

    var arch = goals().filter(function (g) { return g.archived || g.completedAt; });
    document.getElementById('goal-archive-card').hidden = !arch.length;
    document.getElementById('goal-archive').innerHTML = arch.map(function (g) {
      return '<div class="item ' + (g.completedAt ? 'done' : '') + '"><div class="item-main">' +
        '<div class="item-title">' + S.esc(g.title) + '</div><div class="item-sub">' +
        (g.completedAt ? 'completed ' + new Date(g.completedAt).toLocaleDateString() : 'abandoned') +
        '</div></div></div>';
    }).join('');
  }

  function card(g) {
    var p = progress(g);
    var daysLeft = S.daysBetween(S.today(), g.deadline);
    var late = daysLeft < 0;
    var tasks = g.tasks.slice().sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
    var allDone = g.tasks.length && g.tasks.every(function (t) { return t.done; });

    return '<div class="goal-card" data-goal="' + g.id + '">' +
      '<div class="row-between"><h2 style="font-size:19px">' + S.esc(g.title) + '</h2>' +
      '<span class="' + (late ? 'overdue' : 'muted') + ' small mono">' +
        (late ? Math.abs(daysLeft) + 'd OVERDUE' : daysLeft === 0 ? 'DUE TODAY' : daysLeft + 'd left') +
      '</span></div>' +
      '<div class="goal-why">' + S.esc(g.why) + '</div>' +
      '<div class="bar" style="--pc:var(--disc)"><i style="width:' + Math.round(p * 100) + '%"></i></div>' +
      '<div class="pillar-foot"><span>' + Math.round(p * 100) + '% by weight</span><span>deadline ' + g.deadline + '</span></div>' +

      '<div style="margin-top:12px">' + (tasks.length
        ? tasks.map(function (t) {
            var od = !t.done && !t.missed && t.due < S.today();
            return '<div class="item ' + (t.done ? 'done' : '') + (t.missed ? ' missed' : '') + '">' +
              '<div class="item-main"><div class="item-title">' + S.esc(t.title) + '</div>' +
              '<div class="item-sub' + (od ? ' overdue' : '') + '">' + t.due + ' · ' + WEIGHTS[t.weight] +
              (t.missed ? ' · MISSED' : '') + '</div></div><div class="item-actions">' +
              (!t.done && !t.missed ? '<button class="btn btn-good btn-sm" data-act="task-done" data-g="' + g.id + '" data-t="' + t.id + '">Done</button>' : '') +
              (!t.done ? '<button class="btn btn-ghost btn-sm" data-act="task-del" data-g="' + g.id + '" data-t="' + t.id + '">&times;</button>' : '') +
              '</div></div>';
          }).join('')
        : '<div class="empty">No tasks. A goal with no tasks is a slogan.</div>') +
      '</div>' +

      '<div class="form-grid" style="margin-top:10px">' +
        '<label class="wide">New task<input type="text" class="t-title" placeholder="What exactly gets done" maxlength="90"></label>' +
        '<label>Due<input type="date" class="t-due" value="' + S.today() + '"></label>' +
        '<label>Weight<select class="t-weight"><option value="1">Small</option><option value="3" selected>Real</option><option value="5">Heavy</option></select></label>' +
      '</div>' +
      '<div class="rowgap wrap">' +
        '<button class="btn btn-primary btn-sm" data-act="task-add" data-g="' + g.id + '">Add task</button>' +
        (allDone ? '<button class="btn btn-good btn-sm" data-act="goal-done" data-g="' + g.id + '">Complete goal</button>' : '') +
        '<button class="btn btn-ghost btn-sm" data-act="goal-drop" data-g="' + g.id + '">Abandon</button>' +
      '</div></div>';
  }

  function init() {
    document.getElementById('goal-deadline').value = S.shiftKey(S.today(), 30);

    document.getElementById('goal-add').addEventListener('click', function () {
      var err = addGoal(
        document.getElementById('goal-title').value,
        document.getElementById('goal-why').value,
        document.getElementById('goal-deadline').value
      );
      var e = document.getElementById('goal-err');
      e.hidden = !err; e.textContent = err || '';
      if (!err) {
        document.getElementById('goal-title').value = '';
        document.getElementById('goal-why').value = '';
        render(); AM.app.refresh();
      }
    });

    document.getElementById('goal-list').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      var act = b.dataset.act, gid = b.dataset.g, err = null;

      if (act === 'task-add') {
        var card = b.closest('.goal-card');
        err = addTask(gid, card.querySelector('.t-title').value,
          card.querySelector('.t-due').value, card.querySelector('.t-weight').value);
      }
      if (act === 'task-done') err = completeTask(gid, b.dataset.t);
      if (act === 'task-del') err = removeTask(gid, b.dataset.t);
      if (act === 'goal-done') completeGoal(gid);
      if (act === 'goal-drop') {
        if (!confirm('Abandon this goal? It goes to the archive as unfinished.')) return;
        archiveGoal(gid);
      }
      if (err) AM.app.toast('info', 'REFUSED', err);
      render(); AM.app.refresh();
    });
  }

  AM.goals = {
    init: init, render: render,
    addGoal: addGoal, addTask: addTask, completeTask: completeTask, removeTask: removeTask,
    completeGoal: completeGoal, archiveGoal: archiveGoal,
    progress: progress, dueOn: dueOn, allTasks: allTasks, active: active,
    settleDay: settleDay, settleGoalDeadlines: settleGoalDeadlines,
    WEIGHTS: WEIGHTS
  };
})(window.AM);
