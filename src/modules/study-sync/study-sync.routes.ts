// StudySync: a DSA study tracker for three friends (mounted at /api/v1/study-sync)

import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { AppError } from '../../core/errors/AppError';
import { validateRequest } from '../../core/middleware/validate';
import { isStudySyncConfigured, requireMember } from './study-sync.auth';
import { StudySyncController as C } from './study-sync.controller';
import { ensureStudySyncIndexes } from './study-sync.model';
import { startReminderScheduler } from './study-sync.notifications';
import {
  dateParamSchema,
  entriesQuerySchema,
  entryInputSchema,
  loginSchema,
  monthQuerySchema,
  passwordChangeSchema,
  recoveryCodeSchema,
  registerSchema,
  resetSchema,
  subscriptionSchema,
  unsubscribeSchema,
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

// Slows down password guessing: 10 failed logins or sign-ups per 15 minutes per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many failed attempts. Try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED',
      ),
    );
  },
});

// Reset and password checks: 10 failures per 15 minutes per address, and per name.
const guessLimiter = (keyGenerator?: (req: Request, res: Response) => string) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => {
      next(
        new AppError(
          'Too many failed attempts. Try again in 15 minutes.',
          429,
          'RATE_LIMIT_EXCEEDED',
        ),
      );
    },
  });
const resetByAddress = guessLimiter();
const resetByName = guessLimiter((req) => (req.body as { username: string }).username);
const passwordByMember = guessLimiter((_req, res) => res.locals.member as string);

/** Never write before the unique indexes exist. */
const withIndexes = (_req: Request, _res: Response, next: NextFunction): void => {
  ensureStudySyncIndexes().then(() => next(), next);
};

router.post('/auth/login', loginLimiter, validateRequest({ body: loginSchema }), C.login);

router.post(
  '/auth/register',
  loginLimiter,
  validateRequest({ body: registerSchema }),
  withIndexes,
  C.register,
);

router.post(
  '/auth/reset',
  validateRequest({ body: resetSchema }),
  resetByAddress,
  resetByName,
  C.resetPassword,
);

// Everything below needs a logged-in member.
router.use(requireMember);

router.get('/auth/me', C.me);
router.post(
  '/auth/password',
  validateRequest({ body: passwordChangeSchema }),
  passwordByMember,
  C.changePassword,
);
router.post(
  '/auth/recovery-code',
  validateRequest({ body: recoveryCodeSchema }),
  passwordByMember,
  C.recoveryCode,
);
router.get('/members', C.members);
router.get('/entries', validateRequest({ query: entriesQuerySchema }), C.listEntries);
router.patch(
  '/entries/:date',
  validateRequest({ params: dateParamSchema, body: entryInputSchema }),
  withIndexes,
  C.saveEntry,
);
router.get('/push/public-key', C.publicKey);
router.post('/push/subscribe', validateRequest({ body: subscriptionSchema }), C.subscribe);
router.delete('/push/subscribe', validateRequest({ body: unsubscribeSchema }), C.unsubscribe);
router.post('/nudge/:username', C.nudge);
router.get('/month', validateRequest({ query: monthQuerySchema }), C.month);
router.get('/summary', validateRequest({ query: monthQuerySchema }), C.summary);

startReminderScheduler(isStudySyncConfigured);

export const studySyncRoutes = router;
