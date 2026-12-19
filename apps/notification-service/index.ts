import http from 'node:http';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { Kafka, type Consumer } from 'kafkajs';
import { logger } from '@trimly/logger';
import type { NotificationEvent } from '@trimly/queue/notifications';

const PORT = Number(process.env.PORT ?? '3005');
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS ?? 'kafka:9092')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const KAFKA_NOTIFICATIONS_TOPIC = process.env.KAFKA_NOTIFICATIONS_TOPIC ?? 'trimly.notifications';
const KAFKA_GROUP = process.env.KAFKA_NOTIFICATIONS_GROUP ?? 'trimly-notification-group';
const MAIL_FROM =
  process.env.GMAIL_FROM?.trim() ||
  process.env.MAIL_FROM?.trim() ||
  process.env.SMTP_USER ||
  'Trimly <noreply@localhost>';

let mailer: Transporter | null = null;
let consumerReady = false;

function smtpCredentials(): { user: string; pass: string } | null {
  const user =
    process.env.GMAIL_MAIL_ID?.trim() ||
    process.env.SMTP_USER?.trim() ||
    process.env.GMAIL_USER?.trim() ||
    '';
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() || process.env.SMTP_PASS?.trim() || '';
  if (!user || !pass) return null;
  return { user, pass };
}

function getMailer(): Transporter | null {
  if (mailer) return mailer;
  const creds = smtpCredentials();
  if (!creds) {
    logger.warn(
      'notification-service: SMTP not configured (set GMAIL_MAIL_ID + GMAIL_APP_PASSWORD, or SMTP_USER + SMTP_PASS)',
    );
    return null;
  }
  const host = process.env.SMTP_HOST ?? 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT ?? '587');
  const secure = process.env.SMTP_SECURE === 'true';
  mailer = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user: creds.user, pass: creds.pass },
  });
  return mailer;
}

async function handleEvent(event: NotificationEvent) {
  const transport = getMailer();
  if (!transport) {
    logger.info('notification skipped (no SMTP)', { type: event.type, email: event.email });
    return;
  }
  const name = event.displayName?.trim() || 'there';
  if (event.type === 'welcome') {
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'Welcome to Trimly',
      text: `Hi ${name},\n\nThanks for signing up. Your short links and analytics are ready.\n\n— Trimly`,
      html: `<p>Hi ${escapeHtml(name)},</p><p>Thanks for signing up. Your short links and analytics are ready.</p><p>— Trimly</p>`,
    });
    return;
  }
  if (event.type === 'link_expiry_warning') {
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'A Trimly link is expiring soon',
      text: `Hi ${name},\n\nOne of your links is expiring within 24 hours.\n\n— Trimly`,
    });
    return;
  }
  if (event.type === 'link_milestone') {
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'Your Trimly link hit a milestone',
      text: `Hi ${name},\n\nGreat news — one of your links crossed a clicks milestone.\n\n— Trimly`,
    });
    return;
  }
  if (event.type === 'suspicious_traffic') {
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'Unusual traffic on a Trimly link',
      text: `Hi ${name},\n\nWe detected a suspicious traffic pattern on one of your links. Please review your dashboard.\n\n— Trimly`,
    });
    return;
  }
  if (event.type === 'password_reset') {
    const resetUrl = typeof event.metadata?.resetUrl === 'string' ? event.metadata.resetUrl : '';
    if (!resetUrl) {
      logger.warn('password_reset missing resetUrl', { email: event.email });
      return;
    }
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'Reset your Trimly password',
      text: `Hi ${name},\n\nWe received a request to reset your password. Open this link (valid for a limited time):\n\n${resetUrl}\n\nIf you did not ask for this, you can ignore this email.\n\n— Trimly`,
      html: `<p>Hi ${escapeHtml(name)},</p><p>We received a request to reset your password. Use the button below (link expires soon).</p><p><a href="${escapeHtml(resetUrl)}">Reset password</a></p><p>If you did not ask for this, you can ignore this email.</p><p>— Trimly</p>`,
    });
    return;
  }
  if (event.type === 'password_changed') {
    const reason =
      event.metadata && typeof event.metadata.reason === 'string'
        ? String(event.metadata.reason)
        : 'change';
    const detail =
      reason === 'reset' ? 'reset using a recovery link' : 'updated from your account settings';
    await transport.sendMail({
      from: MAIL_FROM,
      to: event.email,
      subject: 'Your Trimly password was changed',
      text: `Hi ${name},\n\nYour Trimly password was ${detail}.\n\nIf this was not you, reset your password immediately.\n\n— Trimly`,
      html: `<p>Hi ${escapeHtml(name)},</p><p>Your Trimly password was <strong>${escapeHtml(detail)}</strong>.</p><p>If this was not you, reset your password immediately.</p><p>— Trimly</p>`,
    });
    return;
  }
  logger.info('notification type not handled', { type: event.type });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const kafka = new Kafka({
  clientId: 'trimly-notification-consumer',
  brokers: KAFKA_BROKERS,
});

let consumer: Consumer | null = null;

async function startConsumer() {
  consumer = kafka.consumer({ groupId: KAFKA_GROUP });
  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_NOTIFICATIONS_TOPIC, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ message }) => {
      const raw = message.value?.toString();
      if (!raw) return;
      try {
        const event = JSON.parse(raw) as NotificationEvent;
        await handleEvent(event);
        logger.info('notification processed', { type: event.type, userId: event.userId });
      } catch (err) {
        logger.error('notification handle failed', { err: logger.serializeError(err), raw });
      }
    },
  });
  consumerReady = true;
  logger.info('notification-service kafka consumer running', { topic: KAFKA_NOTIFICATIONS_TOPIC });
}

function sendJson(res: http.ServerResponse, statusCode: number, obj: unknown) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, statusCode: number, text: string) {
  res.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendText(res, 200, 'ok');
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', service: 'notification-service' });
    }

    if (req.method === 'GET' && url.pathname === '/readyz') {
      if (!consumerReady) return sendText(res, 503, 'consumer not ready');
      return sendText(res, 200, 'ready');
    }

    if (req.method === 'GET' && url.pathname === '/ready') {
      const checks: Record<string, boolean> = {
        kafka_consumer: consumerReady,
        smtp_configured: Boolean(smtpCredentials()),
      };
      const ok = consumerReady;
      return sendJson(res, ok ? 200 : 503, {
        status: ok ? 'ok' : 'fail',
        service: 'notification-service',
        checks,
      });
    }

    return sendText(res, 404, 'not found');
  } catch (err) {
    logger.error('notification-service http error', { err: logger.serializeError(err) });
    return sendText(res, 500, 'internal error');
  }
});

server.listen(PORT, () => {
  logger.info('notification-service listening', { port: PORT });
});

startConsumer().catch((err) => {
  logger.error('notification-service failed to start kafka consumer', {
    err: logger.serializeError(err),
  });
  process.exit(1);
});
