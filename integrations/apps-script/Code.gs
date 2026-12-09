/**
 * TRXVERIFIED — Installable Google Form Submit Trigger & Retry Worker
 *
 * Preserves all original Google Form columns, attaches an immutable Submission ID,
 * and delivers normalized payloads safely to the Backend API under ScriptLock.
 */

function readRowAsObject_(sheet, rowIndex) {
  var lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var values = sheet.getRange(rowIndex, 1, 1, lastCol).getValues()[0];
  var rowObj = {};
  var headerMap = {};

  for (var i = 0; i < headers.length; i++) {
    var key = String(headers[i] || '').trim();
    if (key) {
      headerMap[key] = i + 1;
      rowObj[key] = values[i];
    }
  }
  return { rowObj: rowObj, headerMap: headerMap };
}

function pickField_(rowObj, candidates) {
  var keys = Object.keys(rowObj);
  for (var c = 0; c < candidates.length; c++) {
    var target = candidates[c].toLowerCase();
    for (var k = 0; k < keys.length; k++) {
      if (keys[k].toLowerCase() === target) {
        var val = rowObj[keys[k]];
        if (val !== '' && val !== null && val !== undefined) {
          return String(val).trim();
        }
      }
    }
  }
  return '';
}

function parseSheetTimestampIso_(rawVal) {
  if (rawVal instanceof Date) {
    return isNaN(rawVal.getTime()) ? new Date().toISOString() : rawVal.toISOString();
  }
  var text = String(rawVal || '').trim();
  if (!text) return new Date().toISOString();

  // Handle DD/MM/YYYY [HH:mm[:ss]] common in Bangladesh/UK Google Sheets locales
  var dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (dmy) {
    var d = new Date(
      Number(dmy[3]),
      Number(dmy[2]) - 1,
      Number(dmy[1]),
      Number(dmy[4] || 0),
      Number(dmy[5] || 0),
      Number(dmy[6] || 0)
    );
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  var parsed = new Date(text);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function buildSubmissionPayload_(ss, sheet, rowIndex, rowObj, submissionId, defaultProjectCode, fixedAmountFallback) {
  var rawTs = rowObj['Timestamp'] !== undefined ? rowObj['Timestamp'] : rowObj['Form Submission Timestamp'];
  var submittedAt = parseSheetTimestampIso_(rawTs);
  var pickedAmount = pickField_(rowObj, ['Submitted Amount', 'Payment Amount (BDT)', 'Amount']);

  return {
    submissionId: submissionId,
    projectCode:
      pickField_(rowObj, [
        'Payment Purpose / Project',
        'Project / Payment Purpose',
        'Project Code',
        'Project',
      ]) || defaultProjectCode,
    orderReference: pickField_(rowObj, ['Order Reference', 'Order ID']) || null,
    name: pickField_(rowObj, ['Full Name', 'Name']) || 'Unknown Payer',
    email: pickField_(rowObj, ['Gmail Address', 'Email Address', 'Email']) || null,
    customerPhone: pickField_(rowObj, ['Phone Number', 'Mobile Number', 'Mobile', 'Phone']) || null,
    customerIdentifier: pickField_(rowObj, ['Student ID / Customer ID', 'Student ID', 'Customer ID']) || null,
    senderNumber: pickField_(rowObj, ['Sender Number', 'Sender Phone']) || null,
    provider: pickField_(rowObj, ['Payment Method', 'Provider']) || 'OTHER',
    submittedTrxId:
      pickField_(rowObj, [
        'Transaction ID (TRX ID)',
        'Transaction ID / TRX ID',
        'Transaction ID',
        'TRX ID',
      ]) || null,
    submittedAmount: pickedAmount || fixedAmountFallback || '0',
    quantity: Number(pickField_(rowObj, ['Quantity', 'Qty', 'Item Quantity']) || '1') || 1,
    claimedReceiverAccount: pickField_(rowObj, ['Receiving Account', 'Receiver Account']) || null,
    purpose:
      pickField_(rowObj, [
        'Payment Purpose / Project',
        'Project / Payment Purpose',
        'Payment Purpose',
        'Purpose',
      ]) || null,
    screenshotUrl: pickField_(rowObj, ['Payment Screenshot', 'Optional Payment Screenshot', 'Screenshot']) || null,
    googleSheetId: ss.getId(),
    googleSheetTab: sheet.getName(),
    googleSheetRowReference: 'row_' + rowIndex,
    submittedAt: submittedAt,
    formResponseRaw: rowObj,
  };
}

function formatSyncFailure_(res) {
  var msg = res && res.body && res.body.error && res.body.error.message
    ? res.body.error.message
    : (res && res.rawBody ? String(res.rawBody).slice(0, 120) : '');
  return 'FAILED: HTTP ' + res.statusCode + (msg ? ' (' + msg + ')' : '');
}

/**
 * Installable onFormSubmit trigger handler.
 * Configure via Triggers -> Add Trigger -> onFormSubmit -> From spreadsheet -> On form submit.
 */
function onFormSubmit(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var formSheets = getFormResponseSheets_(ss);
    var sheet = (e && e.range) ? e.range.getSheet() : (ss.getSheetByName(TABS.FORM_RESPONSES) || formSheets[0]);
    if (!sheet || isSystemTabName_(sheet.getName())) return;
    var rowIndex = (e && e.range) ? e.range.getRow() : sheet.getLastRow();

    var headerMap = ensureHeaders_(sheet, FORM_SYSTEM_COLUMNS);
    var rowData = readRowAsObject_(sheet, rowIndex);
    var rowObj = rowData.rowObj;

    var existingId = String(rowObj['Submission ID'] || '').trim();
    var submissionId = existingId || generateImmutableSubmissionId_();
    if (!existingId) {
      sheet.getRange(rowIndex, headerMap['Submission ID']).setValue(submissionId);
      SpreadsheetApp.flush();
    }

    var cfg = getIntegrationConfig_();
    var payload = buildSubmissionPayload_(
      ss,
      sheet,
      rowIndex,
      rowObj,
      submissionId,
      cfg.defaultProjectCode,
      cfg.fixedAmount
    );

    try {
      var res = postSubmissionToBackend_(payload);
      if (res.ok) {
        var sub = res.body && res.body.data ? res.body.data.submission : null;
        sheet.getRange(rowIndex, headerMap['Verification Status']).setValue(sub ? sub.verification_status : 'PENDING');
        sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue('SYNCED');
      } else {
        Logger.log('onFormSubmit error for ' + submissionId + ' (project=' + payload.projectCode + '): HTTP ' + res.statusCode + ' ' + res.rawBody);
        sheet.getRange(rowIndex, headerMap['Verification Status']).setValue('PENDING');
        sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue(formatSyncFailure_(res));
      }
    } catch (apiErr) {
      Logger.log('onFormSubmit exception for ' + submissionId + ': ' + apiErr.message);
      sheet.getRange(rowIndex, headerMap['Verification Status']).setValue('PENDING');
      sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue('PENDING_SYNC: ' + apiErr.message);
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * Time-driven retry worker (recommended every 5 minutes).
 * Safely retries rows whose Last Sync Status starts with FAILED or PENDING_SYNC.
 */
function retryPendingSubmissions() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = getFormResponseSheets_(ss);
    if (sheets.length === 0) return;

    var cfg = getIntegrationConfig_();

    for (var s = 0; s < sheets.length; s++) {
      var sheet = sheets[s];
      if (!sheet || sheet.getLastRow() < 2) continue;

      var headerMap = ensureHeaders_(sheet, FORM_SYSTEM_COLUMNS);
      var lastRow = sheet.getLastRow();

      for (var rowIndex = 2; rowIndex <= lastRow; rowIndex++) {
        var statusCell = String(sheet.getRange(rowIndex, headerMap['Last Sync Status']).getValue() || '');
        if (statusCell.indexOf('FAILED') === 0 || statusCell.indexOf('PENDING_SYNC') === 0 || statusCell === '') {
          var rowData = readRowAsObject_(sheet, rowIndex);
          var submissionId = String(rowData.rowObj['Submission ID'] || '').trim() || generateImmutableSubmissionId_();
          sheet.getRange(rowIndex, headerMap['Submission ID']).setValue(submissionId);
          SpreadsheetApp.flush();

          var payload = buildSubmissionPayload_(
            ss,
            sheet,
            rowIndex,
            rowData.rowObj,
            submissionId,
            cfg.defaultProjectCode,
            cfg.fixedAmount
          );
          try {
            var res = postSubmissionToBackend_(payload);
            if (res.ok) {
              var sub = res.body && res.body.data ? res.body.data.submission : null;
              sheet.getRange(rowIndex, headerMap['Verification Status']).setValue(sub ? sub.verification_status : 'PENDING');
              sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue('SYNCED');
              Logger.log('Synced ' + submissionId + ' on ' + sheet.getName());
            } else {
              Logger.log('Retry failed for ' + submissionId + ' (project=' + payload.projectCode + '): HTTP ' + res.statusCode + ' ' + res.rawBody);
              sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue(formatSyncFailure_(res));
            }
          } catch (retryErr) {
            Logger.log('Retry exception for ' + submissionId + ': ' + retryErr.message);
            sheet.getRange(rowIndex, headerMap['Last Sync Status']).setValue('PENDING_SYNC: ' + retryErr.message);
          }
        }
      }
    }
  } finally {
    lock.releaseLock();
  }
}
