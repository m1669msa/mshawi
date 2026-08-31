/* roast.js — the punishment voice.
   Three tiers the user picks in settings. Content rule for every line in here:
   attack the failure and the excuse, never the person's worth, body, family or identity. */
(function (AM) {
  'use strict';

  var BANK = {
    coach: {
      light: [
        'You said this mattered. Your calendar disagrees.',
        'Missed. Not fatal — but it is on the record now.',
        'That block came and went while you were somewhere else.',
        'A plan you do not follow is just a wish with timestamps.',
        'You had the time. You chose something smaller.',
        'This is the gap between who you say you are and what you did today.'
      ],
      heavy: [
        'You set this deadline yourself. Nobody else moved it. Nobody else missed it.',
        'This is the third kind of failure: not inability, not bad luck — avoidance.',
        'You planned it, you scheduled it, you dropped it. Own the whole sequence.',
        'The goal is still there tomorrow. So is the version of you that skipped it.',
        'Deadlines you break in private become promises nobody believes in public.'
      ]
    },
    harsh: {
      light: [
        'Missed. You did not run out of time — you spent it on nothing.',
        'That block is dead and you have nothing to show for it.',
        'You scheduled it, then negotiated with yourself and lost.',
        'Another block gone. Keep this up and the day is just noise.',
        'You were not busy. You were avoiding it, and you know it.',
        'Zero. That is what that hour produced.',
        'You wrote it down so you would do it. You did not do it. So why write anything?',
        'Comfortable, weren\'t you. Now it is gone.'
      ],
      heavy: [
        'You missed a deadline you set for yourself. Nobody forced this on you. You just folded.',
        'Stop calling this a plan. A plan gets executed. This is a wishlist you visit occasionally.',
        'Every time you skip, you are training yourself to skip. You are getting very good at it.',
        'You are not behind because life is hard. You are behind because you did not start.',
        'The goal did not fail you. You failed it, on schedule, exactly like last time.',
        'You want the result badly enough to write it down and not badly enough to do it. That is the whole problem.',
        'This is not bad luck. This is a pattern with your name on it.'
      ]
    },
    savage: {
      light: [
        'Missed. Again. Predictable.',
        'You lost that hour to absolutely nothing and you will do it again tomorrow.',
        'Impressive. You made time disappear and produced nothing in exchange.',
        'You did not forget. You just did not care enough. Say it honestly.',
        'That block existed only in your imagination. Like most of your discipline.',
        'You are extremely disciplined — about quitting.',
        'Congratulations on doing the easy thing. Again.',
        'You are not tired. You are soft about this specific task.'
      ],
      heavy: [
        'You set the deadline. You broke the deadline. You will now explain it to nobody, because nobody is watching. That is why it keeps happening.',
        'You are not a person with a goal. You are a person with a folder of abandoned goals, and you just added one.',
        'Talk is free and you are extremely wealthy.',
        'This is what you are actually choosing. Not the goal — this. Look at it.',
        'You will feel motivated again in three days, write a new plan, and break that one too. Break the cycle here or stop pretending.',
        'The only thing you finished today was an excuse.',
        'You did not fail because it was hard. You failed because quitting was slightly more comfortable, and that is worse.'
      ]
    }
  };

  var PRAISE = [
    'Done, on time. That is the whole game.',
    'You said it and you did it. Rare. Keep it rare-free.',
    'Executed. No negotiation, no drama.',
    'That is what closing the gap looks like.',
    'Logged. Your word held today.',
    'Finished. Nobody had to push you.'
  ];

  var CALM_WIN = [
    'You walked into that fully lit and came out cold. That is control.',
    'The surge passed and you did not act on it. That is the only win that counts.',
    'You beat the 90 seconds. Whatever you were about to send, you did not send.',
    'Rated down. That anger did not get to make a single decision for you.'
  ];

  var recent = []; // no repeat until 5 other lines have been used

  function pick(list) {
    if (!list || !list.length) return '';
    var fresh = list.filter(function (l) { return recent.indexOf(l) === -1; });
    var pool = fresh.length ? fresh : list;
    var line = pool[Math.floor(Math.random() * pool.length)];
    recent.push(line);
    if (recent.length > 5) recent.shift();
    return line;
  }

  function tier() {
    var t = AM.store.state.settings.roastTier;
    return BANK[t] ? t : 'harsh';
  }

  /* severity: 'light' for a single missed block, 'heavy' for a missed task, goal or deadline. */
  function roast(severity) {
    return pick(BANK[tier()][severity === 'heavy' ? 'heavy' : 'light']);
  }
  function praise() { return pick(PRAISE); }
  function calmWin() { return pick(CALM_WIN); }

  AM.roast = { roast: roast, praise: praise, calmWin: calmWin, BANK: BANK, _recent: recent, pick: pick };
})(window.AM);
