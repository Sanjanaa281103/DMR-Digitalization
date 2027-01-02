import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

interface BodyParserError {
  type?: string;
  status?: number;
  statusCode?: number;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    if (err.code === 'EXPORT_BUSY') {
      res.setHeader('Retry-After', '5');
    }
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {})
    });
    return;
  }

  const bpErr = err && typeof err === 'object' ? (err as BodyParserError) : null;
  if (
    bpErr?.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && (bpErr?.status === 400 || bpErr?.statusCode === 400))
  ) {
    res.status(400).json({
      error: 'Invalid JSON request body.',
      code: 'INVALID_JSON'
    });
    return;
  }
  if (bpErr?.type === 'entity.too.large' || bpErr?.status === 413 || bpErr?.statusCode === 413) {
    res.status(413).json({
      error: 'Request payload exceeds maximum allowed size.',
      code: 'PAYLOAD_TOO_LARGE'
    });
    return;
  }

  console.error('[Unhandled Error]', err);
  res.status(500).json({
    error: 'An unexpected internal error occurred.',
    code: 'INTERNAL_ERROR'
  });
}
