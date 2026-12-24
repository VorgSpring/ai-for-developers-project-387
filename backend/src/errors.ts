import type { ApiError } from '@app/shared';
import type { ErrorRequestHandler } from 'express';

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // Drizzle keeps the actual database error in `cause`.
  return error.cause ? `${error.message}\nCaused by: ${String(error.cause)}` : error.message;
}

function getClientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined;
  const { status } = error;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const clientStatus = getClientErrorStatus(error);
  if (clientStatus === undefined) console.error(error);

  const body: ApiError = { error: clientStatus ? 'Bad request' : 'Internal server error' };
  res.status(clientStatus ?? 500).json(body);
};
