import { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';

/** Limita tentativas de login e cadastro por IP. */
export function createAuthRateLimit(limit = Number(process.env.AUTH_RATE_LIMIT) || 20) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts, try again later' },
  });
}

/** `REGISTRATION_ENABLED=false` fecha o cadastro de novas contas. */
export function registrationGate(_req: Request, res: Response, next: NextFunction): void {
  if (process.env.REGISTRATION_ENABLED === 'false') {
    res.status(403).json({ error: 'Registration is disabled' });
    return;
  }
  next();
}
