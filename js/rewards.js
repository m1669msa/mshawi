/* rewards.js — the user's own reward store. Banks are spendable; levels are not touched by spending. */
(function (AM) {
  'use strict';
  var S = AM.store;

  function addReward(name, cost, pillar) {
    if (!name.trim()) return 'Name the reward.';
    cost = Math.round(+cost);
    if (!cost || cost < 10) return 'Make it cost something. Minimum 10.';
    S.state.rewards.push({ id: S.uid(), name: name.trim(), cost: cost, pillar: pillar || 'any', redeemed: 0 });
    S.save();
    return null;
  }

  function removeReward(id) {
    S.state.rewards = S.state.rewards.filter(function (r) { return r.id !== id; });
    S.save();
  }

  function redeem(id) {
    var r = S.state.rewards.filter(function (x) { return x.id === id; })[0];
    if (!r) return 'Reward not found.';
    if (!AM.xp.spend(r.pillar, r.cost)) {
      return 'Not enough in that bank. You have not earned this one yet.';
    }
    r.redeemed += 1;
    S.state.redemptions.unshift({ ts: Date.now(), rewardId: r.id, name: r.name, cost: r.cost, pillar: r.pillar });
    if (S.state.redemptions.length > 100) S.state.redemptions.length = 100;
    S.logEvent('reward', r.pillar === 'any' ? null : r.pillar, 'Redeemed: ' + r.name, -r.cost);
    S.save();
    AM.app.toast('win', 'REDEEMED', '"' + r.name + '" — you paid for it. Take it without guilt, that was the deal.');
    return null;
  }

  function affordable(r) {
    return r.pillar === 'any' ? AM.xp.totalBank() >= r.cost : S.state.pillars[r.pillar].bank >= r.cost;
  }

  function render() {
    document.getElementById('reward-banks').innerHTML =
      AM.xp.PILLARS.map(function (p) {
        var m = AM.xp.META[p];
        return '<div class="stat"><b style="color:' + m.color + '">' + S.state.pillars[p].bank + '</b>' +
          '<span class="lbl">' + m.name + '</span></div>';
      }).join('') +
      '<div class="stat"><b>' + AM.xp.totalBank() + '</b><span class="lbl">Total</span></div>';

    document.getElementById('reward-list').innerHTML = S.state.rewards.length
      ? S.state.rewards.map(function (r) {
          var ok = affordable(r);
          var label = r.pillar === 'any' ? 'any bank' : AM.xp.META[r.pillar].name;
          return '<div class="item"><div class="item-main"><div class="item-title">' + S.esc(r.name) + '</div>' +
            '<div class="item-sub">' + r.cost + ' from ' + label +
            (r.redeemed ? ' · taken ' + r.redeemed + '×' : '') + '</div></div>' +
            '<div class="item-actions">' +
            '<button class="btn ' + (ok ? 'btn-good' : 'btn-ghost') + ' btn-sm" data-act="redeem" data-id="' + r.id + '"' +
              (ok ? '' : ' disabled') + '>' + (ok ? 'Redeem' : 'Locked') + '</button>' +
            '<button class="btn btn-ghost btn-sm" data-act="rw-del" data-id="' + r.id + '">&times;</button>' +
            '</div></div>';
        }).join('')
      : '<div class="empty">No rewards defined. Add something you actually want.</div>';

    document.getElementById('reward-history').innerHTML = S.state.redemptions.length
      ? S.state.redemptions.slice(0, 15).map(function (h) {
          return '<div class="feed-row"><span class="feed-ts">' +
            new Date(h.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
            '</span><span style="flex:1">' + S.esc(h.name) + '</span>' +
            '<span class="feed-xp xp-down">-' + h.cost + '</span></div>';
        }).join('')
      : '<div class="empty">Nothing redeemed yet.</div>';
  }

  function init() {
    document.getElementById('rw-add').addEventListener('click', function () {
      var err = addReward(
        document.getElementById('rw-name').value,
        document.getElementById('rw-cost').value,
        document.getElementById('rw-pillar').value
      );
      var e = document.getElementById('rw-err');
      e.hidden = !err; e.textContent = err || '';
      if (!err) { document.getElementById('rw-name').value = ''; render(); }
    });

    document.getElementById('reward-list').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'redeem') {
        var err = redeem(b.dataset.id);
        if (err) AM.app.toast('info', 'LOCKED', err);
      }
      if (b.dataset.act === 'rw-del') removeReward(b.dataset.id);
      render(); AM.app.refresh();
    });
  }

  AM.rewards = {
    init: init, render: render,
    addReward: addReward, removeReward: removeReward, redeem: redeem, affordable: affordable
  };
})(window.AM);
