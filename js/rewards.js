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
    AM.ui.toast('win', 'REDEEMED', '"' + r.name + '" — you paid for it. Take it without guilt, that was the deal.');
    return null;
  }

  function affordable(r) {
    return r.pillar === 'any' ? AM.xp.totalBank() >= r.cost : S.state.pillars[r.pillar].bank >= r.cost;
  }

  function bankFor(r) {
    return r.pillar === 'any' ? AM.xp.totalBank() : S.state.pillars[r.pillar].bank;
  }

  function render() {
    document.getElementById('rw-banks').innerHTML =
      AM.xp.PILLARS.map(function (p) {
        var m = AM.xp.META[p];
        return '<div class="bank" style="--bc:' + m.color + '"><b>' + S.state.pillars[p].bank +
          '</b><span>' + m.name + '</span></div>';
      }).join('') +
      '<div class="bank" style="--bc:var(--ink)"><b>' + AM.xp.totalBank() + '</b><span>total</span></div>';

    document.getElementById('rw-grid').innerHTML = S.state.rewards.length
      ? S.state.rewards.map(function (r) {
          var have = bankFor(r), ok = have >= r.cost;
          var label = r.pillar === 'any' ? 'any bank' : AM.xp.META[r.pillar].name.toLowerCase();
          return '<div class="rcard' + (ok ? '' : ' locked') + '">' +
            '<div class="rcard-name">' + S.esc(r.name) + '</div>' +
            '<div class="rcard-cost">' + r.cost + '<small>' + label + '</small></div>' +
            '<div class="rcard-prog"><i style="width:' + Math.min(100, Math.round(have / r.cost * 100)) + '%"></i></div>' +
            '<div class="row-sub">' + (ok ? 'unlocked' : (r.cost - have) + ' to go') +
              (r.redeemed ? ' · taken ' + r.redeemed + '×' : '') + '</div>' +
            '<div class="rcard-foot">' +
              '<button class="btn ' + (ok ? 'btn-good' : 'btn-quiet') + ' btn-sm" data-act="redeem" data-id="' +
                r.id + '"' + (ok ? '' : ' disabled') + '>' + (ok ? 'Redeem' : 'Locked') + '</button>' +
              '<button class="ibtn" data-act="del" data-id="' + r.id + '" aria-label="Delete">&times;</button>' +
            '</div></div>';
        }).join('')
      : '<div class="rcard" style="grid-column:1/-1">' +
        AM.ui.emptyState('No rewards yet. Add something you actually want — only you know what that is.') +
        '</div>';

    document.getElementById('rw-history').innerHTML = S.state.redemptions.length
      ? S.state.redemptions.slice(0, 20).map(function (h) {
          return '<div class="feed-row"><span class="feed-ts">' +
            new Date(h.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
            '</span><span class="feed-txt">' + S.esc(h.name) + '</span>' +
            '<span class="feed-xp down">-' + h.cost + '</span></div>';
        }).join('')
      : AM.ui.emptyState('Nothing redeemed yet.');
  }

  function openNewReward() {
    AM.ui.drawer.open({
      title: 'New reward',
      html:
        AM.ui.field('The reward', '<input type="text" id="r-name" maxlength="70" placeholder="A full evening off, no plans">') +
        AM.ui.field('Cost', '<input type="number" id="r-cost" value="150" min="10" max="9999" step="10">',
          'Price it honestly. Too cheap and it stops meaning anything.') +
        AM.ui.field('Paid from',
          '<select id="r-pillar"><option value="any">Any bank</option>' +
          AM.xp.PILLARS.map(function (p) {
            return '<option value="' + p + '">' + AM.xp.META[p].name + ' only</option>';
          }).join('') + '</select>',
          'Tie a reward to one pillar to force progress where you need it.') +
        '<button class="btn btn-ink btn-block" id="r-save" style="margin-top:6px">Add reward</button>',
      onMount: function (body) {
        body.querySelector('#r-save').addEventListener('click', function () {
          var err = addReward(body.querySelector('#r-name').value,
                              body.querySelector('#r-cost').value,
                              body.querySelector('#r-pillar').value);
          AM.ui.drawer.error(err);
          if (!err) { AM.ui.drawer.close(); render(); }
        });
      }
    });
  }

  function init() {
    document.getElementById('new-reward').addEventListener('click', openNewReward);

    document.getElementById('rw-grid').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'redeem') {
        var err = redeem(b.dataset.id);
        if (err) AM.ui.toast('info', 'Locked', err);
        render(); AM.app.refresh();
      }
      if (b.dataset.act === 'del') {
        var r = S.state.rewards.filter(function (x) { return x.id === b.dataset.id; })[0];
        AM.ui.confirm('Remove this reward?', r ? '"' + r.name + '" disappears from the store.' : '', 'Remove')
          .then(function (yes) { if (yes) { removeReward(b.dataset.id); render(); } });
      }
    });
  }

  AM.rewards = {
    init: init, render: render,
    addReward: addReward, removeReward: removeReward, redeem: redeem, affordable: affordable
  };
})(window.AM);
