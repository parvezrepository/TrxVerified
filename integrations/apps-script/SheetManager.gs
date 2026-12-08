/**
 * TRXVERIFIED — Google Sheets Tab & Header Manager
 *
 * Ensures all 4 operational tabs exist and resolves columns strictly by header name,
 * never by hardcoded column numbers, while preserving all original Google Form columns.
 */

var TABS = {
  FORM_RESPONSES: 'Form Responses',
  INCOMING_TRANSACTIONS: 'Incoming Transactions',
  VERIFICATION_RECORDS: 'Verification Records',
  SUMMARY: 'Summary',
};

var FORM_SYSTEM_COLUMNS = [
  'Submission ID',
  'Verification Status',
  'Verified Amount',
  'Actual Sender Number',
  'Actual Transaction ID',
  'Actual Receiving Account',
  'Verification Method',
  'Verification Reason',
  'Verified At',
  'Payment Status',
  'Due Amount',
  'Last Sync Status',
];

var INCOMING_COLUMNS = [
  'Event ID',
  'Provider',
  'TRX ID',
  'Sender Number',
  'Received Amount',
  'Receiving Account',
  'Transaction Timestamp',
  'Source Type',
  'Match Status',
  'Processing Status',
];

var VERIFICATION_COLUMNS = [
  'Verification ID',
  'Submission ID',
  'Incoming Transaction ID',
  'Submitted TRX ID',
  'Actual TRX ID',
  'Submitted Amount',
  'Verified Amount',
  'Match Result',
  'Verification Status',
  'Verification Reason',
  'Verified At',
];

var SUMMARY_METRICS = [
  'Total Submissions',
  'Total Incoming Transactions',
  'Verified Payments',
  'Pending Payments',
  'Partially Paid Orders',
  'Rejected Transactions',
  'Duplicate Transactions',
  'Unmatched Incoming Transactions',
  'Total Expected Amount',
  'Total Verified Amount',
  'Total Due Amount',
];

function getOrCreateSheet_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

/**
 * Ensures every header in `requiredHeaders` exists on row 1 without modifying
 * existing headers or original form response columns. Returns a header->1-based col map.
 */
function ensureHeaders_(sheet, requiredHeaders) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var existingHeaders = sheet.getLastRow() >= 1
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    : [];

  var headerMap = {};
  var nextCol = 0;

  for (var i = 0; i < existingHeaders.length; i++) {
    var name = String(existingHeaders[i] || '').trim();
    if (name) {
      headerMap[name] = i + 1;
      nextCol = i + 1;
    }
  }

  for (var j = 0; j < requiredHeaders.length; j++) {
    var req = requiredHeaders[j];
    if (!headerMap[req]) {
      nextCol += 1;
      sheet.getRange(1, nextCol).setValue(req).setFontWeight('bold');
      headerMap[req] = nextCol;
    }
  }

  return headerMap;
}

function isSystemTabName_(name) {
  return (
    name === TABS.INCOMING_TRANSACTIONS ||
    name === TABS.VERIFICATION_RECORDS ||
    name === TABS.SUMMARY
  );
}

function getFormResponseSheets_(ss) {
  var sheets = ss.getSheets();
  var result = [];
  for (var i = 0; i < sheets.length; i++) {
    if (!isSystemTabName_(sheets[i].getName())) {
      result.push(sheets[i]);
    }
  }
  return result;
}

/**
 * Initializes all 4 TRXVERIFIED tabs and system-managed columns across any linked
 * Google Form response tabs without breaking existing form bindings.
 */
function setupSpreadsheetStructure() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var formSheets = getFormResponseSheets_(ss);
    if (formSheets.length === 0) {
      formSheets = [getOrCreateSheet_(ss, TABS.FORM_RESPONSES)];
    } else if (formSheets.length === 1 && formSheets[0].getName() === 'Sheet1') {
      formSheets[0].setName(TABS.FORM_RESPONSES);
    }

    for (var i = 0; i < formSheets.length; i++) {
      ensureHeaders_(formSheets[i], FORM_SYSTEM_COLUMNS);
    }

    var incomingSheet = getOrCreateSheet_(ss, TABS.INCOMING_TRANSACTIONS);
    ensureHeaders_(incomingSheet, INCOMING_COLUMNS);

    var verifSheet = getOrCreateSheet_(ss, TABS.VERIFICATION_RECORDS);
    ensureHeaders_(verifSheet, VERIFICATION_COLUMNS);

    var summarySheet = getOrCreateSheet_(ss, TABS.SUMMARY);
    ensureHeaders_(summarySheet, ['Metric', 'Value', 'Last Updated']);
    seedSummaryRows_(summarySheet, formSheets[0].getName());
  } finally {
    lock.releaseLock();
  }
}

function seedSummaryRows_(summarySheet, primaryFormTabName) {
  var existing = summarySheet.getLastRow() > 1
    ? summarySheet.getRange(2, 1, summarySheet.getLastRow() - 1, 1).getValues().map(function (r) {
        return String(r[0]).trim();
      })
    : [];

  var escapedTab = String(primaryFormTabName || TABS.FORM_RESPONSES).replace(/'/g, "''");
  var formulas = {
    'Total Submissions': "=COUNTA('" + escapedTab + "'!A2:A)",
    'Total Incoming Transactions': "=COUNTA('Incoming Transactions'!A2:A)",
  };

  for (var i = 0; i < SUMMARY_METRICS.length; i++) {
    var metric = SUMMARY_METRICS[i];
    if (existing.indexOf(metric) === -1) {
      var row = summarySheet.getLastRow() + 1;
      summarySheet.getRange(row, 1).setValue(metric);
      if (formulas[metric]) {
        summarySheet.getRange(row, 2).setFormula(formulas[metric]);
      } else {
        summarySheet.getRange(row, 2).setValue(0);
      }
      summarySheet.getRange(row, 3).setValue(new Date().toISOString());
    }
  }
}

function generateImmutableSubmissionId_() {
  var datePart = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd');
  var randPart = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
  return 'SUB-' + datePart + '-' + randPart;
}
