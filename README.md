# Al-Moaleg · المعالج

A personal web app that does three specific jobs and does them without asking nicely:

1. **Stops an anger episode that is already happening.**
2. **Enforces a strict daily schedule** so hours do not disappear into nothing.
3. **Makes you finish what you committed to** — and costs you something when you do not.

Each of the three has its own progress track, its own streak, and its own spendable reward bank.

---

## Running it

There is no build step, no npm, no server required.

```
open index.html          # macOS
xdg-open index.html      # Linux
# or just double-click the file
```

It also works served over HTTP if you prefer (`python3 -m http.server`), and it can be hosted
as-is on GitHub Pages. Everything is plain HTML, CSS and classic `<script>` files — deliberately
not ES modules, because those are blocked under `file://` and the app is meant to open by
double-clicking.

**All data lives in this browser's `localStorage`.** Nothing is uploaded anywhere. Clearing your
browser data deletes your history, so use **Settings → Export JSON** now and then.

Open `tests.html` to run the logic test suite (127 assertions, no dependencies). It stubs out
storage, so running it never touches your real data.

`python3 build-single-file.py` bundles everything into `dist/al-moaleg.html` — one
self-contained file you can host or send to someone. The app ships as separate files so the
source stays readable and `tests.html` can load the modules on their own.

---

## The interface

Light throughout, built as a **clinical chart**: paper ground, hairline rules, monospaced numbers,
and one alarm red reserved for things that are actually wrong. Type is Archivo for the interface
and IBM Plex Mono for every time, count and label.

It is not one scrolling column. A fixed rail on the left holds the five screens (it becomes a
bottom bar on a phone), and each screen is laid out for what it is:

- **Now** — one hero that answers *what am I supposed to be doing*, with progress, the rest of
  today, what is due and the running record beside it in a second column.
- **Day** — a real time axis, not a list. Blocks sit at their actual position and length, so an
  unplanned gap is visible as hatched empty space instead of a number in a summary. A red now-line
  sweeps across it.
- **Goals** — the list on the left, the selected goal on the right.
- **Rewards** — a grid of cards, each showing how close you are to affording it.

Every form — add a block, new goal, new task, new reward, settings — opens in a drawer that slides
in from the right (a bottom sheet on a phone), so no screen carries a permanently expanded form.

---

## 1. Anger — the procedure

The red **STOP ANGER** button is on every screen. Double-tapping `Esc` opens it too. It runs a
sequence you cannot skim:

| Stage | What happens | Why |
|---|---|---|
| **Intake** | Rate the heat 1–10, tap the trigger | Two taps, because you are in no state for a form |
| **The 90-second lock** | Screen locks. No buttons. A ring counts down while a circle paces the **physiological sigh** — inhale 4s, second short inhale 1s, exhale 8s | The acute surge burns off in about a minute and a half. The lock is there so no decision gets made inside it. The double-inhale-long-exhale pattern is the fastest reliable way to drop autonomic arousal |
| **Grounding 5-4-3-2-1** | Type 5 things you see, 4 you hear, 3 you feel, 2 you smell, 1 you taste. **Next stays disabled until every box is filled** | This is what turns grounding from advice into a task. It forces attention outward |
| **Re-rate** | Same 1–10 scale | The delta is the number the whole feature is judged on |
| **Reappraisal** | *Now* it asks what you believed and what acting on it costs in 24 hours — then you pick one concrete next move | These questions were useless sixty seconds ago. They are not useless now. Picking "send nothing for 1 hour" starts a visible countdown on your dashboard |

The only no-penalty exit is the "I am not safe right now" link. Walking out any other way costs
you 20 CALM and your streak.

**What the Anger tab then shows you** is the part that is not fluff: your average intensity drop,
your success rate, **your triggers ranked by frequency**, and a **24-hour histogram of when your
episodes actually happen** — so you know which hours to defend in your schedule.

---

## 2. Schedule — strict by design

Build the day out of time blocks. Then it enforces itself:

- **The day locks** — explicitly, or automatically the moment the first block starts. While
  strict mode is on, a locked day cannot be edited or deleted. You can still *add*, never remove,
  so the day cannot be quietly rewritten to hide a failure.
- **A block closes only inside its own window** (plus a grace period you set, default 10 minutes).
  Too early is refused. Too late is refused.
- **An untouched block is auto-missed** at `end + grace`: −15 TIME, streak reset, roast on screen.
- **Unplanned time is measured.** Every minute between your first and last block that no block
  covers is counted and shown in red. There is also a `Low value` category for blocks you label
  honestly, so you can see the trash-to-deep-work ratio.
- **Templates** save a day you are happy with and stamp it onto any future day.

Tapping a block opens its detail: window, length, state, and whatever actions are still legal on
it. The day audit beside the axis breaks the hours into deep work, other, low value and unplanned
as one proportional bar. Block boundaries beep and (optionally) fire a desktop notification.

A day with **nothing planned at all** resets the TIME streak. It costs no XP — but it does not pass.

---

## 3. Goals — commitment with teeth

A goal needs a title, a **deadline**, and a **reason**. The reason is mandatory, and it is shown
back to you every single time you miss a task under that goal.

Tasks carry a due date and a weight — **Small (×1) / Real (×3) / Heavy (×5)** — which scales both
the reward and the penalty, so a heavy task cannot be dodged cheaply. Tasks due today are pinned
to your dashboard. Strict mode will not let you delete a task that is already due: do it, or wear
the miss.

### What a miss actually does

Two things, every time:

1. **A roast**, drawn from the tier you chose in Settings — **Coach** (firm, names the cost),
   **Harsh** (blunt, the default), or **Savage** (no mercy). No line repeats until five others
   have been used. Every line in the bank attacks the failure and the excuse, never your worth.
2. **XP comes off that pillar and the streak resets to zero** — shown explicitly as `7 → 0`,
   not hidden.

Miss a goal's own deadline and you take the biggest single penalty in the app: −100 DISCIPLINE.

---

## 4. Rewards

Three independent tracks, each with a level curve and a rank ladder:

| Pillar | Ranks |
|---|---|
| **CALM** | Reactive → Cooling → Composed → Steady → Grounded → Unshakeable |
| **TIME** | Drifting → Slipping → Planned → Scheduled → Sharp → Ruthless |
| **DISCIPLINE** | Talker → Starter → Doer → Consistent → Driven → Relentless |

| Event | Pillar | XP |
|---|---|---|
| Anger procedure completed | CALM | +25 |
| …and intensity dropped by 3 or more | CALM | +15 |
| Walked out of the procedure | CALM | −20 |
| Block finished inside its window | TIME | +10 |
| Day ended at 90%+ of plan | TIME | +40 |
| Block missed | TIME | −15 |
| Task done | DISCIPLINE | +20 × weight |
| Goal completed | DISCIPLINE | +150 |
| Task missed | DISCIPLINE | −30 × weight |
| Goal deadline blown | DISCIPLINE | −100 |

**Two counters per pillar.** `xp` is your score and drives your level. `bank` is what you spend.
Redeeming a reward drains the bank and leaves your level alone — you never get demoted for taking
something you earned. A penalty takes from both.

**You define the rewards yourself**, with your own prices, because only you know what you actually
want. A reward can be paid from one pillar's bank or from any of them.

**Streaks** are the second currency — consecutive days that clear a pillar's daily bar:

- **CALM** — no procedure walked out on (a day with no episodes holds your streak, it does not break it)
- **TIME** — 80% or more of the day's strict blocks closed
- **DISCIPLINE** — every task due that day done

Shown as a 30-day dot strip per pillar on the home screen.

**Anti-farming:** only three anger sessions a day pay out, and XP is never granted for a block or
task closed outside its legal window. Days are settled exactly once — reopening the app after a
week away applies each day's consequences a single time, then tells you what it cost you.

---

## Layout

```
index.html        one page, all views
styles.css        dark theme, one accent colour per pillar
tests.html        127 dependency-free logic assertions
js/store.js       state shape, persistence, date and time helpers
js/ui.js          toasts, the drawer every form lives in, confirm, sound
js/xp.js          the economy: awards, penalties, levels, ranks, streaks
js/roast.js       the three roast tiers
js/anger.js       the SOS state machine and its analytics
js/schedule.js    the strict day and its enforcement sweep
js/goals.js       goals, weighted tasks, settlement
js/rewards.js     the user-defined reward store
js/dashboard.js   the home view
js/app.js         boot, routing, the one-second heartbeat, rollover, data in/out
build-single-file.py   bundles it all into dist/al-moaleg.html
```

`?fastlock=1` in the URL shortens the 90-second lock to 5 seconds. It is a development flag for
testing the flow, it is read from the query string only, and it is never saved.
