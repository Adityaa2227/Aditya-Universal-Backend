// StudySync: a DSA study tracker for three friends (mounted at /api/v1/study-sync)

import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { AppError } from '../../core/errors/AppError';
import { validateRequest } from '../../core/middleware/validate';
import { isStudySyncConfigured, requireMember } from './study-sync.auth';
import { StudySyncController as C } from './study-sync.controller';
import { ensureStudySyncIndexes } from './study-sync.model';
import {
  dateParamSchema,
  entriesQuerySchema,
  entryInputSchema,
  loginSchema,
  monthQuerySchema,
} from './study-sync.validation';

const router = Router();

router.use((_req: Request, _res: Response, next: NextFunction) => {
  if (!isStudySyncConfigured()) {
    return next(
      new AppError(
        'StudySync API is not configured (PORTFOLIO_JWT_SECRET or STUDYSYNC_JWT_SECRET).',
        503,
        'SERVICE_UNAVAILABLE',
      ),
    );
  }
  return next();
});

// Slows down password guessing: 10 failed logins per 15 minutes per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError('Too many login attempts. Try again in 15 minutes.', 429, 'RATE_LIMIT_EXCEEDED'),
    );
  },
});

/** Never write before the unique indexes exist. */
const withIndexes = (_req: Request, _res: Response, next: NextFunction): void => {
  ensureStudySyncIndexes().then(() => next(), next);
};

router.post('/auth/login', loginLimiter, validateRequest({ body: loginSchema }), C.login);

// Everything below needs a logged-in member.
router.use(requireMember);

router.get('/auth/me', C.me);
router.get('/members', C.members);
router.get('/entries', validateRequest({ query: entriesQuerySchema }), C.listEntries);
router.patch(
  '/entries/:date',
  validateRequest({ params: dateParamSchema, body: entryInputSchema }),
  withIndexes,
  C.saveEntry,
);
router.get('/month', validateRequest({ query: monthQuerySchema }), C.month);
router.get('/summary', validateRequest({ query: monthQuerySchema }), C.summary);

export const studySyncRoutes = router;
