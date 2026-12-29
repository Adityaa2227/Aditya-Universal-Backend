// StudySync: a DSA study tracker for three friends (mounted at /api/v1/study-sync)

import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { AppError } from '../../core/errors/AppError';
import { validateRequest } from '../../core/middleware/validate';
import { isStudySyncConfigured, requireMember } from './study-sync.auth';
import { StudySyncController as C } from './study-sync.controller';
import { ensureStudySyncIndexes, ensureTaskIndexes } from './study-sync.model';
import { startReminderScheduler } from './study-sync.notifications';
import {
  createTaskSchema,
  dateParamSchema,
  entriesQuerySchema,
  entryInputSchema,
  loginSchema,
  monthQuerySchema,
  notifySchema,
  refineNoteSchema,
  registerSchema,
  subscriptionSchema,
  taskParamSchema,
  updateTaskSchema,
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

const withTaskIndexes = (_req: Request, _res: Response, next: NextFunction): void => {
  ensureTaskIndexes().then(() => next(), next);
};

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
router.post('/entries/refine', validateRequest({ body: refineNoteSchema }), C.refineNote);
router.get('/push/public-key', C.publicKey);
router.post('/push/subscribe', validateRequest({ body: subscriptionSchema }), C.subscribe);
router.delete('/push/subscribe', validateRequest({ body: unsubscribeSchema }), C.unsubscribe);
router.post('/nudge/:username', C.nudge);
router.post('/notify', validateRequest({ body: notifySchema }), C.notify);
router.get('/tasks', C.listTasks);
router.post('/tasks', validateRequest({ body: createTaskSchema }), withTaskIndexes, C.createTask);
router.patch(
  '/tasks/:id',
  validateRequest({ params: taskParamSchema, body: updateTaskSchema }),
  C.updateTask,
);
router.delete('/tasks/:id', validateRequest({ params: taskParamSchema }), C.deleteTask);
router.post('/tasks/:id/remind', validateRequest({ params: taskParamSchema }), C.remindTask);
router.get('/month', validateRequest({ query: monthQuerySchema }), C.month);
router.get('/summary', validateRequest({ query: monthQuerySchema }), C.summary);

startReminderScheduler(isStudySyncConfigured);

export const studySyncRoutes = router;
