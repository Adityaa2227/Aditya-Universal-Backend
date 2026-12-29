import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { AppError } from '../../core/errors/AppError';
import { Username, USERNAMES } from './study-sync.members';
import { StudyMember } from './study-sync.model';

const ALGORITHM = 'HS256' as const;
// Keeps a token from another module out, even if the secrets were set to the same value.
const AUDIENCE = 'study-sync';

/**
 * Uses the portfolio's secret unless StudySync is given its own. Sharing it is safe:
 * the audience above and the portfolio's `id` claim stop either token working on the other.
 */
const jwtSecret = (): string | undefined => env.STUDYSYNC_JWT_SECRET || env.PORTFOLIO_JWT_SECRET;

/** Without a secret the module stays off instead of breaking the backend. */
export const isStudySyncConfigured = (): boolean => Boolean(jwtSecret());

/**
 * `pv` = when the password was last changed, so a new password logs out old sessions.
 * No `expiresIn`: StudySync keeps people logged in until they log out or change their
 * password, not on a timer. A token issued before this change keeps its original 30-day
 * expiry — only newly issued tokens are affected.
 */
export const signMemberToken = (username: Username, passwordChangedAt: Date): string =>
  jwt.sign({ pv: passwordChangedAt.getTime() }, jwtSecret() as string, {
    algorithm: ALGORITHM,
    audience: AUDIENCE,
    subject: username,
  });

/** Requires "Authorization: Bearer <token>". The username is stored on res.locals.member. */
export const requireMember = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw AppError.unauthorized('Log in to StudySync to do this.');
    }
    const expired = AppError.unauthorized('Your session expired. Log in again.');

    let payload: jwt.JwtPayload | string;
    try {
      payload = jwt.verify(header.slice(7), jwtSecret() as string, {
        algorithms: [ALGORITHM],
        audience: AUDIENCE,
      });
    } catch {
      throw expired;
    }

    const username = typeof payload === 'object' ? USERNAMES.find((u) => u === payload.sub) : null;
    if (!username) throw expired;
    const member = await StudyMember.findOne({ username }).select('passwordChangedAt').lean();
    const issuedFor = typeof payload === 'object' ? Number(payload.pv) || 0 : 0;
    if (!member || issuedFor < new Date(member.passwordChangedAt).getTime()) throw expired;

    res.locals.member = username;
    next();
  } catch (err) {
    next(err);
  }
};
