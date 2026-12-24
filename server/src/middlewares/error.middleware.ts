import type { NextFunction, Request, Response } from 'express';
import { AppError, sendError } from '../utils/apiResponse.js';

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, 404, 'Endpoint không tồn tại.');
}

export function globalErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.message, err.details);
    return;
  }

  // Handle invalid JSON payload from express.json()
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    sendError(res, 400, 'Nội dung JSON không hợp lệ.');
    return;
  }

  console.error('[Kubo Backend Unhandled Error]', err);
  sendError(res, 500, 'Lỗi nội bộ máy chủ. Vui lòng thử lại sau.');
}
