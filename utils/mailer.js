const nodemailer = require('nodemailer');

class EmailNotConfiguredError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EmailNotConfiguredError';
    this.status = 503;
  }
}

function getEmailConfig() {
  const brevoKey = String(process.env.BREVO_API_KEY || '').trim();
  const gmailUser = String(process.env.GMAIL_USER || '').trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const mailFrom = String(process.env.MAIL_FROM || gmailUser || smtpUser || '').trim();

  if (brevoKey && mailFrom) {
    return { provider: 'brevo', brevoKey, mailFrom };
  }

  if (gmailUser && gmailPass) {
    return { provider: 'gmail', gmailUser, gmailPass, mailFrom: mailFrom || gmailUser };
  }

  if (smtpHost && smtpUser && smtpPass) {
    return {
      provider: 'smtp',
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      mailFrom: mailFrom || smtpUser
    };
  }

  return null;
}

function isEmailConfigured() {
  return Boolean(getEmailConfig());
}

async function sendResetEmail({ to, name, code }) {
  const cfg = getEmailConfig();
  if (!cfg) {
    throw new EmailNotConfiguredError(
      'Password reset email is not configured yet. Add GMAIL_USER and GMAIL_APP_PASSWORD (or BREVO_API_KEY and MAIL_FROM) in .env / Render.'
    );
  }

  const safeName = String(name || 'there').replace(/[<>&"]/g, '');
  const subject = 'Dhruvs_AI — Password Reset Code';
  const text = [
    `Hi ${safeName},`,
    '',
    `Your Dhruvs_AI password reset code is: ${code}`,
    '',
    'This code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.'
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#101225;color:#f8f8ff;border-radius:16px;border:1px solid #2b2f52;">
      <h2 style="margin:0 0 12px;color:#c4b5fd;">Dhruvs_AI Password Reset</h2>
      <p style="margin:0 0 16px;color:#d6d9ec;line-height:1.6;">Hi ${safeName}, use this 6-digit verification code to reset your Dhruvs_AI password:</p>
      <div style="margin:18px 0;padding:14px 18px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;background:#1b1e38;border-radius:12px;color:#ffffff;border:1px solid #8b5cf6;">
        ${code}
      </div>
      <p style="margin:0;color:#9298b4;font-size:13px;line-height:1.5;">This code expires in 15 minutes. If you did not request this, you can safely ignore this email.</p>
    </div>
  `;

  if (cfg.provider === 'brevo') {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': cfg.brevoKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        sender: { name: 'Dhruvs_AI', email: cfg.mailFrom },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html
      }),
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Brevo email error (${response.status}): ${errBody.slice(0, 200)}`);
    }
    return;
  }

  const transporter =
    cfg.provider === 'gmail'
      ? nodemailer.createTransport({
          service: 'gmail',
          auth: { user: cfg.gmailUser, pass: cfg.gmailPass }
        })
      : nodemailer.createTransport({
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpPort === 465,
          auth: { user: cfg.smtpUser, pass: cfg.smtpPass }
        });

  await transporter.sendMail({
    from: `"Dhruvs_AI" <${cfg.mailFrom}>`,
    to,
    subject,
    text,
    html
  });
}

module.exports = {
  EmailNotConfiguredError,
  isEmailConfigured,
  sendResetEmail
};
