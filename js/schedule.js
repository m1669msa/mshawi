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
  var PX_PER_MIN = 1.05;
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
    AM.ui.toast('win', 'Block closed', AM.roast.praise());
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
        AM.ui.toast('roast', 'Missed · ' + b.start + ' ' + b.title, AM.roast.roast('light') +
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
            AM.ui.beep(660, 0.1); AM.ui.beep(880, 0.1, 140);
            AM.ui.notify('Now: ' + b.title, b.start + ' – ' + b.end);
          } else if (!b.done) {
            AM.ui.beep(300, 0.16);
            AM.ui.notify('Block ended: ' + b.title, 'Close it now or it counts as missed in ' + g + ' min.');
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


  /* ---------- the day as a proportional time axis ----------
     Blocks are positioned by their real start and length, so a gap in the day shows up as
     empty space instead of a number in a summary. */
  function dayRange(blocks, includeNow, nowM) {
    if (!blocks.length) return { from: 6 * 60, to: 23 * 60 };
    var b = sorted(blocks);
    var from = S.toMin(b[0].start), to = S.toMin(b[b.length - 1].end);
    if (includeNow) { from = Math.min(from, nowM); to = Math.max(to, nowM + 30); }
    return {
      from: Math.max(0, Math.floor((from - 30) / 60) * 60),
      to: Math.min(1440, Math.ceil((to + 30) / 60) * 60)
    };
  }

  /* Gaps of real size inside the planned span — the leak, drawn to scale. */
  function gaps(blocks, minMinutes) {
    var b = sorted(blocks), out = [];
    for (var i = 1; i < b.length; i++) {
      var end = S.toMin(b[i - 1].end), next = S.toMin(b[i].start);
      if (next - end >= (minMinutes || 15)) out.push({ from: end, to: next });
    }
    return out;
  }

  function renderTimeline() {
    var d = S.day(viewDay);
    var isToday = viewDay === S.today();
    var nowM = S.nowMin();
    var host = document.getElementById('timeline');

    if (!d.blocks.length) {
      host.style.height = 'auto';
      host.innerHTML = '<div class="tl-empty"><p><strong>No plan for ' +
        S.prettyDay(viewDay).toLowerCase() + '.</strong></p><p class="ph-note" style="margin-top:6px">' +
        (viewDay < S.today() ? 'This day is closed.' : 'An empty day is the failure this screen exists to stop.') +
        '</p></div>';
      return;
    }

    var r = dayRange(d.blocks, isToday, nowM);
    var H = (r.to - r.from) * PX_PER_MIN;
    var y = function (m) { return (m - r.from) * PX_PER_MIN; };
    var html = '';

    for (var m = r.from; m <= r.to; m += 30) {
      var whole = m % 60 === 0;
      html += '<div class="tl-hour' + (whole ? '' : ' half') + '" style="top:' + y(m) + 'px">' +
        (whole ? '<b>' + S.toHHMM(m) + '</b>' : '') + '</div>';
    }

    gaps(d.blocks, 15).forEach(function (g) {
      var h = (g.to - g.from) * PX_PER_MIN;
      html += '<div class="tl-gap" style="top:' + y(g.from) + 'px;height:' + h + 'px">' +
        (h > 26 ? '<span>' + S.fmtDur(g.to - g.from) + ' unplanned</span>' : '') + '</div>';
    });

    sorted(d.blocks).forEach(function (b) {
      var s = S.toMin(b.start), e = S.toMin(b.end), h = (e - s) * PX_PER_MIN;
      var live = isToday && nowM >= s && nowM < e && !b.done && !b.missed;
      var cls = 'tl-block' + (b.done ? ' is-done' : '') + (b.missed ? ' is-missed' : '') +
        (live ? ' is-live' : '') + (h < 34 ? ' tiny' : '');
      var c = 'var(--c-' + (CATS[b.cat] ? b.cat : 'admin') + ')';
      html += '<button class="' + cls + '" data-block="' + b.id + '" style="top:' + y(s) +
        'px;height:' + Math.max(20, h - 2) + 'px;border-color:' + c + '55;background:' + c +
        '12;color:' + c + '">' +
        '<span class="tl-title">' + S.esc(b.title) + '</span>' +
        '<span class="tl-meta">' + b.start + '–' + b.end + ' · ' + S.fmtDur(e - s) +
        (b.strict ? '' : ' · loose') + '</span></button>';
    });

    if (isToday && nowM >= r.from && nowM <= r.to) {
      html += '<div class="tl-now" style="top:' + y(nowM) + 'px"><b>' + S.toHHMM(nowM) + '</b></div>';
    }

    host.style.height = H + 'px';
    host.innerHTML = html;
  }

  function scrollToNow() {
    var d = S.day(viewDay);
    if (viewDay !== S.today() || !d.blocks.length) return;
    var r = dayRange(d.blocks, true, S.nowMin());
    var box = document.getElementById('timeline-scroll');
    box.scrollTop = Math.max(0, (S.nowMin() - r.from) * PX_PER_MIN - box.clientHeight * 0.35);
  }

  /* ---------- day audit ---------- */
  function renderAudit() {
    var d = S.day(viewDay);
    var st = dayStats(d.blocks);
    var host = document.getElementById('day-stats');
    if (!st.total) { host.innerHTML = AM.ui.emptyState('Nothing planned, so nothing to audit.'); return; }

    var deep = d.blocks.filter(function (b) { return b.cat === 'deep'; })
      .reduce(function (s, b) { return s + (S.toMin(b.end) - S.toMin(b.start)); }, 0);
    var total = st.plannedMinutes + st.unplannedMinutes;
    var other = st.plannedMinutes - deep - st.trashMinutes;
    var pct = function (v) { return total ? (v / total * 100) : 0; };

    host.innerHTML =
      '<div class="ratio">' +
        '<i style="width:' + pct(deep) + '%;background:var(--c-deep)"></i>' +
        '<i style="width:' + pct(other) + '%;background:var(--rule-2)"></i>' +
        '<i style="width:' + pct(st.trashMinutes) + '%;background:var(--c-trash)"></i>' +
        '<i style="width:' + pct(st.unplannedMinutes) + '%;background:repeating-linear-gradient(-45deg,#fff,#fff 3px,#f0b9c3 3px,#f0b9c3 6px)"></i>' +
      '</div>' +
      '<p class="ph-note" style="margin-bottom:10px">deep · other · low value · unplanned</p>' +
      '<div class="audit">' +
        auditRow('Blocks closed', st.done + ' / ' + st.total) +
        auditRow('Strict rate', Math.round(st.rate * 100) + '%') +
        auditRow('Deep work', S.fmtDur(deep)) +
        auditRow('Low value', S.fmtDur(st.trashMinutes), st.trashMinutes > 60) +
        auditRow('Unplanned', S.fmtDur(st.unplannedMinutes), st.unplannedMinutes > 60) +
        (st.missed ? auditRow('Missed', String(st.missed), true) : '') +
      '</div>';
  }

  function auditRow(label, value, warn) {
    return '<div class="audit-row' + (warn ? ' warn' : '') + '"><span>' + label + '</span><b>' + value + '</b></div>';
  }

  /* ---------- view bar ---------- */
  function renderBar() {
    var d = S.day(viewDay);
    document.getElementById('day-label').textContent = S.prettyDay(viewDay);
    document.getElementById('day-badge').innerHTML =
      viewDay < S.today() ? '<span class="tag">Closed</span>'
        : d.locked ? '<span class="tag tag-bad">Locked</span>' : '';

    var acts = '';
    if (viewDay >= S.today()) {
      acts += '<button class="btn btn-ink" data-act="add">Add block</button>';
      if (!d.locked) acts += '<button class="btn btn-quiet" data-act="lock">Lock the day</button>';
      else if (!strictMode() || viewDay > S.today())
        acts += '<button class="btn btn-quiet" data-act="unlock">Unlock</button>';
    }
    document.getElementById('day-actions').innerHTML = acts;
  }

  /* ---------- templates ---------- */
  function renderTemplates() {
    document.getElementById('tpl-list').innerHTML = S.state.templates.length
      ? S.state.templates.map(function (t) {
          return '<div class="row"><div class="row-main"><div class="row-title">' + S.esc(t.name) + '</div>' +
            '<div class="row-sub">' + t.blocks.length + ' blocks · ' + t.blocks[0].start + '–' +
            t.blocks[t.blocks.length - 1].end + '</div></div><div class="row-actions">' +
            '<button class="btn btn-quiet btn-sm" data-act="tpl-apply" data-id="' + t.id + '">Stamp</button>' +
            '<button class="ibtn" data-act="tpl-del" data-id="' + t.id + '" aria-label="Delete">&times;</button>' +
            '</div></div>';
        }).join('')
      : AM.ui.emptyState('No templates. Build a day you are happy with, then save it.');
  }

  function render() {
    renderBar();
    renderTimeline();
    renderAudit();
    renderTemplates();
  }

  /* ---------- drawers ---------- */
  function openAddBlock() {
    var d = S.day(viewDay);
    var last = sorted(d.blocks)[d.blocks.length - 1];
    var start = last ? last.end : '09:00';
    var end = S.toHHMM(Math.min(1439, S.toMin(start) + 60));
    var opts = Object.keys(CATS).map(function (k) {
      return '<option value="' + k + '">' + CATS[k].label + '</option>';
    }).join('');

    AM.ui.drawer.open({
      title: 'Add a block · ' + S.prettyDay(viewDay),
      html:
        AM.ui.field('What are you doing', '<input type="text" id="f-title" maxlength="80" placeholder="Deep work: the report">') +
        '<div class="field-row">' +
          AM.ui.field('Start', '<input type="time" id="f-start" value="' + start + '">') +
          AM.ui.field('End', '<input type="time" id="f-end" value="' + end + '">') +
        '</div>' +
        AM.ui.field('Category', '<select id="f-cat">' + opts + '</select>') +
        '<label class="check"><input type="checkbox" id="f-strict" checked>' +
        '<span><b>Strict</b><span>Closes only inside its window. Missing it costs XP and your streak.</span></span></label>' +
        '<button class="btn btn-ink btn-block" id="f-save" style="margin-top:18px">Add block</button>',
      onMount: function (body) {
        function submit() {
          var err = addBlock(viewDay, {
            title: body.querySelector('#f-title').value,
            start: body.querySelector('#f-start').value,
            end: body.querySelector('#f-end').value,
            cat: body.querySelector('#f-cat').value,
            strict: body.querySelector('#f-strict').checked
          });
          AM.ui.drawer.error(err);
          if (!err) { AM.ui.drawer.close(); render(); AM.app.refresh(); }
        }
        body.querySelector('#f-save').addEventListener('click', submit);
        body.querySelector('#f-title').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') submit();
        });
      }
    });
  }

  function openBlock(id) {
    var d = S.day(viewDay);
    var b = d.blocks.filter(function (x) { return x.id === id; })[0];
    if (!b) return;
    var mins = S.toMin(b.end) - S.toMin(b.start);
    var err = completionError(b, viewDay, S.nowMin(), grace(), strictMode());
    var editable = isEditable(viewDay) && !b.done;

    AM.ui.drawer.open({
      title: b.title,
      html:
        '<div class="audit">' +
          auditRow('Window', b.start + ' – ' + b.end) +
          auditRow('Length', S.fmtDur(mins)) +
          auditRow('Category', CATS[b.cat] ? CATS[b.cat].label : b.cat) +
          auditRow('Mode', b.strict ? 'Strict' : 'Loose') +
          auditRow('State', b.done ? 'Closed' : b.missed ? 'Missed' : 'Open', b.missed) +
        '</div>' +
        (b.done || b.missed ? '' :
          '<button class="btn btn-good btn-block" id="b-done" style="margin-top:18px"' +
          (err ? ' disabled' : '') + '>Mark it done</button>' +
          (err ? '<p class="hint" style="margin-top:8px">' + S.esc(err) + '</p>' : '')) +
        (editable ? '<button class="btn btn-quiet btn-block" id="b-del" style="margin-top:8px">Delete this block</button>' : '') +
        (!editable && !b.done ? '<p class="hint" style="margin-top:14px">The day is locked. You cannot delete your way out of it.</p>' : ''),
      onMount: function (body) {
        var done = body.querySelector('#b-done');
        if (done) done.addEventListener('click', function () {
          var e2 = markDone(viewDay, id);
          if (e2) AM.ui.toast('info', 'Refused', e2);
          AM.ui.drawer.close(); render(); AM.app.refresh();
        });
        var del = body.querySelector('#b-del');
        if (del) del.addEventListener('click', function () {
          AM.ui.confirm('Delete this block?', 'It disappears from the day with no record.', 'Delete')
            .then(function (yes) {
              if (!yes) return;
              var e3 = removeBlock(viewDay, id);
              if (e3) AM.ui.toast('info', 'Refused', e3);
              AM.ui.drawer.close(); render(); AM.app.refresh();
            });
        });
      }
    });
  }

  function openSaveTemplate() {
    AM.ui.drawer.open({
      title: 'Save this day as a template',
      html: AM.ui.field('Template name', '<input type="text" id="t-name" maxlength="40" placeholder="Weekday">',
              'Stamp it onto any future day in one click.') +
            '<button class="btn btn-ink btn-block" id="t-save">Save template</button>',
      onMount: function (body) {
        body.querySelector('#t-save').addEventListener('click', function () {
          var err = saveTemplate(body.querySelector('#t-name').value, viewDay);
          AM.ui.drawer.error(err);
          if (!err) { AM.ui.drawer.close(); render(); AM.ui.toast('win', 'Template saved', 'Stamp it onto any future day.'); }
        });
      }
    });
  }

  /* ---------- wiring ---------- */
  function go(delta) {
    viewDay = delta === 0 ? S.today() : S.shiftKey(viewDay, delta);
    render();
    if (viewDay === S.today()) scrollToNow();
  }

  function init() {
    document.getElementById('day-prev').addEventListener('click', function () { go(-1); });
    document.getElementById('day-next').addEventListener('click', function () { go(1); });
    document.getElementById('day-today').addEventListener('click', function () { go(0); });
    document.getElementById('tpl-save').addEventListener('click', openSaveTemplate);

    document.getElementById('day-actions').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'add') return openAddBlock();
      if (b.dataset.act === 'lock') {
        AM.ui.confirm('Lock ' + S.prettyDay(viewDay) + '?',
          'While strict mode is on you will not be able to edit or delete these blocks. You can still add.',
          'Lock the day').then(function (yes) { if (yes) { lockDay(viewDay); render(); } });
      }
      if (b.dataset.act === 'unlock') { unlockDay(viewDay); render(); }
    });

    document.getElementById('timeline').addEventListener('click', function (e) {
      var b = e.target.closest('.tl-block'); if (b) openBlock(b.dataset.block);
    });

    document.getElementById('tpl-list').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'tpl-apply') {
        var msg = applyTemplate(b.dataset.id, viewDay);
        if (msg) AM.ui.toast('info', 'Stamped', msg);
        render(); AM.app.refresh();
      }
      if (b.dataset.act === 'tpl-del') { deleteTemplate(b.dataset.id); render(); }
    });
  }

  AM.schedule = {
    init: init, render: render, sweep: sweep, settleDay: settleDay, scrollToNow: scrollToNow,
    addBlock: addBlock, removeBlock: removeBlock, markDone: markDone,
    lockDay: lockDay, unlockDay: unlockDay, isEditable: isEditable,
    currentBlock: currentBlock, nextBlock: nextBlock,
    validate: validate, overlaps: overlaps, unplannedMinutes: unplannedMinutes,
    dayStats: dayStats, completionError: completionError, sorted: sorted,
    dayRange: dayRange, gaps: gaps,
    saveTemplate: saveTemplate, applyTemplate: applyTemplate,
    CATS: CATS,
    setViewDay: function (k) { viewDay = k; },
    getViewDay: function () { return viewDay; }
  };
})(window.AM);
