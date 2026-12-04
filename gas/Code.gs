/**
 * ==============================================================================
 * MILL MANAGEMENT SYSTEM (MEALORA) - GMAIL DELIVERY & SCHEDULE MONITOR
 * ==============================================================================
 *
 * Unified Gmail reporting engine using Google Apps Script (MailApp) + Next.js.
 *
 * ARCHITECTURE:
 * 1. Next.js (/api/cron/weekly-report & /api/admin/dispatch-reports) is the
 *    SINGLE source of truth for balance calculations (including adjustments and
 *    opening balances), HTML templates, and atomic duplicate suppression.
 * 2. Google Apps Script acts purely as:
 *    - The Gmail MailApp transport (`action: "send_single_email"` via doPost)
 *    - An optional 5-minute dynamic schedule pinger (`checkAndDispatchScheduledReports`)
 *      that invokes Next.js `/api/cron/weekly-report`.
 *
 * IMPORTANT:
 * - Never call legacy Supabase Edge Function `hyper-action` from GAS triggers;
 *   that caused duplicate reports with outdated lifetime-only calculations.
 */

// ==============================================================================
// 1. CONFIGURATION
// ==============================================================================

var DEFAULT_APP_BASE_URL = "https://mill-management-delta.vercel.app";
var FALLBACK_APP_BASE_URL = "https://mill-management-team-alpha-8934.vercel.app";
var DEFAULT_REPORT_SECRET = "mill_sec_9e21a4f08c3d7b6a12e5f804";

/**
 * Returns script properties with safe defaults matching the Next.js deployment.
 */
function getConfig() {
  var props = PropertiesService.getScriptProperties();
  var appBaseUrl = (props.getProperty("APP_BASE_URL") || DEFAULT_APP_BASE_URL).trim().replace(/\/$/, "");
  var sharedSecret = (props.getProperty("REPORT_SHARED_SECRET") || DEFAULT_REPORT_SECRET).trim();
  var adminTestEmail = (props.getProperty("ADMIN_TEST_EMAIL") || Session.getActiveUser().getEmail() || "").trim();

  return {
    appBaseUrl: appBaseUrl,
    fallbackAppBaseUrl: FALLBACK_APP_BASE_URL,
    sharedSecret: sharedSecret,
    adminTestEmail: adminTestEmail,
  };
}

/**
 * Invokes the Next.js cron/test endpoint with automatic alias fallback on 404 or network failure.
 */
function invokeNextCronEndpoint(extraQuery) {
  var config = getConfig();
  var query = "?secret=" + encodeURIComponent(config.sharedSecret) + (extraQuery || "");
  var primaryUrl = config.appBaseUrl + "/api/cron/weekly-report" + query;
  var fallbackUrl = config.fallbackAppBaseUrl + "/api/cron/weekly-report" + query;

  var response;
  try {
    response = UrlFetchApp.fetch(primaryUrl, { muteHttpExceptions: true });
    if (response.getResponseCode() === 404 && primaryUrl !== fallbackUrl) {
      Logger.log("Primary URL returned 404, falling back to secondary alias...");
      response = UrlFetchApp.fetch(fallbackUrl, { muteHttpExceptions: true });
    }
  } catch (err) {
    Logger.log("⚠️ Primary URL error (" + err.toString() + "), trying fallback alias...");
    response = UrlFetchApp.fetch(fallbackUrl, { muteHttpExceptions: true });
  }

  var statusCode = response.getResponseCode();
  var bodyText = response.getContentText();
  Logger.log("Next.js Cron Response [" + statusCode + "]: " + bodyText);

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error("Next.js endpoint error [" + statusCode + "]: " + bodyText);
  }

  return JSON.parse(bodyText);
}

// ==============================================================================
// 2. MAIN REPORTING WORKFLOW (Unified Next.js Engine)
// ==============================================================================

/**
 * Delegates weekly report dispatch to the unified Next.js cron endpoint.
 * Legacy `sendWeeklyReports` triggers are automatically migrated to the
 * 5-minute dynamic monitor trigger (`checkAndDispatchScheduledReports`).
 *
 * @param {boolean} isManualRun - Set to true when executed manually.
 * @param {boolean} forceSend - Set to true to bypass today's duplicate lock.
 */
function sendWeeklyReports(isManualRun, forceSend) {
  Logger.log("=== [START] Mill Weekly Reporting Engine (Unified Next.js) ===");

  var isManual = typeof isManualRun === "boolean" ? isManualRun : false;
  var isForce = typeof forceSend === "boolean" ? forceSend : false;

  var remainingQuota = MailApp.getRemainingDailyQuota();
  Logger.log("Current Gmail daily quota remaining: " + remainingQuota + " emails");

  if (remainingQuota < 5) {
    Logger.log("❌ Error: Insufficient Gmail sending quota (" + remainingQuota + " left). Aborting.");
    return { status: "error", message: "Insufficient Gmail quota" };
  }

  // Self-heal: if an old legacy Friday trigger called sendWeeklyReports automatically,
  // migrate it to the dynamic monitor trigger so duplicate legacy runs stop permanently.
  if (!isManual && hasLegacyWeeklyTrigger()) {
    Logger.log("🔄 Migrating legacy sendWeeklyReports trigger to dynamic monitor trigger...");
    setupScheduledMonitorTrigger();
  }

  var extraQuery = isManual || isForce ? "&force=true" : "";
  var result = invokeNextCronEndpoint(extraQuery);
  Logger.log("=== [COMPLETE] Status: " + (result.status || "ok") + " ===");
  return result;
}

// ==============================================================================
// 3. SAFE TESTING & MANUAL ACTIONS (Run from GAS Editor toolbar)
// ==============================================================================

/**
 * SAFE TEST 1: Check Gmail quota and configuration.
 * Does NOT send any emails.
 */
function verifyConfiguration() {
  Logger.log("=== [TEST] Verifying Configuration & Connectivity ===");
  try {
    var config = getConfig();
    Logger.log("✅ APP_BASE_URL: " + config.appBaseUrl);
    Logger.log("✅ REPORT_SHARED_SECRET: Configured (length: " + config.sharedSecret.length + " chars)");
    Logger.log("✅ ADMIN_TEST_EMAIL: " + config.adminTestEmail);

    var quota = MailApp.getRemainingDailyQuota();
    Logger.log("✅ Gmail Sending Quota Remaining: " + quota + " emails/day");

    var triggers = ScriptApp.getProjectTriggers();
    Logger.log("Active Triggers (" + triggers.length + "):");
    for (var i = 0; i < triggers.length; i++) {
      Logger.log(" - " + triggers[i].getHandlerFunction() + " (" + triggers[i].getEventType() + ")");
    }

    Logger.log("✅ Configuration verification PASSED.");
    return true;
  } catch (err) {
    Logger.log("❌ Configuration check FAILED: " + err.toString());
    return false;
  }
}

/**
 * SAFE TEST 2: Send a sample Member Report & Group Ledger Report to the ADMIN ONLY.
 */
function sendTestEmail(overrideEmail) {
  Logger.log("=== [TEST] Sending Preview Email to Admin ===");
  var config = getConfig();
  var targetEmail = (overrideEmail || config.adminTestEmail || "").trim();

  if (!targetEmail) {
    throw new Error("Missing ADMIN_TEST_EMAIL for test preview.");
  }

  Logger.log("Target test recipient: " + targetEmail);
  var data = invokeNextCronEndpoint("&mode=test&testEmail=" + encodeURIComponent(targetEmail));
  var reports = data.reports || [];

  for (var i = 0; i < reports.length; i++) {
    var report = reports[i];
    Logger.log("Dispatching test sample: " + report.subject);
    var textBody = report.textBody || report.body || "This is a test preview from Mealora.";
    MailApp.sendEmail({
      to: targetEmail,
      subject: report.subject,
      body: textBody,
      htmlBody: report.htmlBody,
      name: "Mealora [TEST]",
    });
  }

  Logger.log("✅ Test reports dispatched successfully to: " + targetEmail);
}

/**
 * MANUAL SEND: Manually dispatch this week's reports right now via Next.js.
 */
function sendWeeklyReportsManually() {
  Logger.log("=== [MANUAL RUN] Initiating on-demand report send ===");
  return sendWeeklyReports(true, true);
}

/**
 * MANUAL FORCE SEND: Dispatches this week's reports even if already sent today.
 */
function forceSendWeeklyReportsManually() {
  Logger.log("=== [MANUAL FORCE RUN] Overriding duplicate prevention ===");
  return sendWeeklyReports(true, true);
}

/**
 * Utility to check remaining daily email quota.
 */
function checkGmailQuota() {
  var quota = MailApp.getRemainingDailyQuota();
  Logger.log("Remaining daily Gmail quota: " + quota + " emails.");
  return quota;
}

// ==============================================================================
// 4. AUTOMATIC TRIGGER MANAGEMENT (Dynamic Schedule Monitor)
// ==============================================================================

function hasLegacyWeeklyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "sendWeeklyReports") {
      return true;
    }
  }
  return false;
}

/**
 * Recommended Trigger:
 * Sets up a dynamic 5-minute monitor trigger.
 * It checks the user-configured `weekly_report_day` and `weekly_report_time`
 * via Next.js `/api/cron/weekly-report` with atomic locking and duplicate protection.
 */
function setupScheduledMonitorTrigger() {
  Logger.log("=== Setting up Dynamic Schedule Monitor Trigger (Every 5 Minutes) ===");
  removeWeeklyTrigger();

  ScriptApp.newTrigger("checkAndDispatchScheduledReports")
    .timeBased()
    .everyMinutes(5)
    .create();

  Logger.log("✅ Dynamic monitor trigger registered (runs every 5 minutes).");
}

/**
 * Dynamic scheduled monitor handler.
 * Pings Next.js `/api/cron/weekly-report` safely with duplicate locking.
 */
function checkAndDispatchScheduledReports() {
  Logger.log("=== [DYNAMIC CRON CHECK] Inspecting Scheduled Time ===");
  try {
    invokeNextCronEndpoint("");
  } catch (err) {
    Logger.log("⚠️ Error pinging Next.js cron: " + err.toString());
  }
}

/**
 * Deprecated alias kept so running `setupWeeklyTrigger` installs the safe
 * dynamic monitor trigger instead of the legacy `sendWeeklyReports` trigger.
 */
function setupWeeklyTrigger() {
  Logger.log("ℹ️ setupWeeklyTrigger() is deprecated; installing dynamic monitor trigger instead.");
  setupScheduledMonitorTrigger();
}

/**
 * Removes all active triggers for weekly reporting and dynamic monitors.
 */
function removeWeeklyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < triggers.length; i++) {
    var fn = triggers[i].getHandlerFunction();
    if (fn === "sendWeeklyReports" || fn === "checkAndDispatchScheduledReports") {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  Logger.log("Removed " + removed + " existing trigger(s).");
  return removed;
}

// ==============================================================================
// 5. WEB APP HTTP ENDPOINTS (Used by Next.js to send emails via MailApp)
// ==============================================================================

function doPost(e) {
  try {
    var secretHeader = e && e.parameter ? e.parameter.secret : "";
    var body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    var secret = body.secret || secretHeader;
    var config = getConfig();

    if (secret !== config.sharedSecret) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, error: "Unauthorized" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var action = body.action || "";
    var result;

    if (action === "send_single_email") {
      if (!body.to || !body.subject || !body.htmlBody) {
        throw new Error("Missing required fields (to, subject, or htmlBody) in payload");
      }
      var targetTo = String(body.to).trim();
      var textBody = body.body || body.textBody || "Your Mealora Statement is attached in HTML.";
      MailApp.sendEmail({
        to: targetTo,
        subject: body.subject,
        body: textBody,
        htmlBody: body.htmlBody,
        name: body.senderName || "Mealora Mess Management",
      });
      result = { success: true, action: "send_single_email", recipient: targetTo };
    } else if (action === "test_preview") {
      var targetEmail = body.targetEmail || config.adminTestEmail;
      sendTestEmail(targetEmail);
      result = { success: true, action: "test_preview", targetEmail: targetEmail };
    } else if (action === "setup_trigger") {
      setupScheduledMonitorTrigger();
      result = {
        success: true,
        action: "setup_trigger",
        message: "Dynamic monitor trigger registered successfully (every 5 minutes) and legacy triggers removed.",
      };
    } else if (action === "remove_triggers") {
      var removedCount = removeWeeklyTrigger();
      result = { success: true, action: "remove_triggers", removed: removedCount };
    } else if (action === "ping_cron") {
      checkAndDispatchScheduledReports();
      result = { success: true, action: "ping_cron", message: "Pinged Next.js cron from Google Apps Script." };
    } else if (action === "send_weekly") {
      var force = body.force !== undefined ? Boolean(body.force) : false;
      result = sendWeeklyReports(true, force);
    } else {
      return ContentService.createTextOutput(
        JSON.stringify({ success: false, error: "Unknown action: " + action })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ success: true, result: result }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "online",
    service: "Mill Manager Gmail Reporting Engine",
    time: new Date().toISOString(),
  })).setMimeType(ContentService.MimeType.JSON);
}
