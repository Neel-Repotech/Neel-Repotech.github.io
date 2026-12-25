/**
 * JobFlow AI — 100% Free Mobile Confirmation & HR Email Engine (Google Apps Script)
 *
 * SETUP (takes ~2 minutes, completely free, no WhatsApp fees or servers!):
 * 1. Open your Google Sheet:
 *    https://docs.google.com/spreadsheets/d/18ENI9fXFP8xWiP5jVFFsidhMIVc-iA2QcJewoDZnOXY/edit
 * 2. Click Extensions → Apps Script, delete existing code, paste this file, and Save.
 * 3. Click Project Settings (gear icon) → Script Properties and add:
 *      - SHEET_ID          = 18ENI9fXFP8xWiP5jVFFsidhMIVc-iA2QcJewoDZnOXY
 *      - RESUMES_FOLDER_ID = 1IEV21KKYJ7qnndWmmjGmZRwpx_q8vlw_
 *      - OWNER_EMAIL       = akashrameshneel@gmail.com
 *      - APPROVAL_TOKEN    = (make up any long random password/string)
 * 4. Click Deploy → New deployment → Type: Web app
 *      - Execute as: Me
 *      - Who has access: Anyone (required so GitHub Actions & your phone tap links work;
 *        every action is strictly protected by APPROVAL_TOKEN!)
 * 5. Copy the Web app URL and save it in GitHub Repo Settings → Secrets → Actions:
 *      - APPS_SCRIPT_WEBHOOK_URL = <your Web app URL>
 *      - APPS_SCRIPT_SECRET      = <same APPROVAL_TOKEN>
 */

function getCfg_() {
  const props = PropertiesService.getScriptProperties();
  return {
    sheetId: props.getProperty("SHEET_ID"),
    resumesFolderId: props.getProperty("RESUMES_FOLDER_ID"),
    ownerEmail: props.getProperty("OWNER_EMAIL") || Session.getActiveUser().getEmail(),
    token: props.getProperty("APPROVAL_TOKEN"),
  };
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("JobFlow AI")
    .addItem("Send Approved Rows to HR", "processApprovedRows")
    .addItem("Create Gmail Drafts for SEND_DRAFT Rows", "processDraftRows")
    .addToUi();
}

/**
 * Receives a newly matched job + base64 tailored PDF from GitHub Actions,
 * saves PDF to Google Drive, appends row to Jobs_Queue, and emails you a
 * mobile-friendly 1-tap approval card.
 */
function doPost(e) {
  const cfg = getCfg_();
  let payload;
  try {
    payload = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse_({ ok: false, error: "Invalid JSON" });
  }

  if (!cfg.token || payload.secret !== cfg.token) {
    return jsonResponse_({ ok: false, error: "Unauthorized" });
  }

  const job = payload.job || {};
  let pdfUrl = "";
  let pdfId = "";

  if (payload.pdf_base64 && cfg.resumesFolderId) {
    const folder = DriveApp.getFolderById(cfg.resumesFolderId);
    const bytes = Utilities.base64Decode(payload.pdf_base64);
    const blob = Utilities.newBlob(bytes, "application/pdf", payload.pdf_filename || (job.job_id + ".pdf"));
    const file = folder.createFile(blob);
    pdfId = file.getId();
    pdfUrl = file.getUrl();
  }

  const ss = SpreadsheetApp.openById(cfg.sheetId);
  const sheet = ss.getSheetByName("Jobs_Queue");
  sheet.appendRow([
    job.job_id || "",
    job.date_found || Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd"),
    "PENDING_APPROVAL",
    job.match_score || 0,
    job.company || "",
    job.role_title || "",
    job.location || "",
    job.source || "",
    job.job_url || "",
    job.hr_email || "",
    (job.matched_keywords || []).join(", "),
    (job.missing_keywords || []).join(", "),
    pdfUrl,
    job.tailored_portfolio_url || "",
    job.email_subject || "",
    job.cover_letter || "",
    "",
    "",
  ]);

  sendMobileApprovalEmail_(cfg, job, pdfUrl, pdfId);
  return jsonResponse_({ ok: true, job_id: job.job_id, pdf_url: pdfUrl });
}

/**
 * Handles 1-tap mobile buttons from your Gmail approval email:
 *   ?action=approve&id=JOB_ID&token=SECRET
 *   ?action=draft&id=JOB_ID&token=SECRET
 *   ?action=skip&id=JOB_ID&token=SECRET
 */
function doGet(e) {
  const cfg = getCfg_();
  const params = e.parameter || {};

  if (!cfg.token || params.token !== cfg.token) {
    return htmlCard_("Access Denied", "Invalid or missing approval token.", "#DC2626");
  }

  const jobId = params.id;
  const action = (params.action || "").toLowerCase();
  if (!jobId || !action) {
    return htmlCard_("Missing Parameters", "Job ID or action missing.", "#DC2626");
  }

  const found = findJobRow_(cfg.sheetId, jobId);
  if (!found) {
    return htmlCard_("Job Not Found", "Could not find job ID: " + jobId + " in Jobs_Queue.", "#DC2626");
  }

  const row = found.values;
  const company = row[4];
  const roleTitle = row[5];
  const hrEmail = (row[9] || "").trim();
  const pdfUrl = row[12] || "";
  const subject = row[14] || ("Application: " + roleTitle + " — Akash Neel");
  const coverLetter = row[15] || "";
  const currentStatus = row[2];

  if (action === "skip") {
    found.sheet.getRange(found.rowIndex, 3).setValue("SKIPPED");
    return htmlCard_("Job Skipped", company + " — " + roleTitle + " marked as SKIPPED.", "#475569");
  }

  if (currentStatus === "SENT" && action === "approve") {
    return htmlCard_("Already Sent", "Your application for " + company + " — " + roleTitle + " was already sent.", "#0F766E");
  }

  const attachments = getPdfAttachment_(pdfUrl);

  if (action === "draft") {
    GmailApp.createDraft(hrEmail || "", subject, coverLetter, {
      attachments: attachments,
    });
    found.sheet.getRange(found.rowIndex, 3).setValue("SEND_DRAFT");
    return htmlCard_(
      "Gmail Draft Created",
      "Saved draft for " + company + " — " + roleTitle + (hrEmail ? " (To: " + hrEmail + ")" : " (add HR email in Gmail before sending)") + ".",
      "#0F766E"
    );
  }

  if (action === "approve") {
    if (!hrEmail) {
      GmailApp.createDraft("", subject, coverLetter, { attachments: attachments });
      found.sheet.getRange(found.rowIndex, 3).setValue("SEND_DRAFT");
      return htmlCard_(
        "Saved as Draft (No HR Email Found)",
        "This posting did not list a public HR email. I saved a Gmail draft with your tailored PDF attached — add the recruiter email in Gmail or apply via the job link.",
        "#D97706"
      );
    }

    GmailApp.sendEmail(hrEmail, subject, coverLetter, {
      name: "Akash Neel",
      attachments: attachments,
    });
    found.sheet.getRange(found.rowIndex, 3).setValue("SENT");
    found.sheet.getRange(found.rowIndex, 18).setValue(Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm IST"));
    return htmlCard_(
      "Application Sent!",
      "Email sent to " + hrEmail + " for " + company + " — " + roleTitle + " with your tailored PDF resume attached.",
      "#059669"
    );
  }

  return htmlCard_("Unknown Action", "Action '" + action + "' is not supported.", "#DC2626");
}

function processApprovedRows() {
  const cfg = getCfg_();
  processRowsByStatus_(cfg, "APPROVED", true);
}

function processDraftRows() {
  const cfg = getCfg_();
  processRowsByStatus_(cfg, "SEND_DRAFT", false);
}

function processRowsByStatus_(cfg, targetStatus, sendEmail) {
  const ss = SpreadsheetApp.openById(cfg.sheetId);
  const sheet = ss.getSheetByName("Jobs_Queue");
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (row[2] !== targetStatus) continue;
    const hrEmail = String(row[9] || "").trim();
    const subject = String(row[14] || ("Application: " + row[5] + " — Akash Neel"));
    const body = String(row[15] || "");
    const attachments = getPdfAttachment_(String(row[12] || ""));
    if (sendEmail && hrEmail) {
      GmailApp.sendEmail(hrEmail, subject, body, { name: "Akash Neel", attachments: attachments });
      sheet.getRange(i + 1, 3).setValue("SENT");
      sheet.getRange(i + 1, 18).setValue(Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm IST"));
    } else if (!sendEmail) {
      GmailApp.createDraft(hrEmail, subject, body, { attachments: attachments });
    }
  }
}

function sendMobileApprovalEmail_(cfg, job, pdfUrl, pdfId) {
  const baseUrl = ScriptApp.getService().getUrl();
  const q = "id=" + encodeURIComponent(job.job_id) + "&token=" + encodeURIComponent(cfg.token);
  const approveUrl = baseUrl + "?action=approve&" + q;
  const draftUrl = baseUrl + "?action=draft&" + q;
  const skipUrl = baseUrl + "?action=skip&" + q;

  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const hrLabel = job.hr_email ? esc(job.hr_email) : "Not listed (Save Draft or apply on portal)";

  const htmlBody =
    '<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:16px;color:#0f172a;">' +
    '<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:20px;">' +
    '<div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0f766e;">JobFlow AI · Mobile Approval</div>' +
    '<h2 style="margin:6px 0 4px;font-size:20px;">' + esc(job.role_title) + '</h2>' +
    '<div style="color:#475569;font-size:14px;margin-bottom:14px;"><strong>' + esc(job.company) + '</strong> · ' + esc(job.location) + ' · <strong>' + esc(job.match_score) + '% match</strong></div>' +
    '<p style="font-size:13px;margin:6px 0;"><strong>HR Email:</strong> ' + hrLabel + '</p>' +
    '<p style="font-size:13px;margin:6px 0;"><strong>Matched Skills:</strong> ' + esc((job.matched_keywords || []).join(", ")) + '</p>' +
    (job.missing_keywords && job.missing_keywords.length ? '<p style="font-size:13px;margin:6px 0;color:#64748b;"><strong>Keywords to consider:</strong> ' + esc(job.missing_keywords.join(", ")) + '</p>' : "") +
    '<div style="margin:16px 0;">' +
    '<a href="' + approveUrl + '" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;margin:4px 6px 4px 0;">Approve &amp; Send</a>' +
    '<a href="' + draftUrl + '" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;margin:4px 6px 4px 0;">Save Gmail Draft</a>' +
    '<a href="' + skipUrl + '" style="display:inline-block;background:#e2e8f0;color:#0f172a;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;margin:4px 0;">Skip</a>' +
    '</div>' +
    '<div style="font-size:13px;margin:12px 0;">' +
    '<a href="' + esc(job.job_url) + '" style="color:#0f766e;margin-right:12px;">Open Job Posting →</a>' +
    '<a href="' + esc(job.tailored_portfolio_url) + '" style="color:#0f766e;margin-right:12px;">Tailored Portfolio →</a>' +
    (pdfUrl ? '<a href="' + esc(pdfUrl) + '" style="color:#0f766e;">Tailored PDF Resume →</a>' : "") +
    '</div>' +
    '<div style="background:#f1f5f9;border-radius:8px;padding:12px;margin-top:14px;font-size:12.5px;white-space:pre-wrap;line-height:1.5;">' +
    '<strong>Email Subject:</strong> ' + esc(job.email_subject) + '\n\n' + esc(job.cover_letter) +
    '</div>' +
    '</div></div>';

  const options = {
    htmlBody: htmlBody,
    name: "JobFlow AI",
  };
  if (pdfId) {
    try {
      options.attachments = [DriveApp.getFileById(pdfId).getBlob()];
    } catch (e) {}
  }

  GmailApp.sendEmail(
    cfg.ownerEmail,
    "[Approve " + job.match_score + "%] " + job.company + " — " + job.role_title,
    "Open this email in HTML view to tap Approve & Send, Save Gmail Draft, or Skip.\n\nJob: " + job.job_url + "\n\n" + job.cover_letter,
    options
  );
}

function findJobRow_(sheetId, jobId) {
  const ss = SpreadsheetApp.openById(sheetId);
  const sheet = ss.getSheetByName("Jobs_Queue");
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(jobId)) {
      return { sheet: sheet, rowIndex: i + 1, values: values[i] };
    }
  }
  return null;
}

function getPdfAttachment_(pdfUrl) {
  if (!pdfUrl) return [];
  const m = pdfUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) return [];
  try {
    return [DriveApp.getFileById(m[1]).getBlob()];
  } catch (e) {
    return [];
  }
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function htmlCard_(title, message, accent) {
  const safe = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const page =
    '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>JobFlow AI</title></head>' +
    '<body style="margin:0;background:#f7f8fa;font-family:-apple-system,Segoe UI,Inter,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px;">' +
    '<div style="background:#fff;border:1px solid #e2e8f0;border-top:4px solid ' + accent + ';border-radius:12px;max-width:440px;width:100%;padding:28px;box-shadow:0 8px 24px -12px rgba(15,23,42,.15);">' +
    '<div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:' + accent + ';margin-bottom:8px;">JobFlow AI</div>' +
    '<h1 style="margin:0 0 10px;font-size:22px;color:#0f172a;">' + safe(title) + '</h1>' +
    '<p style="margin:0;font-size:15px;line-height:1.6;color:#475569;">' + safe(message) + '</p>' +
    '</div></body></html>';
  return HtmlService.createHtmlOutput(page).setTitle("JobFlow AI");
}
