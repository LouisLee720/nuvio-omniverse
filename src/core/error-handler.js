/**
 * Typed error hierarchy and centralized Express error-handling middleware.
 */

export class AppError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR', details = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, { statusCode: 400, code: 'VALIDATION_ERROR', details });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, { statusCode: 404, code: 'NOT_FOUND' });
  }
}

export class SecurityError extends AppError {
  constructor(message = 'Forbidden request', code = 'SECURITY_ERROR') {
    super(message, { statusCode: 403, code });
  }
}

export class UpstreamError extends AppError {
  constructor(message, details = null) {
    super(message, { statusCode: 502, code: 'UPSTREAM_ERROR', details });
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests. Please slow down.') {
    super(message, { statusCode: 429, code: 'RATE_LIMITED' });
  }
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route not found: ${req.method} ${req.path}`,
    },
  });
}

export function createErrorHandler({ logger, isProd = false } = {}) {
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, next) {
    const statusCode =
      Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    const code = err?.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');

    if (statusCode >= 500) {
      logger?.error('Unhandled server error', {
        method: req.method,
        path: req.path,
        statusCode,
        code,
        error: err,
      });
    } else {
      logger?.warn('Client request error', {
        method: req.method,
        path: req.path,
        statusCode,
        code,
        message: err?.message,
      });
    }

    const body = {
      error: {
        code,
        message: statusCode >= 500 && isProd ? 'Internal server error' : err?.message || 'Unknown error',
      },
    };

    if (!isProd && err?.details) {
      body.error.details = err.details;
    }

    res.status(statusCode).json(body);
  };
}
