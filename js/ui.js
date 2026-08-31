/* ui.js — shared shell pieces: toasts, the side drawer every form lives in,
   a styled confirm, plus sound and notifications. */
(function (AM) {
  'use strict';
  var S = AM.store;
  var audio = null;

  /* ---------- sound ---------- */
  function beep(freq, dur, delayMs) {
    if (!S.state.settings.sound) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var t0 = audio.currentTime + (delayMs || 0) / 1000;
      var osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur || 0.1));
      osc.connect(gain); gain.connect(audio.destination);
      osc.start(t0); osc.stop(t0 + (dur || 0.1) + 0.03);
    } catch (e) { /* audio is a nicety, never a blocker */ }
  }

  function notify(title, body) {
    if (!S.state.settings.notifications) return;
    try {
      if (window.Notification && Notification.permission === 'granted') {
        new Notification(title, { body: body, tag: 'al-moaleg' });
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- toasts ---------- */
  function toast(kind, head, text, ms) {
    var wrap = document.getElementById('toasts');
    var el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = '<div class="toast-head">' + S.esc(head) + '</div>' + S.esc(text);
    el.addEventListener('click', function () { el.remove(); });
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, ms || (kind === 'roast' ? 11000 : 5500));
    while (wrap.children.length > 3) wrap.firstChild.remove();
  }

  /* ---------- drawer ----------
     Every form in the app opens here instead of sitting permanently in a view,
     which is what kept the main screens scannable. */
  var drawerEl, drawerBody, drawerTitle, lastFocus = null;

  function drawerOpen(opts) {
    lastFocus = document.activeElement;
    drawerTitle.textContent = opts.title;
    drawerBody.innerHTML = opts.html;
    drawerEl.hidden = false;
    document.body.style.overflow = 'hidden';
    if (opts.onMount) opts.onMount(drawerBody);
    var first = drawerBody.querySelector('input,select,textarea,button');
    if (first) first.focus();
  }

  function drawerClose() {
    if (drawerEl.hidden) return;
    drawerEl.hidden = true;
    drawerBody.innerHTML = '';
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }

  function drawerIsOpen() { return !drawerEl.hidden; }

  /* Show a validation message at the top of the open drawer. */
  function drawerError(msg) {
    var old = drawerBody.querySelector('.formerr');
    if (old) old.remove();
    if (!msg) return;
    drawerBody.insertAdjacentHTML('afterbegin', '<p class="formerr">' + S.esc(msg) + '</p>');
    drawerBody.scrollTop = 0;
  }

  /* ---------- confirm ---------- */
  var confirmEl, confirmResolve = null;

  function confirmAsk(title, body, yesLabel, danger) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-body').textContent = body;
    var yes = document.getElementById('confirm-yes');
    yes.textContent = yesLabel || 'Confirm';
    yes.className = 'btn ' + (danger === false ? 'btn-ink' : 'btn-alarm');
    confirmEl.hidden = false;
    yes.focus();
    return new Promise(function (resolve) { confirmResolve = resolve; });
  }

  function confirmSettle(v) {
    confirmEl.hidden = true;
    if (confirmResolve) { confirmResolve(v); confirmResolve = null; }
  }

  function confirmIsOpen() { return !confirmEl.hidden; }

  /* ---------- small builders shared by the views ---------- */
  function tile(value, label, bad) {
    return '<div class="tile' + (bad ? ' tile-bad' : '') + '"><b>' + value + '</b><span>' +
      S.esc(label) + '</span></div>';
  }
  function emptyState(text) {
    return '<div class="empty">' + S.esc(text) + '</div>';
  }
  function field(label, control, hint) {
    return '<div class="field"><label>' + S.esc(label) + '</label>' + control +
      (hint ? '<p class="hint">' + S.esc(hint) + '</p>' : '') + '</div>';
  }

  function init() {
    drawerEl = document.getElementById('drawer');
    drawerBody = document.getElementById('drawer-body');
    drawerTitle = document.getElementById('drawer-title');
    confirmEl = document.getElementById('confirm');

    document.getElementById('drawer-close').addEventListener('click', drawerClose);
    document.getElementById('drawer-scrim').addEventListener('click', drawerClose);
    document.getElementById('confirm-no').addEventListener('click', function () { confirmSettle(false); });
    document.getElementById('confirm-scrim').addEventListener('click', function () { confirmSettle(false); });
    document.getElementById('confirm-yes').addEventListener('click', function () { confirmSettle(true); });
  }

  AM.ui = {
    init: init, toast: toast, beep: beep, notify: notify,
    drawer: { open: drawerOpen, close: drawerClose, isOpen: drawerIsOpen, error: drawerError },
    confirm: confirmAsk, confirmIsOpen: confirmIsOpen, confirmClose: function () { confirmSettle(false); },
    tile: tile, emptyState: emptyState, field: field
  };
})(window.AM);
