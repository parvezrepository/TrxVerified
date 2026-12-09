/**
 * TRXVERIFIED — Signed HTTPS Backend Client for Google Apps Script
 *
 * Reads configuration exclusively from Script Properties:
 *   - BACKEND_URL (e.g. https://trxverified.vercel.app)
 *   - WEBHOOK_SECRET (shared HMAC-SHA256 secret)
 *   - DEFAULT_PROJECT_CODE (e.g. UNIV_FEST_2026)
 */

function bytesToHex_(bytes) {
  return bytes
    .map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function getIntegrationConfig_() {
  var props = PropertiesService.getScriptProperties();
  var backendUrl = (props.getProperty('BACKEND_URL') || '').replace(/\/+$/, '');
  var webhookSecret = props.getProperty('WEBHOOK_SECRET') || '';
  var defaultProjectCode = props.getProperty('DEFAULT_PROJECT_CODE') || 'GENERAL_SERVICE';
  var fixedAmount = (props.getProperty('FIXED_AMOUNT') || '').trim();

  if (!backendUrl || !webhookSecret) {
    throw new Error('Missing BACKEND_URL or WEBHOOK_SECRET in Script Properties');
  }

  return {
    backendUrl: backendUrl,
    webhookSecret: webhookSecret,
    defaultProjectCode: defaultProjectCode,
    fixedAmount: fixedAmount,
  };
}

/**
 * Sends a normalized submission payload to POST /api/submissions with HMAC-SHA256 signature.
 */
function postSubmissionToBackend_(payload) {
  var cfg = getIntegrationConfig_();
  var rawBody = JSON.stringify(payload);
  var timestampMs = String(Date.now());
  var signingInput = timestampMs + '.' + rawBody;
  var signatureBytes = Utilities.computeHmacSha256Signature(signingInput, cfg.webhookSecret);
  var signatureHex = bytesToHex_(signatureBytes);

  var response = UrlFetchApp.fetch(cfg.backendUrl + '/api/submissions', {
    method: 'post',
    contentType: 'application/json',
    payload: rawBody,
    muteHttpExceptions: true,
    headers: {
      'X-Apps-Script-Timestamp': timestampMs,
      'X-Apps-Script-Signature': signatureHex,
    },
  });

  var statusCode = response.getResponseCode();
  var bodyText = response.getContentText();
  var parsed = null;
  try {
    parsed = JSON.parse(bodyText);
  } catch (err) {
    parsed = null;
  }

  return {
    ok: statusCode >= 200 && statusCode < 300 && parsed && parsed.success === true,
    statusCode: statusCode,
    body: parsed,
    rawBody: bodyText,
  };
}
