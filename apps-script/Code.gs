/**
 * Code.gs — connects the tracker to this Google Sheet.
 * Tabs used: Students, Responses, Holidays, Settings (created by "⭐ Tracker → Set up / repair tabs").
 */

var TZ = 'Asia/Kolkata';
var RESPONSE_HEADERS = ['Submitted at', 'Date', 'Student ID', 'Student name',
  'Homework', 'General Studies', 'Prayer', 'Household Chores', 'Discipline', 'Total'];

/* ---------- web API (the website on GitHub Pages calls this) ---------- */
var API = { apiConfig: apiConfig, apiLogin: apiLogin, apiSubmit: apiSubmit };

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (!API[req.fn]) throw new Error('Unknown request.');
    out = { ok: true, data: API[req.fn].apply(null, req.args || []) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, status: 'Star Tracker API is running' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function apiConfig() {
  return { className: readSettings_()['Class name'] || 'Daily Star Tracker' };
}

function apiLogin(pin) {
  return handleLogin_(loadRaw_(), pin);
}

function apiSubmit(pin, answers) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000); // one submission at a time, so a double-tap can't create two rows
  try {
    var res = handleSubmit_(loadRaw_(), pin, answers);
    var e = res.entry;
    var sh = sheet_('Responses');
    var row = sh.getLastRow() + 1;
    sh.getRange(row, 2).setNumberFormat('@');
    sh.getRange(row, 1, 1, 10).setValues([[
      Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), e.date, e.studentId, e.studentName,
      e.homework, e.studies, e.prayer, e.chores, e.discipline,
      e.homework + e.studies + e.prayer + e.chores + e.discipline
    ]]);
    sh.getRange(row, 10).setFormula('=SUM(E' + row + ':I' + row + ')');
    SpreadsheetApp.flush();
    return res.view;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- reading the sheet ---------- */
function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('The "' + name + '" tab is missing. Run ⭐ Tracker → Set up / repair tabs.');
  return sh;
}

function rows_(name) {
  var v = sheet_(name).getDataRange().getValues();
  v.shift();
  return v;
}

function cellDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v || '').trim();
  var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/); // dd/mm/yyyy
  if (m) return m[3] + '-' + pad2_(+m[2]) + '-' + pad2_(+m[1]);
  return s;
}

function readSettings_() {
  var out = {};
  rows_('Settings').forEach(function (r) {
    var k = String(r[0]).trim();
    if (!k) return;
    out[k] = k === 'Start date' ? cellDate_(r[1]) : r[1];
  });
  return out;
}

function loadRaw_() {
  return {
    today: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'),
    settings: readSettings_(),
    students: rows_('Students').map(function (r) {
      return {
        id: String(r[0]).trim(),
        name: String(r[1]).trim(),
        pin: normalizePin_(r[2]),
        active: String(r[3]).trim().toLowerCase() !== 'no'
      };
    }),
    responses: rows_('Responses').map(function (r) {
      return {
        date: cellDate_(r[1]), studentId: String(r[2]).trim(),
        homework: r[4], studies: r[5], prayer: r[6], chores: r[7], discipline: r[8]
      };
    }),
    holidays: rows_('Holidays').map(function (r) { return cellDate_(r[0]); })
  };
}

/* ---------- sheet menu & setup ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('⭐ Tracker')
    .addItem('Set up / repair tabs', 'setup')
    .addItem('Check PINs', 'checkPins')
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);

  var students = ensureSheet_(ss, 'Students', ['Student ID', 'Student name', 'PIN (DDMM)', 'Active (Yes/No)']);
  if (students.getLastRow() === 1) {
    var rows = [];
    for (var i = 1; i <= 21; i++) rows.push(['S' + pad2_(i), '', '', 'Yes']);
    students.getRange(2, 1, rows.length, 4).setValues(rows);
  }
  students.getRange('C:C').setNumberFormat('@'); // keeps 0503 from becoming 503
  students.setColumnWidth(2, 220);

  var resp = ensureSheet_(ss, 'Responses', RESPONSE_HEADERS);
  resp.getRange('B:B').setNumberFormat('@');
  resp.setColumnWidth(1, 160);

  var hol = ensureSheet_(ss, 'Holidays', ['Date (DD/MM/YYYY)', 'Reason']);
  hol.getRange('A:A').setNumberFormat('dd/mm/yyyy');
  hol.setColumnWidth(1, 160);

  var set = ensureSheet_(ss, 'Settings', ['Setting', 'Value', 'Notes']);
  var have = {};
  set.getDataRange().getValues().forEach(function (r) { have[String(r[0]).trim()] = true; });
  var adminPin = String(Math.floor(100000 + Math.random() * 900000));
  var defaults = [
    ['Class name', 'Daily Star Tracker', 'Shown at the top of the website'],
    ['Teacher WhatsApp', '', 'With country code, no + or spaces, e.g. 919876543210'],
    ['School days', 'Mon, Tue, Wed, Thu, Fri, Sat', 'Days that count. Remove Sat if Saturday is off'],
    ['Start date', Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy'), 'Streaks and "All time" count from here'],
    ['Admin PIN', adminPin, 'Opens the teacher view with the full ranking. Keep it private']
  ];
  defaults.forEach(function (d) { if (!have[d[0]]) set.appendRow(d); });
  set.getRange('B:B').setNumberFormat('@');
  set.setColumnWidth(1, 150); set.setColumnWidth(2, 260); set.setColumnWidth(3, 380);

  var sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && sheet1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sheet1);

  SpreadsheetApp.getUi().alert('Tabs are ready ✅\n\n1. Fill student names and PINs in "Students".\n' +
    '2. Check "Settings" (your Admin PIN is there).\n3. Run ⭐ Tracker → Check PINs.');
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#0f5c55').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function checkPins() {
  var m = buildModel_(loadRaw_());
  var w = pinWarnings_(m);
  SpreadsheetApp.getUi().alert(w.length ? 'Please fix:\n\n• ' + w.join('\n• ')
    : 'All ' + m.students.length + ' students have their own PIN ✅');
}
