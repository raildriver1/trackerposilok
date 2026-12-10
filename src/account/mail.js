import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { sendSmtp } from "../lib/smtp.js";

const OUTBOX_MAX = 200;

function smtpReady() {
  return Boolean(config.mail.host && config.mail.from);
}

function outboxDir() {
  const dir = path.join(config.dataDir, "outbox");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function writeToOutbox({ to, subject, text, html }) {
  const dir = outboxDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `${stamp}-${to.replace(/[^a-z0-9@._-]/gi, "_")}.eml`);
  const headers = [
    `To: ${to}`,
    `From: ${config.mail.from || "no-reply@localhost"}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
  ];
  writeFileSync(file, headers.join("\r\n") + "\r\n\r\n" + text, "utf8");
  return file;
}

/**
 * Отправляет письмо. В dev-режиме (SMTP не настроен) кладёт .eml в var/outbox
 * и печатает текст в лог — этого хватает, чтобы пройти вход по ссылке локально.
 */
export async function sendMail({ to, subject, text, html }) {
  const payload = { to, subject, text, html: html || null };

  if (!smtpReady()) {
    const file = writeToOutbox(payload);
    console.log(`[mail:dev] "${subject}" → ${to} (${path.basename(file)})`);
    if (/вход|подтверд|ссылк/i.test(subject)) console.log(`[mail:dev] текст:\n${text}\n`);
    return { ok: true, dev: true, file };
  }

  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await sendSmtp({
        host: config.mail.host,
        port: config.mail.port,
        secure: config.mail.secure,
        starttls: config.mail.starttls,
        user: config.mail.user,
        pass: config.mail.pass,
        from: config.mail.from,
        fromName: config.mail.fromName,
        to,
        subject,
        text,
        html,
      });
      return { ok: true, dev: false, attempt };
    } catch (e) {
      lastError = e;
      console.error(`[mail] попытка ${attempt} не удалась: ${e.message}`);
      if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
    }
  }

  const file = writeToOutbox(payload);
  return { ok: false, dev: false, file, error: lastError?.message || "unknown" };
}

export function isMailerConfigured() {
  return smtpReady();
}

export function mailOutboxCountHint() {
  return OUTBOX_MAX;
}

// --- шаблоны ------------------------------------------------------------

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function mailLayout({ title, intro, lines = [], cta, note }) {
  const text = [
    title,
    "",
    intro,
    "",
    ...lines,
    cta ? `\n${cta.label}: ${cta.url}` : "",
    note ? `\n${note}` : "",
    "",
    "— МояПосылка, отслеживание посылок",
  ]
    .filter((l) => l !== null && l !== undefined)
    .join("\n");

  const html = `<!doctype html><html lang="ru"><body style="margin:0;background:#f6f8fc;padding:24px 12px;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e9f2;border-radius:16px">
    <tr><td style="padding:28px 28px 12px">
      <div style="font-weight:800;font-size:16px;letter-spacing:-.01em">📦 МояПосылка</div>
      <h1 style="font-size:20px;line-height:1.3;margin:18px 0 10px">${escapeHtml(title)}</h1>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155">${escapeHtml(intro)}</p>
      ${lines.map((l) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.6;color:#334155">${l}</p>`).join("")}
      ${
        cta
          ? `<p style="margin:22px 0 20px"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;padding:13px 22px;border-radius:11px;font-weight:700;font-size:15px">${escapeHtml(cta.label)}</a></p>`
          : ""
      }
      ${note ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#64748b">${escapeHtml(note)}</p>` : ""}
    </td></tr>
    <tr><td style="padding:16px 28px 26px;border-top:1px solid #eef1f7">
      <p style="margin:0;font-size:12px;color:#94a3b8">Письмо отправлено автоматически, отвечать на него не нужно.</p>
    </td></tr>
  </table>
</body></html>`;

  return { text, html };
}