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
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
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

const sendSettlementNotification = async ({
  to,
  payerName,
  groupName,
  amount,
  historyCleared,
}) => {
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
  const safePayerName = escapeHtml(payerName);
  const safeGroupName = escapeHtml(groupName);
  const safeClientUrl = escapeHtml(clientUrl);
  const historyNote = historyCleared
    ? "\n\nAll group balances are settled, and the group's expense and settlement history has been cleared."
    : "";
  const historyHtml = historyCleared
    ? "<p>All group balances are settled, and the group's expense and settlement history has been cleared.</p>"
    : "";
  const formattedAmount = amount.toFixed(2);

  await sendEmail({
    to,
    subject: `Settlement recorded in ${groupName}`,
    text: `${payerName} recorded a payment of ₹${formattedAmount} to you in "${groupName}".${historyNote}\n\nOpen Splitwise: ${clientUrl}`,
    html: `<p>${safePayerName} recorded a payment of ₹${formattedAmount} to you in <strong>${safeGroupName}</strong>.</p>${historyHtml}<p><a href="${safeClientUrl}">Open Splitwise</a></p>`,
  });
};

module.exports = { EmailDeliveryError, sendGroupInvite, sendSettlementNotification };
