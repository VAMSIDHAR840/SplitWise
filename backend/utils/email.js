const { Resend } = require("resend");

class EmailDeliveryError extends Error {}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const cleanHeaderValue = (value) => String(value).replace(/[\r\n]/g, " ");
const isValidEmail = (value) =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const getFrontendUrl = () => {
  const configuredUrl = process.env.FRONTEND_URL?.trim() || process.env.CLIENT_URL?.trim();
  if (!configuredUrl) {
    throw new EmailDeliveryError("Frontend URL is not configured. Set FRONTEND_URL.");
  }

  let url;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new EmailDeliveryError("FRONTEND_URL must be an absolute HTTP or HTTPS URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new EmailDeliveryError("FRONTEND_URL must be an absolute HTTP or HTTPS base URL.");
  }

  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
};

const sendEmail = async ({ to, subject, text, html }) => {
  const missing = ["RESEND_API_KEY", "RESEND_FROM"].filter(
    (key) => !process.env[key]?.trim()
  );
  if (missing.length) {
    throw new EmailDeliveryError(
      `Email delivery is not configured. Set ${missing.join(", ")}.`
    );
  }

  const resend = new Resend(process.env.RESEND_API_KEY.trim());
  try {
    const { error } = await resend.emails.send({
      from: process.env.RESEND_FROM.trim(),
      to,
      subject: cleanHeaderValue(subject),
      text,
      html,
    });
    if (error) {
      throw new EmailDeliveryError(`Email delivery failed: ${error.message}`);
    }
  } catch (err) {
    if (err instanceof EmailDeliveryError) throw err;
    throw new EmailDeliveryError(`Email delivery failed: ${err.message}`);
  }
};

const sendGroupInvite = async ({ to, inviterName, groupName, requiresSignup = false }) => {
  const clientUrl = getFrontendUrl();
  const safeInviterName = escapeHtml(inviterName);
  const safeGroupName = escapeHtml(groupName);
  const safeClientUrl = escapeHtml(clientUrl);
  const recipientInstructions = requiresSignup
    ? `Create an account or sign in at ${clientUrl} using ${to}. Your pending invitation will appear in the app.\n\nThis invitation expires in 7 days.`
    : `Sign in at ${clientUrl} using this email address and accept the invitation from the Invitations panel.`;
  const htmlInstructions = requiresSignup
    ? `Create an account or sign in using <strong>${escapeHtml(to)}</strong>. Your pending invitation will appear in the app and expires in 7 days.`
    : "Sign in and accept this invitation from the Invitations panel.";

  await sendEmail({
    to,
    subject: `${inviterName} invited you to ${groupName}`,
    text: `${inviterName} invited you to join "${groupName}" on Splitwise.\n\n${recipientInstructions}`,
    html: `<p>${safeInviterName} invited you to join <strong>${safeGroupName}</strong> on Splitwise.</p><p>${htmlInstructions}</p><p><a href="${safeClientUrl}">Open Splitwise</a></p>`,
  });
};

const sendPasswordResetEmail = async ({ to, token }) => {
  const resetUrl = `${getFrontendUrl()}/reset-password/${encodeURIComponent(token)}`;
  const safeResetUrl = escapeHtml(resetUrl);

  await sendEmail({
    to,
    subject: "Reset your Splitwise password",
    text: `We received a request to reset the password for your Splitwise account.\n\nReset your password using this link: ${resetUrl}\n\nThis link expires in 1 hour and can only be used once. If you did not request a reset, you can ignore this email.`,
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0;padding:24px;background:#f3f7f3;font-family:Arial,sans-serif;color:#17352b"><div style="max-width:560px;margin:0 auto;padding:24px;background:#fff;border:1px solid #e3ebe5;border-radius:12px"><p style="margin:0 0 8px;color:#18845b;font-size:12px;font-weight:bold;letter-spacing:2px">SPLITWISE</p><h1 style="margin:0 0 20px;font-size:22px">Reset your password</h1><p>We received a request to reset your Splitwise password.</p><p style="margin:24px 0"><a href="${safeResetUrl}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#167a57;color:#fff;text-decoration:none;font-weight:bold">Choose a new password</a></p><p>This link expires in 1 hour and can only be used once. If you did not request a reset, you can ignore this email.</p></div></body></html>`,
  });
};

const sendSettlementNotification = async ({
  to,
  payerName,
  groupName,
  amount,
  historyCleared,
}) => {
  const clientUrl = getFrontendUrl();
  const safePayerName = escapeHtml(payerName);
  const safeReceiver = escapeHtml(to);
  const safeGroupName = escapeHtml(groupName);
  const safeClientUrl = escapeHtml(clientUrl);
  const settlementDate = new Date().toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const safeSettlementDate = escapeHtml(settlementDate);
  const historyNote = historyCleared
    ? "\n\nAll group balances are settled, and the group's expense and settlement history has been cleared."
    : "";
  const historyHtml = historyCleared
    ? '<p style="margin:20px 0 0;padding:12px;border-radius:8px;background:#f5faf6;color:#275b45">All group balances are settled, and the group expense and settlement history has been cleared.</p>'
    : "";
  const formattedAmount = amount.toFixed(2);

  await sendEmail({
    to,
    subject: `Settlement recorded in ${groupName}`,
    text: `A settlement was recorded in "${groupName}".\n\nPaid by: ${payerName}\nReceived by: ${to}\nSettlement amount: ₹${formattedAmount}\nDate and time: ${settlementDate}\nPayment note: No note was provided.${historyNote}\n\nOpen Splitwise: ${clientUrl}`,
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0;padding:24px;background:#f3f7f3;font-family:Arial,sans-serif;color:#17352b"><div style="max-width:560px;margin:0 auto;padding:24px;background:#fff;border:1px solid #e3ebe5;border-radius:12px"><p style="margin:0 0 8px;color:#18845b;font-size:12px;font-weight:bold;letter-spacing:2px">SPLITWISE</p><h1 style="margin:0 0 20px;font-size:22px">Settlement recorded in ${safeGroupName}</h1><p style="margin:0 0 16px">A group payment has been recorded.</p><table role="presentation" style="width:100%;border-collapse:collapse"><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Group</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right"><strong>${safeGroupName}</strong></td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Paid by</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right">${safePayerName}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Received by</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right">${safeReceiver}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Settlement amount</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right"><strong>₹${formattedAmount}</strong></td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Date and time</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right">${safeSettlementDate}</td></tr><tr><td style="padding:8px 0">Payment note</td><td style="padding:8px 0;text-align:right">No note was provided</td></tr></table>${historyHtml}<p style="margin:24px 0 0"><a href="${safeClientUrl}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#167a57;color:#fff;text-decoration:none;font-weight:bold">Open Splitwise</a></p></div></body></html>`,
  });
};

const sendExpenseNotification = async ({
  to,
  groupName,
  description,
  amount,
  shareAmount,
  paidBy,
  includedMembers,
  action,
  date,
}) => {
  if (!isValidEmail(to)) {
    throw new EmailDeliveryError("Expense notification recipient email is invalid.");
  }

  const isUpdate = action === "updated";
  const clientUrl = getFrontendUrl();
  const safeGroupName = escapeHtml(groupName);
  const safeDescription = escapeHtml(description);
  const safePaidBy = escapeHtml(paidBy);
  const safeClientUrl = escapeHtml(clientUrl);
  const safeDate = escapeHtml(date);
  const safeMembers = includedMembers.map(escapeHtml);
  const formattedAmount = `₹${Number(amount).toFixed(2)}`;
  const formattedShare = shareAmount === null
    ? "No longer included"
    : `₹${Number(shareAmount).toFixed(2)}`;
  const subject = isUpdate
    ? `Expense Updated in ${groupName}`
    : `New Expense Added to ${groupName}`;
  const memberList = safeMembers.map((name) => `- ${name}`).join("\n");
  const htmlMemberList = safeMembers.map((name) => `<li>${name}</li>`).join("");
  const heading = isUpdate ? "Expense updated" : "New expense added";

  await sendEmail({
    to: to.trim(),
    subject,
    text: `${heading} in "${groupName}".\n\nExpense: ${description}\nTotal: ${formattedAmount}\nPaid by: ${paidBy}\nIncluded members:\n${memberList}\nIndividual share: ${formattedShare}\nDate and time: ${date}\n\nOpen Splitwise: ${clientUrl}`,
    html: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0;padding:24px;background:#f3f7f3;font-family:Arial,sans-serif;color:#17352b"><div style="max-width:560px;margin:0 auto;padding:24px;background:#fff;border:1px solid #e3ebe5;border-radius:12px"><p style="margin:0 0 8px;color:#18845b;font-size:12px;font-weight:bold;letter-spacing:2px">SPLITWISE</p><h1 style="margin:0 0 20px;font-size:22px">${heading} in ${safeGroupName}</h1><p style="margin:0 0 16px"><strong>${safeDescription}</strong></p><table role="presentation" style="width:100%;border-collapse:collapse"><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Total amount</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right"><strong>${formattedAmount}</strong></td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Paid by</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right">${safePaidBy}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e3ebe5">Your individual share</td><td style="padding:8px 0;border-bottom:1px solid #e3ebe5;text-align:right"><strong>${formattedShare}</strong></td></tr><tr><td style="padding:8px 0">Date and time</td><td style="padding:8px 0;text-align:right">${safeDate}</td></tr></table><h2 style="margin:20px 0 8px;font-size:16px">Included members</h2><ul style="margin:0;padding-left:20px">${htmlMemberList}</ul><p style="margin:24px 0 0"><a href="${safeClientUrl}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#167a57;color:#fff;text-decoration:none;font-weight:bold">Open Splitwise</a></p></div></body></html>`,
  });
};

module.exports = {
  EmailDeliveryError,
  isValidEmail,
  sendGroupInvite,
  sendPasswordResetEmail,
  sendSettlementNotification,
  sendExpenseNotification,
};
