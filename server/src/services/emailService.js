const nodemailer = require('nodemailer');

let customTransportOverride = null;

/**
 * Allows automated tests to inject a mock email transport without sending real emails.
 */
const setEmailTransportOverride = (transport) => {
  customTransportOverride = transport;
};

const isSmtpConfigured = () =>
  Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_PORT &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
  );

const createTransporter = () => {
  if (customTransportOverride) {
    return customTransportOverride;
  }
  if (!isSmtpConfigured()) {
    return null;
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

const sendEmail = async ({ to, subject, text, html }) => {
  const from = process.env.EMAIL_FROM || 'FraudShield Security <no-reply@fraudshield.io>';
  const transporter = createTransporter();

  if (!transporter) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[EmailService] SMTP not configured. Skipped email to ${to} | Subject: ${subject}`);
    }
    return { delivered: false, skipped: true, reason: 'SMTP not configured' };
  }

  try {
    const info = await transporter.sendMail({ from, to, subject, text, html });
    return { delivered: true, messageId: info?.messageId || null };
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[EmailService] Failed to send email to ${to}: ${error.message}`);
    }
    return { delivered: false, skipped: false, reason: error.message };
  }
};

/**
 * Sends a password reset email without logging or exposing the raw token in server logs.
 */
const sendPasswordResetEmail = async ({ to, resetUrl, expiresMinutes = 15 }) => {
  const subject = 'FraudShield — Password Reset Request';
  const text = `A password reset was requested for your FraudShield account.\n\nUse the link below within ${expiresMinutes} minutes to set a new password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`;
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
      <h2>FraudShield Password Reset</h2>
      <p>A password reset was requested for your FraudShield account.</p>
      <p>This link expires in <strong>${expiresMinutes} minutes</strong> and can only be used once:</p>
      <p><a href="${resetUrl}" style="display:inline-block;padding:10px 18px;background:#6d28d9;color:#ffffff;text-decoration:none;border-radius:6px;">Reset Password</a></p>
      <p style="font-size:12px;color:#475569;">If you did not request this, you can safely ignore this email.</p>
    </div>
  `;
  return sendEmail({ to, subject, text, html });
};

/**
 * Sends a high-risk alert notification email without sensitive credentials or unnecessary PII.
 */
const sendHighRiskAlertEmail = async ({ recipients = [], alert, transaction }) => {
  const uniqueRecipients = [...new Set(recipients.filter(Boolean))];
  if (uniqueRecipients.length === 0) {
    return { delivered: false, skipped: true, reason: 'No recipients' };
  }

  const reasons = (alert.reasons || []).map((r) => `- ${r}`).join('\n');
  const subject = `[FraudShield] High-Risk Alert: ${alert.alertId} (${transaction.transactionId})`;
  const text = [
    `A High-Risk security alert has been generated in FraudShield.`,
    ``,
    `Alert ID: ${alert.alertId}`,
    `Transaction Reference: ${transaction.transactionId}`,
    `Risk Score: ${alert.riskScore} / 100`,
    `Severity: ${alert.severity}`,
    `Timestamp: ${new Date(transaction.timestamp).toISOString()}`,
    ``,
    `Triggered Rules:`,
    reasons || '- High cumulative risk score detected',
    ``,
    `Please sign in to FraudShield to investigate this alert.`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5;">
      <h2 style="color:#b91c1c;">High-Risk Security Alert</h2>
      <p><strong>Alert ID:</strong> ${alert.alertId}</p>
      <p><strong>Transaction Reference:</strong> ${transaction.transactionId}</p>
      <p><strong>Risk Score:</strong> ${alert.riskScore} / 100</p>
      <p><strong>Severity:</strong> ${alert.severity}</p>
      <p><strong>Timestamp:</strong> ${new Date(transaction.timestamp).toISOString()}</p>
      <h3>Triggered Rule Explanations</h3>
      <ul>
        ${(alert.reasons || ['High cumulative risk score detected'])
          .map((r) => `<li>${String(r).replace(/</g, '&lt;').replace(/>/g, '&gt;')}</li>`)
          .join('')}
      </ul>
      <p style="font-size:12px;color:#475569;">Sign in to the FraudShield console to investigate this event.</p>
    </div>
  `;

  return sendEmail({ to: uniqueRecipients.join(','), subject, text, html });
};

module.exports = {
  setEmailTransportOverride,
  isSmtpConfigured,
  sendEmail,
  sendPasswordResetEmail,
  sendHighRiskAlertEmail,
};
