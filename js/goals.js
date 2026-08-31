/* goals.js — commitment. A goal needs a reason, tasks need dates and weight,
   and a miss costs XP and the streak, with the reason shown back to you. */
(function (AM) {
  'use strict';
  var S = AM.store;

  var WEIGHTS = { 1: 'Small', 3: 'Real', 5: 'Heavy' };
  var selectedId = null;
  var filter = 'active';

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
    AM.ui.toast('win', 'TASK CLOSED', AM.roast.praise());
    if (g.tasks.length && g.tasks.every(function (x) { return x.done; })) {
      AM.ui.toast('win', 'GOAL READY', 'Every task under "' + g.title + '" is closed. Go finish the goal.');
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
    AM.ui.toast('win', 'GOAL COMPLETED', '"' + g.title + '" is done. That is the one that counts.');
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

  /* ---------- render: a list on the left, the selected goal on the right ---------- */
  function visible() {
    return goals().filter(function (g) {
      var closed = g.archived || g.completedAt;
      return filter === 'archive' ? closed : !closed;
    });
  }

  function ensureSelection() {
    var list = visible();
    if (!list.length) { selectedId = null; return; }
    if (!list.some(function (g) { return g.id === selectedId; })) selectedId = list[0].id;
  }

  function render() {
    ensureSelection();
    renderList();
    renderDetail();
  }

  function renderList() {
    var list = visible();
    document.getElementById('goal-list').className = 'glist';
    document.getElementById('goal-list').innerHTML = list.length
      ? list.map(function (g) {
          var p = progress(g);
          var left = S.daysBetween(S.today(), g.deadline);
          var late = left < 0 && !g.completedAt && !g.archived;
          return '<button class="gitem' + (g.id === selectedId ? ' is-on' : '') + '" data-goal="' + g.id + '">' +
            '<div class="gitem-title">' + S.esc(g.title) + '</div>' +
            '<div class="gitem-meta"><span class="gitem-bar"><i style="width:' + Math.round(p * 100) + '%"></i></span>' +
            '<span class="gitem-pct">' + Math.round(p * 100) + '%</span></div>' +
            '<div class="gitem-due' + (late ? ' late' : '') + '">' +
              (g.completedAt ? 'completed ' + S.dayKey(new Date(g.completedAt))
                : g.archived ? 'abandoned'
                : late ? Math.abs(left) + 'd overdue'
                : left === 0 ? 'due today' : left + 'd left') +
            '</div></button>';
        }).join('')
      : AM.ui.emptyState(filter === 'archive'
          ? 'Nothing archived yet.'
          : 'No goals. The app cannot push you toward nothing — write one.');
  }

  function renderDetail() {
    var host = document.getElementById('goal-detail');
    var g = goals().filter(function (x) { return x.id === selectedId; })[0];
    if (!g) {
      host.innerHTML = AM.ui.emptyState('Pick a goal on the left, or create one.');
      return;
    }

    var p = progress(g);
    var left = S.daysBetween(S.today(), g.deadline);
    var late = left < 0 && !g.completedAt && !g.archived;
    var doneCount = g.tasks.filter(function (t) { return t.done; }).length;
    var missedCount = g.tasks.filter(function (t) { return t.missed; }).length;
    var allDone = g.tasks.length && g.tasks.every(function (t) { return t.done; });
    var open = !g.archived && !g.completedAt;

    var tasks = g.tasks.slice().sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
    });

    host.innerHTML =
      '<div class="gd-head">' +
        '<h2 class="gd-title">' + S.esc(g.title) + '</h2>' +
        '<div class="gd-why">' + S.esc(g.why) + '</div>' +
        '<div class="meter-bar" style="--pc:var(--disc)"><i style="width:' + Math.round(p * 100) + '%"></i></div>' +
        '<div class="gd-stats">' +
          gstat(Math.round(p * 100) + '%', 'by weight') +
          gstat(doneCount + '/' + g.tasks.length, 'tasks') +
          gstat(missedCount, 'missed') +
          gstat('<span class="' + (late ? 'gd-late' : '') + '">' +
            (g.completedAt ? 'done' : late ? Math.abs(left) + 'd late' : left + 'd') + '</span>',
            g.completedAt ? 'status' : 'to deadline') +
        '</div>' +
        (open ? '<div class="gd-actions">' +
          '<button class="btn btn-ink btn-sm" data-act="add-task">Add task</button>' +
          (allDone ? '<button class="btn btn-good btn-sm" data-act="finish">Complete goal</button>' : '') +
          '<button class="btn btn-quiet btn-sm" data-act="abandon">Abandon</button>' +
        '</div>' : '') +
      '</div>' +
      (tasks.length
        ? tasks.map(function (t) {
            var overdue = !t.done && !t.missed && t.due < S.today();
            return '<div class="row' + (t.done ? ' is-done' : '') + '">' +
              '<div class="row-main"><div class="row-title">' + S.esc(t.title) + '</div>' +
              '<div class="row-sub">' + t.due + ' · ' + WEIGHTS[t.weight] +
              (t.missed ? ' · <span class="down">missed</span>' : overdue ? ' · <span class="down">overdue</span>' : '') +
              '</div></div><div class="row-actions">' +
              (open && !t.done && !t.missed
                ? '<button class="btn btn-good btn-sm" data-act="task-done" data-t="' + t.id + '">Done</button>' : '') +
              (open && !t.done
                ? '<button class="ibtn" data-act="task-del" data-t="' + t.id + '" aria-label="Delete">&times;</button>' : '') +
              '</div></div>';
          }).join('')
        : AM.ui.emptyState('No tasks yet. A goal with no tasks is a slogan.'));
  }

  function gstat(v, l) {
    return '<div class="gd-stat"><b>' + v + '</b><span>' + l + '</span></div>';
  }

  /* ---------- drawers ---------- */
  function openNewGoal() {
    AM.ui.drawer.open({
      title: 'New goal',
      html:
        AM.ui.field('The goal', '<input type="text" id="g-title" maxlength="90" placeholder="Ship the app">') +
        AM.ui.field('Why does this matter', '<textarea id="g-why" rows="3" maxlength="240" placeholder="Because I am done starting things I never finish."></textarea>',
          'Required. You will be shown this every time you miss a task under it.') +
        AM.ui.field('Deadline', '<input type="date" id="g-deadline" value="' + S.shiftKey(S.today(), 30) + '">') +
        '<button class="btn btn-ink btn-block" id="g-save" style="margin-top:6px">Create goal</button>',
      onMount: function (body) {
        body.querySelector('#g-save').addEventListener('click', function () {
          var err = addGoal(body.querySelector('#g-title').value,
                            body.querySelector('#g-why').value,
                            body.querySelector('#g-deadline').value);
          AM.ui.drawer.error(err);
          if (!err) { selectedId = goals()[0].id; filter = 'active'; syncFilter(); AM.ui.drawer.close(); render(); AM.app.refresh(); }
        });
      }
    });
  }

  function openNewTask(goalId) {
    AM.ui.drawer.open({
      title: 'New task',
      html:
        AM.ui.field('What exactly gets done', '<input type="text" id="t-title" maxlength="90" placeholder="Write the first draft">') +
        AM.ui.field('Due', '<input type="date" id="t-due" value="' + S.today() + '">') +
        AM.ui.field('Weight',
          '<div class="chips" id="t-weight">' +
            '<button class="chip" data-w="1">Small ×1</button>' +
            '<button class="chip on" data-w="3">Real ×3</button>' +
            '<button class="chip" data-w="5">Heavy ×5</button>' +
          '</div>', 'Weight scales both the reward and the penalty.') +
        '<button class="btn btn-ink btn-block" id="t-save" style="margin-top:6px">Add task</button>',
      onMount: function (body) {
        var weight = 3;
        body.querySelector('#t-weight').addEventListener('click', function (e) {
          var c = e.target.closest('.chip'); if (!c) return;
          Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
          c.classList.add('on'); weight = +c.dataset.w;
        });
        body.querySelector('#t-save').addEventListener('click', function () {
          var err = addTask(goalId, body.querySelector('#t-title').value,
                            body.querySelector('#t-due').value, weight);
          AM.ui.drawer.error(err);
          if (!err) { AM.ui.drawer.close(); render(); AM.app.refresh(); }
        });
      }
    });
  }

  function syncFilter() {
    Array.prototype.forEach.call(document.querySelectorAll('#goal-filter .seg-b'), function (b) {
      b.classList.toggle('is-on', b.dataset.f === filter);
    });
  }

  function init() {
    document.getElementById('new-goal').addEventListener('click', openNewGoal);

    document.getElementById('goal-filter').addEventListener('click', function (e) {
      var b = e.target.closest('.seg-b'); if (!b) return;
      filter = b.dataset.f; selectedId = null; syncFilter(); render();
    });

    document.getElementById('goal-list').addEventListener('click', function (e) {
      var b = e.target.closest('.gitem'); if (!b) return;
      selectedId = b.dataset.goal; render();
    });

    document.getElementById('goal-detail').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var act = b.dataset.act, err = null;
      if (act === 'add-task') return openNewTask(selectedId);
      if (act === 'task-done') err = completeTask(selectedId, b.dataset.t);
      if (act === 'task-del') err = removeTask(selectedId, b.dataset.t);
      if (act === 'finish') completeGoal(selectedId);
      if (act === 'abandon') {
        return AM.ui.confirm('Abandon this goal?',
          'It moves to the archive as unfinished. Nothing is deleted.', 'Abandon')
          .then(function (yes) { if (yes) { archiveGoal(selectedId); selectedId = null; render(); AM.app.refresh(); } });
      }
      if (err) AM.ui.toast('info', 'Refused', err);
      render(); AM.app.refresh();
    });
  }

  AM.goals = {
    init: init, render: render,
    addGoal: addGoal, addTask: addTask, completeTask: completeTask, removeTask: removeTask,
    completeGoal: completeGoal, archiveGoal: archiveGoal,
    progress: progress, dueOn: dueOn, allTasks: allTasks, active: active,
    settleDay: settleDay, settleGoalDeadlines: settleGoalDeadlines,
    select: function (id) { selectedId = id; filter = 'active'; syncFilter(); },
    WEIGHTS: WEIGHTS
  };
})(window.AM);
