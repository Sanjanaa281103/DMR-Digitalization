import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {})
    });
    return;
  }

  console.error('[Unhandled Error]', err);
  res.status(500).json({
    error: 'An unexpected internal error occurred.',
    code: 'INTERNAL_ERROR'
  });
}
