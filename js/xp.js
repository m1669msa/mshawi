/* xp.js — the economy: awards, penalties, levels, ranks, streaks. */
(function (AM) {
  'use strict';
  var S = AM.store;

  /* Every number the app can move is in one table, so the economy is tunable in one place. */
  var RULES = {
    sosComplete:      { pillar: 'calm',       xp:  25, label: 'Anger procedure completed' },
    sosBigDrop:       { pillar: 'calm',       xp:  15, label: 'Intensity dropped hard' },
    sosAbandon:       { pillar: 'calm',       xp: -20, label: 'Walked out of the procedure' },
    blockDone:        { pillar: 'time',       xp:  10, label: 'Block finished on time' },
    dayStrong:        { pillar: 'time',       xp:  40, label: 'Day 90%+ complete' },
    blockMissed:      { pillar: 'time',       xp: -15, label: 'Block missed' },
    taskDone:         { pillar: 'discipline', xp:  20, label: 'Task done' },      // x weight
    goalDone:         { pillar: 'discipline', xp: 150, label: 'Goal completed' },
    taskMissed:       { pillar: 'discipline', xp: -30, label: 'Task missed' },    // x weight
    goalBlown:        { pillar: 'discipline', xp:-100, label: 'Goal deadline blown' }
  };

  var CAPS = { calmSessionsPerDay: 3 };

  var PILLARS = ['calm', 'time', 'discipline'];

  var META = {
    calm:       { name: 'CALM',       color: 'var(--calm)',
                  ranks: ['Reactive', 'Cooling', 'Composed', 'Steady', 'Grounded', 'Unshakeable'] },
    time:       { name: 'TIME',       color: 'var(--time)',
                  ranks: ['Drifting', 'Slipping', 'Planned', 'Scheduled', 'Sharp', 'Ruthless'] },
    discipline: { name: 'DISCIPLINE', color: 'var(--disc)',
                  ranks: ['Talker', 'Starter', 'Doer', 'Consistent', 'Driven', 'Relentless'] }
  };

  /* Quadratic curve: each level costs more than the last. */
  function levelFor(xp) {
    return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
  }
  function xpForLevel(lvl) {
    return 50 * Math.pow(Math.max(0, lvl - 1), 2);
  }
  function rankFor(pillar, lvl) {
    var r = META[pillar].ranks;
    return r[Math.min(r.length - 1, Math.max(0, lvl - 1))];
  }
  /* Progress 0..1 through the current level. */
  function levelProgress(xp) {
    var lvl = levelFor(xp), lo = xpForLevel(lvl), hi = xpForLevel(lvl + 1);
    return hi === lo ? 0 : Math.min(1, Math.max(0, (Math.max(0, xp) - lo) / (hi - lo)));
  }

  /* Core mutation. amount > 0 credits both score and spendable bank;
     amount < 0 debits both (a bank never goes below zero, a score can sit at zero). */
  function grant(pillar, amount, label, opts) {
    opts = opts || {};
    var p = S.state.pillars[pillar];
    if (!p || !amount) return 0;
    p.xp = Math.max(0, p.xp + amount);
    p.bank = Math.max(0, p.bank + amount);
    if (!opts.silent) S.logEvent(amount > 0 ? 'award' : 'penalty', pillar, label, amount);
    return amount;
  }

  function award(ruleKey, mult, extraLabel) {
    var r = RULES[ruleKey];
    if (!r) return 0;
    mult = mult == null ? 1 : mult;
    return grant(r.pillar, Math.round(r.xp * mult), extraLabel || r.label);
  }

  /* A penalty is never only a number: the streak breaks too, and it is announced. */
  function penalize(ruleKey, mult, extraLabel) {
    var r = RULES[ruleKey];
    if (!r) return { xp: 0, brokeStreak: 0 };
    mult = mult == null ? 1 : mult;
    var amount = Math.round(r.xp * mult);
    grant(r.pillar, amount, extraLabel || r.label);
    var broke = breakStreak(r.pillar);
    return { xp: amount, pillar: r.pillar, brokeStreak: broke };
  }

  function breakStreak(pillar) {
    var p = S.state.pillars[pillar];
    var had = p.streak;
    if (had > 0) {
      p.streak = 0;
      S.logEvent('streak', pillar, 'Streak broken: ' + had + ' → 0', 0);
    }
    return had;
  }

  function bumpStreak(pillar) {
    var p = S.state.pillars[pillar];
    p.streak += 1;
    if (p.streak > p.bestStreak) p.bestStreak = p.streak;
    return p.streak;
  }

  /* Mark a past day pass/fail for a pillar and move its streak accordingly.
     `result` is true (bar met), false (bar failed) or null (nothing was owed — hold). */
  function markDay(pillar, dayK, result) {
    if (result === null || result === undefined) return;
    S.state.marks[pillar][dayK] = !!result;
    if (result) bumpStreak(pillar); else breakStreak(pillar);
  }

  function spend(pillar, cost) {
    var st = S.state;
    if (pillar === 'any') {
      if (totalBank() < cost) return false;
      // Drain the fattest bank first so no single pillar is emptied unnecessarily.
      var left = cost;
      var order = PILLARS.slice().sort(function (a, b) { return st.pillars[b].bank - st.pillars[a].bank; });
      order.forEach(function (p) {
        var take = Math.min(st.pillars[p].bank, left);
        st.pillars[p].bank -= take;
        left -= take;
      });
      return true;
    }
    if (st.pillars[pillar].bank < cost) return false;
    st.pillars[pillar].bank -= cost;
    return true;
  }

  function totalBank() {
    return PILLARS.reduce(function (sum, p) { return sum + S.state.pillars[p].bank; }, 0);
  }

  AM.xp = {
    RULES: RULES, CAPS: CAPS, META: META, PILLARS: PILLARS,
    levelFor: levelFor, xpForLevel: xpForLevel, rankFor: rankFor, levelProgress: levelProgress,
    grant: grant, award: award, penalize: penalize,
    breakStreak: breakStreak, bumpStreak: bumpStreak, markDay: markDay,
    spend: spend, totalBank: totalBank
  };
})(window.AM);
