/**
 * Volunteer sign-ups backend for awesomemarketers.fi/volunteer/
 *
 * Its own Apps Script project, "Volunteer sign-ups backend", in anna@awesomemarketers.fi:
 *   https://script.google.com/u/0/home/projects/1QzKuS_hxxQGsNkOzKoNtRmf4pDh_Qzr0pbJ4svMLz3yVolzr98gYcyJE/edit
 * Nothing to do with Awesome Meets or the Wall of Love: own project, own sheet.
 * Web app, Execute as: Me (anna@awesomemarketers.fi), Who has access: Anyone.
 * Its /exec URL is wired into ENDPOINT in volunteer/index.html.
 *
 * What it does with each answer:
 *   1. adds a row to the private sheet "Volunteer sign-ups (private)"
 *   2. emails NOTIFY_TO, with Reply-To set to the volunteer, so answering is one click
 *
 * First time only: run setup() once from the editor. It creates the sheet and
 * remembers its id in Script properties (SHEET_ID). Google asks for permission
 * to use Sheets and to send email as you; that screen is Anna's to approve.
 *
 * After ANY change here: paste the file back into the project, save, then
 * Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.
 * Saving alone changes nothing on the live site. The /exec URL stays the same.
 */

var NOTIFY_TO = 'anna@awesomemarketers.fi';
var SHEET_TITLE = 'Volunteer sign-ups (private)';
var MIN_FILL_MS = 4000;   // nobody reads the page and fills the form faster than this

var HEADERS = ['When', 'Name', 'Email', 'LinkedIn', 'Wants to help with', 'Where', 'City', 'Time', 'In their words', 'Replied?', 'Why volunteer', 'What they want to do'];   // the last two since 18 Dec 2026; 'In their words' was the optional note the form had before

function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (!id) {
    var ss = SpreadsheetApp.create(SHEET_TITLE);
    var sh = ss.getSheets()[0];
    sh.setName('Sign-ups');
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    props.setProperty('SHEET_ID', ss.getId());
    id = ss.getId();
  }
  // touching MailApp here makes Google ask for the send-email permission now, not on the first real answer
  Logger.log('Sheet: https://docs.google.com/spreadsheets/d/' + id + '/edit');
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // honeypot: people never see this field, bots fill it in
    if (d.website) return out({ ok: true });

    var elapsed = d.elapsedMs != null ? Number(d.elapsedMs) : null;
    if (elapsed !== null && elapsed >= 0 && elapsed < MIN_FILL_MS) {
      return out({ ok: false, error: 'too fast' });
    }

    var name = clip(d.name, 120).trim();
    var email = clip(d.email, 200).trim();
    if (!name) return out({ ok: false, error: 'name missing' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out({ ok: false, error: 'bad email' });

    var linkedin = clip(d.linkedin, 300).trim();
    var help = (Array.isArray(d.help) ? d.help : []).map(function (h) { return clip(h, 80); }).slice(0, 12).join(', ');
    var where = (Array.isArray(d.where) ? d.where : []).map(function (h) { return clip(h, 80); }).slice(0, 8).join(', ');
    var city = clip(d.city, 80).trim();
    var time = clip(d.time, 80);
    var note = clip(d.note, 2000).trim();

    var why = clip(d.why, 2000).trim();
    var what = clip(d.what, 2000).trim();
    // both are required on the page; a page opened before 18 Dec 2026 doesn't send them at all and still gets through
    if (('why' in d || 'what' in d) && (!why || !what)) return out({ ok: false, error: 'answers missing' });

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet().appendRow([new Date(), name, email, linkedin, help, where, city, time, note, '', why, what]);
    } finally {
      lock.releaseLock();
    }

    // the email is a convenience; the row above is the record, so a mail hiccup never loses an answer
    try {
      MailApp.sendEmail({
        to: NOTIFY_TO,
        replyTo: email,
        name: 'awesomemarketers.fi',
        subject: 'New volunteer: ' + name,
        body: [
          name + ' wants to volunteer with The Awesome Marketers.',
          '',
          'Email: ' + email,
          'LinkedIn: ' + (linkedin || '(not given)'),
          'Wants to help with: ' + (help || '(nothing ticked)'),
          'Where: ' + (where || '(nothing ticked)') + (city ? ' (city: ' + city + ')' : ''),
          'Time: ' + (time || '(not said)'),
          '',
          'Why they want to volunteer:',
          why || '(not asked)',
          '',
          'What they want to do:',
          what || '(not asked)',
          note ? '\nAlso: ' + note : '',
          '',
          'After sending, they were shown your calendar to book a call.',
          '',
          'Hit reply to answer them directly.',
          'All sign-ups: https://docs.google.com/spreadsheets/d/' + sheetId() + '/edit'
        ].join('\n')
      });
    } catch (mailErr) {
      console.error('notify failed: ' + mailErr);
    }

    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function doGet() {
  return out({ ok: true, service: 'volunteers' });
}

function sheetId() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setup() once from the editor first.');
  return id;
}

function sheet() {
  var ss = SpreadsheetApp.openById(sheetId());
  var sh = ss.getSheetByName('Sign-ups') || ss.getSheets()[0];
  if (sh.getLastColumn() < HEADERS.length) sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');   // columns added later
  return sh;
}

function clip(v, n) { return String(v == null ? '' : v).slice(0, n); }

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
