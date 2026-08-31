/* schedule.js — the strict day. Blocks enforce themselves: a locked day cannot be rewritten,
   a block can only be closed inside its own window, and an untouched block is auto-missed. */
(function (AM) {
  'use strict';
  var S = AM.store;

  var CATS = {
    deep:   { label: 'Deep work', cls: '' },
    admin:  { label: 'Admin',     cls: '' },
    health: { label: 'Health',    cls: '' },
    social: { label: 'Social',    cls: '' },
    rest:   { label: 'Rest',      cls: '' },
    trash:  { label: 'Low value', cls: 'trash' }
  };

  var viewDay = S.today();
  var boundarySeen = {};   // "blockId:start" / "blockId:end" -> already announced

  function grace() { return Math.max(0, +S.state.settings.graceMinutes || 0); }
  function strictMode() { return !!S.state.settings.strict; }

  /* ---------- pure helpers (also exercised by tests.html) ---------- */
  function sorted(blocks) {
    return blocks.slice().sort(function (a, b) { return S.toMin(a.start) - S.toMin(b.start); });
  }

  function overlaps(blocks, start, end, ignoreId) {
    var s = S.toMin(start), e = S.toMin(end);
    return blocks.some(function (b) {
      if (b.id === ignoreId) return false;
      return s < S.toMin(b.end) && e > S.toMin(b.start);
    });
  }

  function validate(blocks, title, start, end, ignoreId) {
    if (!title || !title.trim()) return 'Give the block a name.';
    if (!start || !end) return 'Set a start and an end time.';
    var s = S.toMin(start), e = S.toMin(end);
    if (e <= s) return 'The end has to come after the start. Blocks cannot cross midnight.';
    if (e - s < 5) return 'Five minutes is the shortest block that means anything.';
    if (overlaps(blocks, start, end, ignoreId)) return 'That overlaps a block you already have. You only get one of each hour.';
    return null;
  }

  /* Minutes inside the planned span that no block covers — the day's leak. */
  function unplannedMinutes(blocks) {
    if (blocks.length < 2) return 0;
    var b = sorted(blocks);
    var span = S.toMin(b[b.length - 1].end) - S.toMin(b[0].start);
    var covered = b.reduce(function (sum, x) { return sum + (S.toMin(x.end) - S.toMin(x.start)); }, 0);
    return Math.max(0, span - covered);
  }

  function dayStats(blocks) {
    var strict = blocks.filter(function (b) { return b.strict; });
    var done = blocks.filter(function (b) { return b.done; });
    var strictDone = strict.filter(function (b) { return b.done; });
    var planned = blocks.reduce(function (s, b) { return s + (S.toMin(b.end) - S.toMin(b.start)); }, 0);
    var trash = blocks.filter(function (b) { return b.cat === 'trash'; })
      .reduce(function (s, b) { return s + (S.toMin(b.end) - S.toMin(b.start)); }, 0);
    return {
      total: blocks.length,
      strict: strict.length,
      done: done.length,
      missed: blocks.filter(function (b) { return b.missed; }).length,
      rate: strict.length ? strictDone.length / strict.length : 0,
      plannedMinutes: planned,
      trashMinutes: trash,
      unplannedMinutes: unplannedMinutes(blocks)
    };
  }

  /* Legality of closing a block. Returns null when allowed, otherwise the refusal. */
  function completionError(block, dayK, nowM, g, isStrictMode) {
    if (block.done) return 'Already done.';
    if (dayK > S.today()) return 'You cannot finish a block that has not happened yet.';
    if (dayK < S.today()) return 'That day is closed. You do not get to backfill it.';
    if (!isStrictMode || !block.strict) return null;
    var s = S.toMin(block.start), e = S.toMin(block.end);
    if (nowM < s) return 'Too early — this block starts at ' + block.start + '. Do it in its window.';
    if (nowM > e + g) return 'Too late — that window closed at ' + S.toHHMM(e + g) + '.';
    return null;
  }

  function currentBlock(dayK) {
    if (dayK !== S.today()) return null;
    var m = S.nowMin();
    return sorted(S.day(dayK).blocks).filter(function (b) {
      return m >= S.toMin(b.start) && m < S.toMin(b.end);
    })[0] || null;
  }

  function nextBlock(dayK) {
    if (dayK !== S.today()) return null;
    var m = S.nowMin();
    return sorted(S.day(dayK).blocks).filter(function (b) { return S.toMin(b.start) > m; })[0] || null;
  }

  /* ---------- mutations ---------- */
  function isEditable(dayK) {
    if (dayK < S.today()) return false;
    if (dayK > S.today()) return true;
    return !(strictMode() && S.day(dayK).locked);
  }

  function addBlock(dayK, data) {
    var d = S.day(dayK);
    var err = validate(d.blocks, data.title, data.start, data.end);
    if (err) return err;
    d.blocks.push({
      id: S.uid(), title: data.title.trim(), start: data.start, end: data.end,
      cat: data.cat || 'deep', strict: !!data.strict,
      done: false, doneAt: null, missed: false, settled: false
    });
    S.save();
    return null;
  }

  function removeBlock(dayK, id) {
    if (!isEditable(dayK)) return 'The day is locked. You do not get to delete your way out of it.';
    var d = S.day(dayK);
    d.blocks = d.blocks.filter(function (b) { return b.id !== id; });
    S.save();
    return null;
  }

  function markDone(dayK, id) {
    var d = S.day(dayK);
    var b = d.blocks.filter(function (x) { return x.id === id; })[0];
    if (!b) return 'Block not found.';
    var err = completionError(b, dayK, S.nowMin(), grace(), strictMode());
    if (err) return err;
    b.done = true; b.doneAt = Date.now(); b.missed = false; b.settled = true;
    AM.xp.award('blockDone', 1, 'Block done: ' + b.title);
    S.save();
    AM.app.toast('win', 'BLOCK CLOSED', AM.roast.praise());
    return null;
  }

  function lockDay(dayK) {
    S.day(dayK).locked = true;
    S.logEvent('info', 'time', 'Day locked — the plan is final now', 0);
    S.save();
  }
  function unlockDay(dayK) {
    // Only ever possible for a future day, or with strict mode off.
    S.day(dayK).locked = false;
    S.save();
  }

  /* Auto-lock today at the first block's start: the plan stops being negotiable once it begins. */
  function autoLock() {
    if (!strictMode()) return;
    var d = S.day(S.today());
    if (d.locked || !d.blocks.length) return;
    var first = sorted(d.blocks)[0];
    if (S.nowMin() >= S.toMin(first.start)) lockDay(S.today());
  }

  /* ---------- the enforcement sweep (runs every tick) ---------- */
  function sweep() {
    var dayK = S.today();
    var d = S.day(dayK);
    var m = S.nowMin(), g = grace(), changed = false;

    d.blocks.forEach(function (b) {
      if (b.done || b.missed || b.settled) return;
      if (!b.strict || !strictMode()) return;
      if (m > S.toMin(b.end) + g) {
        b.missed = true; b.settled = true;
        var res = AM.xp.penalize('blockMissed', 1, 'Missed block: ' + b.title);
        S.state.marks.time[dayK] = false;
        AM.app.toast('roast', 'MISSED · ' + b.start + ' ' + b.title, AM.roast.roast('light') +
          ' (' + res.xp + ' TIME' + (res.brokeStreak ? ', streak ' + res.brokeStreak + ' → 0' : '') + ')');
        changed = true;
      }
    });

    // Boundary announcements, once each.
    d.blocks.forEach(function (b) {
      ['start', 'end'].forEach(function (edge) {
        var key = dayK + ':' + b.id + ':' + edge;
        if (boundarySeen[key]) return;
        var t = S.toMin(b[edge]);
        if (m === t) {
          boundarySeen[key] = true;
          if (edge === 'start') {
            AM.app.beep(660, 0.1); AM.app.beep(880, 0.1, 140);
            AM.app.notify('Now: ' + b.title, b.start + ' – ' + b.end);
          } else if (!b.done) {
            AM.app.beep(300, 0.16);
            AM.app.notify('Block ended: ' + b.title, 'Close it now or it counts as missed in ' + g + ' min.');
          }
        }
      });
    });

    autoLock();
    if (changed) S.save();
    return changed;
  }

  /* ---------- settle a finished day (called by rollover) ---------- */
  function settleDay(dayK) {
    var d = S.state.days[dayK];
    if (!d || d.settled) return;
    var anyPenalty = false;

    d.blocks.forEach(function (b) {
      if (b.settled || b.done) return;
      b.missed = true; b.settled = true;
      if (b.strict) {
        AM.xp.grant('time', AM.xp.RULES.blockMissed.xp, 'Missed block (' + S.prettyDay(dayK) + '): ' + b.title);
        anyPenalty = true;
      }
    });

    var st = dayStats(d.blocks);
    if (st.strict === 0) {
      // A day with nothing planned is the failure this app exists to prevent.
      AM.xp.markDay('time', dayK, false);
      S.logEvent('info', 'time', S.prettyDay(dayK) + ': no plan at all — TIME streak reset', 0);
    } else {
      if (st.rate >= 0.9) AM.xp.award('dayStrong', 1, S.prettyDay(dayK) + ': ' + Math.round(st.rate * 100) + '% of the plan held');
      AM.xp.markDay('time', dayK, st.rate >= 0.8);
    }
    if (anyPenalty && S.state.pillars.time.streak > 0) AM.xp.breakStreak('time');

    d.settled = true;
    d.locked = true;
  }

  /* ---------- templates ---------- */
  function saveTemplate(name, dayK) {
    var blocks = S.day(dayK).blocks;
    if (!blocks.length) return 'There is nothing on this day to save.';
    if (!name.trim()) return 'Name the template.';
    S.state.templates.push({
      id: S.uid(), name: name.trim(),
      blocks: sorted(blocks).map(function (b) {
        return { title: b.title, start: b.start, end: b.end, cat: b.cat, strict: b.strict };
      })
    });
    S.save();
    return null;
  }

  function applyTemplate(tplId, dayK) {
    if (!isEditable(dayK)) return 'The day is locked.';
    var tpl = S.state.templates.filter(function (t) { return t.id === tplId; })[0];
    if (!tpl) return 'Template not found.';
    var d = S.day(dayK);
    var added = 0, skipped = 0;
    tpl.blocks.forEach(function (b) {
      if (validate(d.blocks, b.title, b.start, b.end)) { skipped++; return; }
      d.blocks.push({
        id: S.uid(), title: b.title, start: b.start, end: b.end, cat: b.cat, strict: b.strict,
        done: false, doneAt: null, missed: false, settled: false
      });
      added++;
    });
    S.save();
    return skipped ? added + ' blocks added, ' + skipped + ' skipped (they clashed with what was already there).' : null;
  }

  function deleteTemplate(id) {
    S.state.templates = S.state.templates.filter(function (t) { return t.id !== id; });
    S.save();
  }

  /* ---------- render ---------- */
  function render() {
    var d = S.day(viewDay);
    var st = dayStats(d.blocks);
    var editable = isEditable(viewDay);

    document.getElementById('sched-date').textContent = S.prettyDay(viewDay) + ' · ' + viewDay;

    document.getElementById('sched-summary').innerHTML =
      cell(st.done + '/' + st.total, 'Closed') +
      cell(Math.round(st.rate * 100) + '%', 'Strict rate') +
      cell(S.fmtDur(st.plannedMinutes), 'Planned') +
      '<div class="unplanned">' + cell(S.fmtDur(st.unplannedMinutes), 'Unplanned') + '</div>' +
      cell(S.fmtDur(st.trashMinutes), 'Low value');

    var acts = [];
    if (viewDay >= S.today()) {
      if (d.locked) acts.push('<span class="pill bad">LOCKED</span>');
      else acts.push('<button class="btn btn-ghost btn-sm" data-act="lock">Lock the day</button>');
      if (d.locked && (!strictMode() || viewDay > S.today()))
        acts.push('<button class="btn btn-ghost btn-sm" data-act="unlock">Unlock</button>');
    } else {
      acts.push('<span class="pill">CLOSED</span>');
    }
    document.getElementById('sched-actions').innerHTML = acts.join('');

    document.getElementById('sched-add-card').hidden = !(viewDay >= S.today());

    var m = S.nowMin(), isToday = viewDay === S.today();
    document.getElementById('sched-list').innerHTML = d.blocks.length
      ? sorted(d.blocks).map(function (b) {
          var s = S.toMin(b.start), e = S.toMin(b.end);
          var live = isToday && m >= s && m < e && !b.done;
          var cls = 'item' + (b.done ? ' done' : '') + (b.missed ? ' missed' : '') + (live ? ' live' : '');
          var tags = '<span class="pill ' + (CATS[b.cat] ? CATS[b.cat].cls : '') + '">' +
            S.esc(CATS[b.cat] ? CATS[b.cat].label : b.cat) + '</span>' +
            (b.strict ? ' <span class="pill">STRICT</span>' : '') +
            (b.missed ? ' <span class="pill bad">MISSED</span>' : '') +
            (b.done ? ' <span class="pill good">DONE</span>' : '');
          var btns = '';
          var open = !strictMode() || !b.strict || m >= s;   // no Done button before the window opens
          if (!b.done && !b.missed && isToday && open)
            btns += '<button class="btn btn-good btn-sm" data-act="done" data-id="' + b.id + '">Done</button>';
          if (editable && !b.done)
            btns += '<button class="btn btn-ghost btn-sm" data-act="del" data-id="' + b.id + '">&times;</button>';
          return '<div class="' + cls + '"><div class="item-main">' +
            '<div class="item-title">' + S.esc(b.title) + '</div>' +
            '<div class="item-sub">' + b.start + ' – ' + b.end + ' · ' + S.fmtDur(e - s) + '</div>' +
            '<div style="margin-top:6px">' + tags + '</div>' +
            (live ? '<div class="bar" style="--pc:var(--time);margin-top:8px"><i style="width:' +
              Math.round((m - s) / (e - s) * 100) + '%"></i></div>' : '') +
            '</div><div class="item-actions">' + btns + '</div></div>';
        }).join('')
      : '<div class="empty">Nothing planned. An empty day is the failure this tab exists to stop.</div>';

    document.getElementById('tpl-list').innerHTML = S.state.templates.length
      ? S.state.templates.map(function (t) {
          return '<div class="item"><div class="item-main"><div class="item-title">' + S.esc(t.name) + '</div>' +
            '<div class="item-sub">' + t.blocks.length + ' blocks · ' + t.blocks[0].start + ' – ' +
            t.blocks[t.blocks.length - 1].end + '</div></div><div class="item-actions">' +
            '<button class="btn btn-ghost btn-sm" data-act="tpl-apply" data-id="' + t.id + '">Stamp</button>' +
            '<button class="btn btn-ghost btn-sm" data-act="tpl-del" data-id="' + t.id + '">&times;</button>' +
            '</div></div>';
        }).join('')
      : '<div class="empty">No templates yet.</div>';
  }

  function cell(v, l) {
    return '<div><b>' + v + '</b><span class="lbl">' + l + '</span></div>';
  }

  /* ---------- wiring ---------- */
  function init() {
    document.getElementById('sched-prev').addEventListener('click', function () {
      viewDay = S.shiftKey(viewDay, -1); render();
    });
    document.getElementById('sched-next').addEventListener('click', function () {
      viewDay = S.shiftKey(viewDay, 1); render();
    });
    document.getElementById('sched-today').addEventListener('click', function () {
      viewDay = S.today(); render();
    });

    document.getElementById('blk-add').addEventListener('click', function () {
      var err = addBlock(viewDay, {
        title: document.getElementById('blk-title').value,
        start: document.getElementById('blk-start').value,
        end: document.getElementById('blk-end').value,
        cat: document.getElementById('blk-cat').value,
        strict: document.getElementById('blk-strict').checked
      });
      showErr('blk-err', err);
      if (!err) {
        var end = document.getElementById('blk-end').value;
        document.getElementById('blk-title').value = '';
        document.getElementById('blk-start').value = end;           // chain the next block on
        document.getElementById('blk-end').value = S.toHHMM(S.toMin(end) + 60);
        render(); AM.app.refresh();
      }
    });

    document.getElementById('sched-actions').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'lock') {
        if (confirm('Lock ' + S.prettyDay(viewDay) + '? While strict mode is on you will not be able to edit or delete these blocks.')) {
          lockDay(viewDay); render();
        }
      }
      if (b.dataset.act === 'unlock') { unlockDay(viewDay); render(); }
    });

    document.getElementById('sched-list').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var err = null;
      if (b.dataset.act === 'done') err = markDone(viewDay, b.dataset.id);
      if (b.dataset.act === 'del') err = removeBlock(viewDay, b.dataset.id);
      if (err) AM.app.toast('info', 'REFUSED', err);
      render(); AM.app.refresh();
    });

    document.getElementById('tpl-save').addEventListener('click', function () {
      var name = document.getElementById('tpl-name').value;
      var err = saveTemplate(name, viewDay);
      if (err) AM.app.toast('info', 'NOT SAVED', err);
      else { document.getElementById('tpl-name').value = ''; AM.app.toast('win', 'TEMPLATE SAVED', 'Stamp it onto any future day.'); }
      render();
    });

    document.getElementById('tpl-list').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'tpl-apply') {
        var msg = applyTemplate(b.dataset.id, viewDay);
        if (msg) AM.app.toast('info', 'STAMPED', msg);
      }
      if (b.dataset.act === 'tpl-del') deleteTemplate(b.dataset.id);
      render(); AM.app.refresh();
    });
  }

  function showErr(id, msg) {
    var el = document.getElementById(id);
    el.hidden = !msg; el.textContent = msg || '';
  }

  AM.schedule = {
    init: init, render: render, sweep: sweep, settleDay: settleDay,
    addBlock: addBlock, removeBlock: removeBlock, markDone: markDone,
    lockDay: lockDay, unlockDay: unlockDay, isEditable: isEditable,
    currentBlock: currentBlock, nextBlock: nextBlock,
    validate: validate, overlaps: overlaps, unplannedMinutes: unplannedMinutes,
    dayStats: dayStats, completionError: completionError, sorted: sorted,
    saveTemplate: saveTemplate, applyTemplate: applyTemplate,
    CATS: CATS,
    setViewDay: function (k) { viewDay = k; },
    getViewDay: function () { return viewDay; }
  };
})(window.AM);
