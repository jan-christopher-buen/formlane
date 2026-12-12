import type { ErrorRequestHandler } from 'express'

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) return next(error)
  const parserErrors: Record<string, { status: number; message: string }> = {
    'entity.parse.failed': { status: 400, message: 'Invalid request' },
    'request.aborted': { status: 400, message: 'Invalid request' },
    'request.size.invalid': { status: 400, message: 'Invalid request' },
    'entity.too.large': { status: 413, message: 'Request too large' },
    'encoding.unsupported': { status: 415, message: 'Unsupported encoding' },
    'charset.unsupported': { status: 415, message: 'Unsupported encoding' },
  }
  const type =
    error instanceof Error && 'type' in error && typeof error.type === 'string'
      ? error.type
      : ''
  const matched = Object.hasOwn(parserErrors, type)
    ? parserErrors[type]
    : undefined
  res
    .status(matched?.status ?? 500)
    .json({ error: matched?.message ?? 'Internal server error' })
}
