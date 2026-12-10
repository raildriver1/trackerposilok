import net from "node:net";
import tls from "node:tls";

const CRLF = "\r\n";

/**
 * Минимальный SMTP-клиент без зависимостей.
 * Умеет: implicit TLS (465), STARTTLS (587), AUTH LOGIN/PLAIN, одно письмо за сессию.
 * Этого достаточно для писем-входов и уведомлений; очередь и ретраи — в mail.js.
 */
export class SmtpError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "SmtpError";
    this.code = code;
  }
}

class Connection {
  constructor(socket) {
    this.socket = socket;
    this.buf = "";
    this.queue = [];
    this.replies = [];
    this.waiter = null;
    this.closed = false;
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("error", (e) => this.fail(e));
    socket.on("close", () => this.fail(new SmtpError("Соединение закрыто сервером", "ECLOSED")));
  }

  onData(chunk) {
    this.buf += chunk;
    let idx;
    while ((idx = this.buf.indexOf("\n")) !== -1) {
      const line = this.buf.slice(0, idx).replace(/\r$/, "");
      this.buf = this.buf.slice(idx + 1);
      this.replies.push(line);
      // Многострочный ответ: "250-..." продолжается до "250 ..."
      if (/^\d{3} /.test(line)) {
        const block = this.replies;
        this.replies = [];
        this.queue.push(block);
        this.pump();
      }
    }
  }

  pump() {
    if (!this.waiter || !this.queue.length) return;
    const w = this.waiter;
    this.waiter = null;
    w.resolve(queueShift(this.queue));
  }

  next(timeoutMs = 20_000) {
    if (this.queue.length) return Promise.resolve(queueShift(this.queue));
    if (this.closed) return Promise.reject(this.error || new SmtpError("Соединение закрыто", "ECLOSED"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new SmtpError(`SMTP не ответил за ${timeoutMs} мс`, "ETIMEOUT"));
      }, timeoutMs);
      this.waiter = {
        resolve: (block) => {
          clearTimeout(timer);
          resolve(block);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
    });
  }

  fail(e) {
    if (this.closed) return;
    this.closed = true;
    this.error = e instanceof SmtpError ? e : new SmtpError(e.message || "SMTP-ошибка", e.code || "EFAIL");
    const w = this.waiter;
    this.waiter = null;
    if (w) w.reject(this.error);
  }

  write(line) {
    if (this.closed) throw this.error || new SmtpError("Соединение закрыто", "ECLOSED");
    this.socket.write(line + CRLF);
  }

  async cmd(line, expect, { silent = false } = {}) {
    if (!silent) this.write(line);
    const block = await this.next();
    const code = Number(block[0].slice(0, 3));
    if (!expect.includes(code)) {
      const human = block.map((l) => l.slice(4)).join(" ").trim();
      throw new SmtpError(`SMTP ${code}: ${human || "неожиданный ответ"}`, `E${code}`);
    }
    return block;
  }
}

function queueShift(q) {
  return q.shift();
}

function connect({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const opts = { host, port, servername: host };
    const socket = secure ? tls.connect(opts, () => resolve(socket)) : net.connect(opts, () => resolve(socket));
    socket.setTimeout(30_000, () => socket.destroy(new SmtpError("SMTP: таймаут сокета", "ETIMEOUT")));
    socket.once("error", reject);
  });
}

function upgrade(socket, host) {
  return new Promise((resolve, reject) => {
    const opts = { socket, servername: host };
    const secureSocket = tls.connect(opts, () => resolve(secureSocket));
    secureSocket.once("error", reject);
  });
}

function b64(value) {
  return Buffer.from(value, "utf8").toString("base64");
}

function encodeHeader(value) {
  // RFC 2047: кириллица в заголовках должна быть закодирована.
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${b64(value)}?=`;
}

function foldHeader(name, value) {
  // Длинные заголовки режем по 76 символов, продолжение — с пробелом в начале.
  const line = `${name}: ${value}`;
  if (line.length <= 76) return line;
  const parts = [];
  let rest = line;
  while (rest.length > 76) {
    let cut = rest.lastIndexOf(" ", 76);
    if (cut <= 0) cut = 76;
    parts.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut + 1);
  }
  parts.push(rest);
  return parts.join(CRLF);
}

function dotStuff(body) {
  return body
    .split(/\r?\n/)
    .map((line) => (line.startsWith(".") ? "." + line : line))
    .join(CRLF);
}

/**
 * @param {object} opts
 * @param {string} opts.host
 * @param {number} opts.port
 * @param {boolean} [opts.secure] implicit TLS
 * @param {boolean} [opts.starttls]
 * @param {string} [opts.user]
 * @param {string} [opts.pass]
 * @param {string} opts.from     адрес отправителя
 * @param {string} opts.fromName
 * @param {string} opts.to
 * @param {string} opts.subject
 * @param {string} opts.text
 * @param {string} [opts.html]
 */
export async function sendSmtp(opts) {
  const {
    host,
    port = 587,
    secure = false,
    starttls = true,
    user,
    pass,
    from,
    fromName = "",
    to,
    subject,
    text,
    html,
  } = opts;

  const socket = await connect({ host, port, secure });
  let conn = new Connection(socket);
  let tlsActive = secure;

  try {
    await conn.cmd("", [220], { silent: true });

    let ehlo = await conn.cmd(`EHLO ${from.split("@")[1] || "localhost"}`, [250]);
    let caps = ehlo.join(" ").toLowerCase();

    if (!tlsActive && starttls && /starttls/.test(caps)) {
      await conn.cmd("STARTTLS", [220]);
      const upgraded = await upgrade(socket, host);
      conn = new Connection(upgraded);
      tlsActive = true;
      ehlo = await conn.cmd(`EHLO ${from.split("@")[1] || "localhost"}`, [250]);
      caps = ehlo.join(" ").toLowerCase();
    }

    if (user && pass) {
      if (/auth.*plain/.test(caps)) {
        await conn.cmd(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, [235]);
      } else {
        await conn.cmd("AUTH LOGIN", [334]);
        await conn.cmd(b64(user), [334]);
        await conn.cmd(b64(pass), [235]);
      }
    }

    await conn.cmd(`MAIL FROM:<${from}>`, [250]);
    await conn.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await conn.cmd("DATA", [354]);

    const boundary = `mp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const headers = [
      foldHeader("From", fromName ? `${encodeHeader(fromName)} <${from}>` : `<${from}>`),
      foldHeader("To", `<${to}>`),
      foldHeader("Subject", encodeHeader(subject)),
      foldHeader("Date", new Date().toUTCString().replace("GMT", "+0000")),
      "MIME-Version: 1.0",
      html
        ? `Content-Type: multipart/alternative; boundary="${boundary}"`
        : 'Content-Type: text/plain; charset="utf-8"',
      html ? "Content-Transfer-Encoding: 8bit" : "Content-Transfer-Encoding: base64",
      "Message-ID: <" + Date.now().toString(36) + "." + Math.random().toString(36).slice(2, 10) + "@" + (from.split("@")[1] || "localhost") + ">",
      "Auto-Submitted: auto-generated",
    ];

    const body = html
      ? [
          "",
          `--${boundary}`,
          'Content-Type: text/plain; charset="utf-8"',
          "Content-Transfer-Encoding: base64",
          "",
          b64(text).replace(/(.{76})/g, "$1" + CRLF),
          `--${boundary}`,
          'Content-Type: text/html; charset="utf-8"',
          "Content-Transfer-Encoding: base64",
          "",
          b64(html).replace(/(.{76})/g, "$1" + CRLF),
          `--${boundary}--`,
        ].join(CRLF)
      : ["", b64(text).replace(/(.{76})/g, "$1" + CRLF)].join(CRLF);

    const message = headers.join(CRLF) + body;
    conn.socket.write(dotStuff(message) + CRLF + "." + CRLF);
    await conn.cmd("", [250], { silent: true });

    await conn.cmd("QUIT", [221]).catch(() => {});
    return { ok: true };
  } finally {
    try {
      conn.socket.end();
    } catch {
      // ignore
    }
  }
}