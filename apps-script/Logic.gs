/**
 * Logic.gs — all the rules of the tracker (scoring, rankings, streaks, badges).
 * No Google services are used in this file, so the same code also runs the preview.
 * You normally never need to edit this file.
 */

var QUESTIONS = [
  { key: 'homework',   label: 'Homework',          icon: '📚', hint: "Did they finish today's homework?" },
  { key: 'studies',    label: 'General Studies',   icon: '🧠', hint: 'Reading, revision or learning beyond homework' },
  { key: 'prayer',     label: 'Prayer',            icon: '🤲', hint: 'Did they pray today?' },
  { key: 'chores',     label: 'Household Chores',  icon: '🏠', hint: 'Helping around the house' },
  { key: 'discipline', label: 'Discipline',        icon: '🎯', hint: 'Behaviour, manners, bedtime, screen time' }
];
var SCORE_OPTIONS = [0, 5, 10];
var DAY_MAX = 50;
var WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/* ---------- date helpers (dates are 'yyyy-MM-dd' strings) ---------- */
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function s2t_(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function t2s_(t) { var d = new Date(t); return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate()); }
function addDays_(s, n) { return t2s_(s2t_(s) + n * 86400000); }
function weekday_(s) { return new Date(s2t_(s)).getUTCDay(); }
function weekStart_(s) { return addDays_(s, -((weekday_(s) + 6) % 7)); } // Monday
function monthStart_(s) { return s.slice(0, 8) + '01'; }

function normalizePin_(p) {
  var s = String(p == null ? '' : p).replace(/\s+/g, '');
  if (/^\d{1,3}$/.test(s)) s = ('0000' + s).slice(-4); // Sheets turns "0503" into 503
  return s;
}

function parseSchoolDays_(str) {
  var set = {};
  String(str || 'Mon, Tue, Wed, Thu, Fri').split(/[,\s]+/).forEach(function (w) {
    var i = WEEKDAYS.indexOf(w.trim().slice(0, 3).toLowerCase());
    if (i >= 0) set[i] = true;
  });
  return set;
}

/* ---------- model ---------- */
// raw = { students:[{id,name,pin,active}], responses:[{date,studentId,homework,...}],
//         holidays:['yyyy-MM-dd'], settings:{...}, today:'yyyy-MM-dd' }
function buildModel_(raw) {
  var st = raw.settings || {};
  var students = raw.students.filter(function (s) { return s.id && s.name && s.active !== false; });
  var byStudent = {};
  var earliest = null;
  raw.responses.forEach(function (r) {
    if (!r.studentId || !r.date) return;
    var total = 0;
    QUESTIONS.forEach(function (q) { total += Number(r[q.key]) || 0; });
    r.total = total;
    byStudent[r.studentId] = byStudent[r.studentId] || {};
    if (!byStudent[r.studentId][r.date]) byStudent[r.studentId][r.date] = r; // first entry wins
    if (!earliest || r.date < earliest) earliest = r.date;
  });
  var holidays = {};
  (raw.holidays || []).forEach(function (d) { if (d) holidays[d] = true; });
  return {
    today: raw.today,
    students: students,
    byStudent: byStudent,
    cfg: {
      className: st['Class name'] || 'Daily Star Tracker',
      teacherWhatsApp: String(st['Teacher WhatsApp'] || '').replace(/\D/g, ''),
      adminPin: normalizePin_(st['Admin PIN']),
      startDate: st['Start date'] || earliest || raw.today,
      schoolDays: parseSchoolDays_(st['School days']),
      holidays: holidays
    }
  };
}

function isSchoolDay_(m, d) {
  return d >= m.cfg.startDate && !!m.cfg.schoolDays[weekday_(d)] && !m.cfg.holidays[d];
}
function schoolDays_(m, from, to) {
  var out = [];
  for (var d = from; d <= to; d = addDays_(d, 1)) if (isSchoolDay_(m, d)) out.push(d);
  return out;
}
function score_(m, id, from, to) {
  var sub = m.byStudent[id] || {}, sum = 0;
  Object.keys(sub).forEach(function (d) { if (d >= from && d <= to) sum += sub[d].total; });
  return sum;
}

var PERIODS = { today: 'Today', week: 'This week', month: 'This month', all: 'All time' };
function rangeFor_(m, period) {
  var t = m.today;
  if (period === 'today') return { from: t, to: t };
  if (period === 'week') return { from: weekStart_(t), to: t };
  if (period === 'month') return { from: monthStart_(t), to: t };
  return { from: m.cfg.startDate, to: t };
}

// Full ranking. Ties share a rank; meId (if given) is listed first among ties.
function board_(m, period, meId) {
  var r = rangeFor_(m, period);
  var rows = m.students.map(function (s) {
    return { id: s.id, name: s.name, score: score_(m, s.id, r.from, r.to) };
  });
  rows.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    if (a.id === meId) return -1;
    if (b.id === meId) return 1;
    return a.name.localeCompare(b.name);
  });
  rows.forEach(function (row) {
    row.rank = 1 + rows.filter(function (x) { return x.score > row.score; }).length;
  });
  // Class average counts only students with at least one check-in in this period.
  var active = rows.filter(function (x) {
    var sub = m.byStudent[x.id] || {};
    return Object.keys(sub).some(function (d) { return d >= r.from && d <= r.to; });
  });
  var sum = active.reduce(function (a, x) { return a + x.score; }, 0);
  return {
    period: period, label: PERIODS[period], from: r.from, to: r.to,
    rows: rows, count: rows.length, submittedCount: active.length,
    avg: active.length ? Math.round(sum / active.length * 10) / 10 : 0,
    maxPossible: schoolDays_(m, r.from, r.to).length * DAY_MAX
  };
}

// What a parent is allowed to see: their own child's points and the class average. No names, no ranks.
function parentBoard_(m, period, meId) {
  var b = board_(m, period, meId);
  var me = b.rows.filter(function (x) { return x.id === meId; })[0];
  return { period: period, label: b.label, avg: b.avg, maxPossible: b.maxPossible, me: me ? me.score : 0 };
}

function streaks_(m, id) {
  var sub = m.byStudent[id] || {}, run = 0, best = 0;
  schoolDays_(m, m.cfg.startDate, m.today).forEach(function (d) {
    if (sub[d]) { run++; if (run > best) best = run; }
    else if (d !== m.today) run = 0; // today not filled yet doesn't break the streak
  });
  return { current: run, best: best };
}

function badges_(m, id) {
  var sub = m.byStudent[id] || {};
  var entries = Object.keys(sub).map(function (d) { return sub[d]; });
  var st = streaks_(m, id);
  var tens = function (k) { return entries.filter(function (e) { return Number(e[k]) === 10; }).length; };

  var perfectWeek = false, aboveWeeks = 0;
  var thisWeek = weekStart_(m.today);
  for (var ws = weekStart_(m.cfg.startDate); ws <= thisWeek; ws = addDays_(ws, 7)) {
    var we = addDays_(ws, 6);
    var days = schoolDays_(m, ws, we);
    if (!days.length) continue;
    if (days[days.length - 1] <= m.today &&
        days.every(function (d) { return sub[d] && sub[d].total === DAY_MAX; })) perfectWeek = true;
    if (ws < thisWeek) {
      var sum = 0, n = 0, mine = 0;
      m.students.forEach(function (s) {
        var subS = m.byStudent[s.id] || {};
        var sc = score_(m, s.id, ws, we);
        if (Object.keys(subS).some(function (d) { return d >= ws && d <= we; })) { sum += sc; n++; }
        if (s.id === id) mine = sc;
      });
      if (n && mine > sum / n) aboveWeeks++;
    }
  }

  function b(id_, icon, name, desc, have, need) {
    var earned = have >= need;
    return { id: id_, icon: icon, name: name, desc: desc, earned: earned,
             progress: earned || need <= 1 ? '' : Math.min(have, need) + '/' + need };
  }
  var list = [
    b('first', '🌱', 'First Step', 'Submit the first check-in', entries.length, 1),
    b('streak5', '🔥', 'On Fire', '5 school days in a row', st.best, 5),
    b('streak10', '⚡', 'Unstoppable', '10 school days in a row', st.best, 10),
    b('streak20', '🏆', 'Legend', '20 school days in a row', st.best, 20),
    b('perfectDay', '⭐', 'Perfect Day', 'Score 50/50 in a day', entries.some(function (e) { return e.total === DAY_MAX; }) ? 1 : 0, 1),
    b('perfectWeek', '💎', 'Perfect Week', '50/50 every school day of a week', perfectWeek ? 1 : 0, 1),
    b('homework', '📚', 'Homework Hero', 'Full marks in homework on 10 days', tens('homework'), 10),
    b('studies', '🧠', 'Knowledge Seeker', 'Full marks in studies on 10 days', tens('studies'), 10),
    b('prayer', '🤲', 'Prayer Star', 'Full marks in prayer on 10 days', tens('prayer'), 10),
    b('chores', '🏠', 'Helping Hand', 'Full marks in chores on 10 days', tens('chores'), 10),
    b('discipline', '🎯', 'Discipline Champ', 'Full marks in discipline on 10 days', tens('discipline'), 10),
    b('aboveAvg', '🚀', 'Above Average', 'Finish 4 weeks above the class average', aboveWeeks, 4)
  ];
  return list;
}

function history_(m, id, n) {
  var sub = m.byStudent[id] || {}, out = [];
  for (var d = m.today; out.length < n && d >= m.cfg.startDate; d = addDays_(d, -1)) {
    if (isSchoolDay_(m, d)) out.unshift({ date: d, total: sub[d] ? sub[d].total : null });
  }
  return out;
}

function answersOf_(e) {
  if (!e) return null;
  var a = { total: e.total };
  QUESTIONS.forEach(function (q) { a[q.key] = Number(e[q.key]) || 0; });
  return a;
}

/* ---------- views ---------- */
function dashboard_(m, id) {
  var s = m.students.filter(function (x) { return x.id === id; })[0];
  var st = streaks_(m, id);
  var boards = {};
  Object.keys(PERIODS).forEach(function (p) { boards[p] = parentBoard_(m, p, id); });
  return {
    role: 'parent',
    className: m.cfg.className,
    teacherWhatsApp: m.cfg.teacherWhatsApp,
    today: m.today,
    isSchoolDay: isSchoolDay_(m, m.today),
    questions: QUESTIONS,
    student: { id: s.id, name: s.name },
    todayEntry: answersOf_((m.byStudent[id] || {})[m.today]),
    streak: st.current, bestStreak: st.best,
    totalPoints: score_(m, id, '0000-00-00', m.today),
    badges: badges_(m, id),
    history: history_(m, id, 10),
    boards: boards
  };
}

function pinWarnings_(m) {
  var seen = {}, out = [];
  m.students.forEach(function (s) {
    if (!s.pin) { out.push(s.name + ' has no PIN yet.'); return; }
    (seen[s.pin] = seen[s.pin] || []).push(s.name);
  });
  Object.keys(seen).forEach(function (p) {
    if (seen[p].length > 1) out.push('PIN ' + p + ' is shared by ' + seen[p].join(' & ') + '. Give each a different PIN.');
    if (p === m.cfg.adminPin) out.push('PIN ' + p + ' is the same as the Admin PIN.');
  });
  return out;
}

function adminView_(m) {
  var boards = {};
  Object.keys(PERIODS).forEach(function (p) {
    var b = board_(m, p);
    b.rows.forEach(function (r) { r.streak = streaks_(m, r.id).current; });
    boards[p] = b;
  });
  var done = [], missing = [];
  m.students.forEach(function (s) {
    ((m.byStudent[s.id] || {})[m.today] ? done : missing).push(s.name);
  });
  return {
    role: 'admin', className: m.cfg.className, today: m.today,
    isSchoolDay: isSchoolDay_(m, m.today),
    submitted: done.length, total: m.students.length, missing: missing,
    warnings: pinWarnings_(m), boards: boards
  };
}

/* ---------- actions ---------- */
function identify_(m, pin) {
  pin = normalizePin_(pin);
  if (!pin) throw new Error('Please enter a PIN.');
  if (m.cfg.adminPin && pin === m.cfg.adminPin) return { role: 'admin' };
  var hits = m.students.filter(function (s) { return s.pin === pin; });
  if (hits.length === 1) return { role: 'parent', id: hits[0].id };
  if (hits.length > 1) throw new Error('This PIN is shared by more than one student. Please message the teacher.');
  throw new Error("That PIN didn't match. Check the day and month (DDMM) or message the teacher.");
}

function handleLogin_(raw, pin) {
  var m = buildModel_(raw);
  var who = identify_(m, pin);
  return who.role === 'admin' ? adminView_(m) : dashboard_(m, who.id);
}

// Returns { entry, view }. The caller saves `entry`.
function handleSubmit_(raw, pin, answers) {
  var m = buildModel_(raw);
  var who = identify_(m, pin);
  if (who.role !== 'parent') throw new Error('The teacher login cannot submit check-ins.');
  if (!isSchoolDay_(m, m.today)) throw new Error('Today is not a school day, so no check-in is needed.');
  if ((m.byStudent[who.id] || {})[m.today]) throw new Error("Today's check-in was already submitted. Message the teacher if something needs fixing.");
  var s = m.students.filter(function (x) { return x.id === who.id; })[0];
  var entry = { date: m.today, studentId: s.id, studentName: s.name };
  QUESTIONS.forEach(function (q) {
    var v = Number(answers && answers[q.key]);
    if (SCORE_OPTIONS.indexOf(v) < 0) throw new Error('Please answer all 5 questions.');
    entry[q.key] = v;
  });
  raw.responses.push(entry);
  return { entry: entry, view: dashboard_(buildModel_(raw), s.id) };
}
