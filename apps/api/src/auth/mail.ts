import nodemailer from 'nodemailer'

export type Mailer = {
  send: (mail: {
    to: string
    subject: string
    text: string
    html: string
  }) => Promise<void>
}
export function createLocalMailer(): Mailer {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Production email delivery is not configured')
  const host = process.env.SMTP_HOST || '127.0.0.1'
  if (
    process.env.NODE_ENV !== 'production' &&
    !['127.0.0.1', 'localhost', '::1'].includes(host)
  )
    throw new Error('Development SMTP must use loopback')
  const port = Number(process.env.SMTP_PORT || '1025')
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid SMTP port')
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: false,
    ignoreTLS: process.env.NODE_ENV !== 'production',
    connectionTimeout: 5000,
  })
  return {
    async send(mail) {
      await transport.sendMail({
        from: process.env.MAIL_FROM || 'Formlane <no-reply@localhost>',
        ...mail,
      })
    },
  }
}
export function makeMessage(
  base: string,
  kind: 'verify-email' | 'reset-password',
  token: string,
) {
  const url = new URL(`/${kind}`, base)
  url.hash = `token=${encodeURIComponent(token)}`
  const title =
    kind === 'verify-email' ? 'Verify your email' : 'Reset your password'
  const message =
    kind === 'verify-email'
      ? 'Confirm your email and complete your Formlane account.'
      : 'Use this link to choose a new password. If you did not request this, you can ignore this email.'
  return {
    subject: `${title} — Formlane`,
    text: `FORMLANE\n\n${title}\n\n${message}\n\n${url.toString()}\n\nThis link expires and can only be used once.`,
    html: `<h1>FORMLANE</h1><h2>${title}</h2><p>${message}</p><p><a href="${url.toString()}">${title}</a></p><p>This link expires and can only be used once.</p>`,
  }
}
