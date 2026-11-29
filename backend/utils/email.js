const nodemailer = require("nodemailer");

class EmailDeliveryError extends Error {}

const createTransporter = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  const missing = [
    ["SMTP_HOST", SMTP_HOST],
    ["SMTP_PORT", SMTP_PORT],
    ["SMTP_USER", SMTP_USER],
    ["SMTP_PASSWORD", SMTP_PASSWORD],
    ["SMTP_FROM", process.env.SMTP_FROM],
  ].filter(([, value]) => !value);
  if (missing.length) {
    throw new EmailDeliveryError(
      `Email delivery is not configured. Set ${missing.map(([key]) => key).join(", ")}.`
    );
  }

  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EmailDeliveryError("SMTP_PORT must be a valid port number");
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
};

const sendGroupInvite = async ({ to, inviterName, groupName, requiresSignup = false }) => {
  const transporter = createTransporter();
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
  const recipientInstructions = requiresSignup
    ? `Create an account or sign in at ${clientUrl} using ${to}. Your pending invitation will appear in the app.\n\nThis invitation expires in 7 days.`
    : `Sign in at ${clientUrl} using this email address and accept the invitation from the Invitations panel.`;

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to,
      subject: `${inviterName} invited you to ${groupName}`,
      text: `${inviterName} invited you to join "${groupName}" on Splitwise.\n\n${recipientInstructions}`,
    });
  } catch (err) {
    throw new EmailDeliveryError(`Could not send invitation email: ${err.message}`);
  }
};

const sendSettlementNotification = async ({
  to,
  payerName,
  groupName,
  amount,
  historyCleared,
}) => {
  const transporter = createTransporter();
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
  const historyNote = historyCleared
    ? "\n\nAll group balances are settled, and the group's expense and settlement history has been cleared."
    : "";

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to,
      subject: `Settlement recorded in ${groupName}`,
      text: `${payerName} recorded a payment of ₹${amount.toFixed(2)} to you in "${groupName}".${historyNote}\n\nOpen Splitwise: ${clientUrl}`,
    });
  } catch (err) {
    throw new EmailDeliveryError(`Could not send settlement notification email: ${err.message}`);
  }
};

module.exports = { EmailDeliveryError, sendGroupInvite, sendSettlementNotification };
