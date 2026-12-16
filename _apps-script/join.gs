/**
 * Slack sign-up backend for awesomemarketers.fi/join/
 *
 * Its own Apps Script project, "Slack sign-ups backend", in anna@awesomemarketers.fi:
 *   https://script.google.com/u/0/home/projects/1pmZdOMEKIwuJJeHn3mTyPQJRnphmtuQpUyHC3hlLu2jLnQqPWpZT03Y3/edit
 * Separate from Awesome Meets, the Wall of Love and the volunteer form.
 * Web app, Execute as: Me (anna@awesomemarketers.fi), Who has access: Anyone.
 * /exec URL (in ENDPOINT in join/index.html):
 *   https://script.google.com/macros/s/AKfycbyHF3w7d2gafSanjLik7g83ueoT54iulA2lXyGXXRGt-oUMDq8xVFLl9ZAYJMgkFEQL/exec
 * Private sheet: https://docs.google.com/spreadsheets/d/1cdztaYzOInwEfF9jQcthVi3p-YqwNqbRwifHosswMA0/edit
 * Members tab refresh (only needed for people who join Slack some other way): Slack admin > export
 *   members CSV, keep status Member/Admin/Primary Owner, paste the emails into column A from A2 down.
 *
 * What it does with each sign-up:
 *   1. email already on the "Members" tab  -> answers {status:'member'}; the page sends them to log in
 *   2. based in Finland or elsewhere in Europe -> answers {status:'welcome', link: SLACK_JOIN_LINK}
 *   3. based outside Europe -> answers {status:'review'} and emails NOTIFY_TO (Reply-To = the person)
 * Every sign-up, all three kinds, is a row on the "Sign-ups" tab.
 * The Slack invite link lives only here, so it never sits in the public page source.
 *
 * Members tab: one email per row in column A (header in A1). Matching ignores case and spaces.
 * Everyone who gets the invite link from the form is added to Members automatically (column B says so).
 * Outside-Europe sign-ups are not added: add them by hand once Anna lets them in.
 *
 * First time only: run setup() once from the editor. It creates the private sheet
 * "Slack sign-ups (private)" and stores its id in Script properties (SHEET_ID).
 *
 * After ANY change here: paste the file back into the project, save, then
 * Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.
 */

var NOTIFY_TO = 'anna@awesomemarketers.fi';
var SHEET_TITLE = 'Slack sign-ups (private)';
var SLACK_JOIN_LINK = 'https://app.slack.com/t/awesome-marketers/join/kPg85SKjwwk';
var MIN_FILL_MS = 4000;

var HEADERS = ['When', 'Email', 'LinkedIn', 'Based in', 'Country', 'Marketer?', 'Found us through', 'Looking for', 'Result'];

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
    var m = ss.insertSheet('Members');
    m.appendRow(['Member email']);
    m.setFrozenRows(1);
    m.getRange('A1').setFontWeight('bold');
    props.setProperty('SHEET_ID', ss.getId());
    id = ss.getId();
  }
  Logger.log('Sheet: https://docs.google.com/spreadsheets/d/' + id + '/edit');
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // honeypot: people never see this field, bots fill it in. Say nothing useful back.
    if (d.website) return out({ ok: true, status: 'review' });

    var elapsed = d.elapsedMs != null ? Number(d.elapsedMs) : null;
    if (elapsed !== null && elapsed >= 0 && elapsed < MIN_FILL_MS) {
      return out({ ok: false, error: 'too fast' });
    }

    var email = clip(d.email, 200).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out({ ok: false, error: 'bad email' });
    var place = { finland: 'Finland', europe: 'Elsewhere in Europe', outside: 'Outside Europe' }[d.place];
    if (!place) return out({ ok: false, error: 'place missing' });

    var row = {
      linkedin: clip(d.linkedin, 300).trim(),
      country: clip(d.country, 80).trim(),
      marketer: d.marketer === true || d.marketer === 'true' ? 'Yes' : 'No',
      foundUs: clip(d.foundUs, 1000).trim(),
      lookingFor: clip(d.lookingFor, 2000).trim()
    };

    if (!/linkedin\.com\/./i.test(row.linkedin)) return out({ ok: false, error: 'linkedin missing' });
    if (!row.foundUs || !row.lookingFor) return out({ ok: false, error: 'answers missing' });
    if (d.place === 'outside' && !row.country) return out({ ok: false, error: 'country missing' });

    var status = isMember(email) ? 'member' : (d.place === 'outside' ? 'review' : 'welcome');
    var result = { member: 'Already a member: sent to log in', welcome: 'Got the invite link', review: 'Outside Europe: emailed Anna' }[status];

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      book().getSheetByName('Sign-ups').appendRow([new Date(), email, row.linkedin, place, row.country,
        row.marketer, row.foundUs, row.lookingFor, result]);
      // they got the invite link, so from now on treat them as a member
      if (status === 'welcome') book().getSheetByName('Members').appendRow([email.toLowerCase(), 'Got the link via /join/ ' + Utilities.formatDate(new Date(), 'Europe/Helsinki', 'yyyy-MM-dd')]);
    } finally {
      lock.releaseLock();
    }

    if (status === 'review') {
      try {
        MailApp.sendEmail({
          to: NOTIFY_TO,
          replyTo: email,
          name: 'awesomemarketers.fi',
          subject: 'Slack sign-up from outside Europe: ' + email,
          body: [
            email + ' wants to join the Slack and is based outside Europe' + (row.country ? ' (' + row.country + ')' : '') + '.',
            'They did not get the invite link. If you want them in, reply with it:',
            SLACK_JOIN_LINK,
            '',
            'LinkedIn: ' + (row.linkedin || '(not given)'),
            'Marketer: ' + row.marketer,
            'Found us through: ' + (row.foundUs || '(not said)'),
            'Looking for: ' + (row.lookingFor || '(not said)'),
            '',
            'Hit reply to answer them directly.',
            'All sign-ups: https://docs.google.com/spreadsheets/d/' + sheetId() + '/edit'
          ].join('\n')
        });
      } catch (mailErr) {
        console.error('notify failed: ' + mailErr);
      }
    }

    var reply = { ok: true, status: status };
    if (status === 'welcome') reply.link = SLACK_JOIN_LINK;
    return out(reply);
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function doGet() {
  return out({ ok: true, service: 'slack-join' });
}

function isMember(email) {
  var want = norm(email);
  var sh = book().getSheetByName('Members');
  if (!sh || sh.getLastRow() < 2) return false;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (norm(vals[i][0]) === want) return true;
  }
  return false;
}

function norm(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

function sheetId() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setup() once from the editor first.');
  return id;
}

function book() { return SpreadsheetApp.openById(sheetId()); }

function clip(v, n) { return String(v == null ? '' : v).slice(0, n); }

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
