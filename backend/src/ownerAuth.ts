import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { zSignInRequest, type ApiError, type Session } from '@app/shared';
import cookieParser from 'cookie-parser';
import { Router, type CookieOptions, type Request, type RequestHandler } from 'express';
import { createSignInLimit } from './signInLimit.ts';

const SESSION_COOKIE = 'owner_session';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

interface OwnerAuthOptions {
  password?: string;
  now: () => Date;
}

interface OwnerAuth {
  sessionRoutes: Router;
  /** Answers 401 unless the owner is signed in. Put it before the handler of an owner route. */
  requireOwner: RequestHandler;
}

const hash = (value: string) => createHash('sha256').update(value).digest();

export function createOwnerAuth({
  // An unknown random password keeps the owner's pages closed when none is set.
  password = randomBytes(32).toString('hex'),
  now,
}: OwnerAuthOptions): OwnerAuth {
  // The key depends on the password, so changing the password ends every session.
  // A slow derivation keeps a leaked cookie from being used to guess the password.
  const signingKey = scryptSync(password, 'call-calendar owner session', 32).toString('hex');
  const passwordHash = hash(password);
  const parseCookies = cookieParser(signingKey);
  const signInLimit = createSignInLimit(now);

  // The cookie holds the moment when the session ends: browsers may keep it for longer.
  const isSignedIn = (req: Request) =>
    Number(req.signedCookies[SESSION_COOKIE] || 0) > now().getTime();

  const getCookieOptions = (req: Request): CookieOptions => ({
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    path: '/api',
  });

  const sessionRoutes = Router();
  sessionRoutes.use(parseCookies);

  sessionRoutes.get('/', (req, res) => {
    const body: Session = { signedIn: isSignedIn(req) };
    res.json(body);
  });

  sessionRoutes.post('/', (req, res) => {
    const request = zSignInRequest.safeParse(req.body);
    if (!request.success) {
      const body: ApiError = { error: 'Bad request' };
      res.status(400).json(body);
      return;
    }

    // Behind a reverse proxy this is the proxy address until `trust proxy` is configured.
    const address = req.ip ?? '';
    if (signInLimit.isReached(address)) {
      const body: ApiError = { error: 'Too many failed attempts' };
      res.status(429).json(body);
      return;
    }

    if (!timingSafeEqual(hash(request.data.password), passwordHash)) {
      signInLimit.addFailure(address);
      const body: ApiError = { error: 'Wrong password' };
      res.status(401).json(body);
      return;
    }

    res.cookie(SESSION_COOKIE, String(now().getTime() + SESSION_DURATION_MS), {
      ...getCookieOptions(req),
      maxAge: SESSION_DURATION_MS,
      signed: true,
    });
    res.status(204).end();
  });

  sessionRoutes.delete('/', (req, res) => {
    res.clearCookie(SESSION_COOKIE, getCookieOptions(req));
    res.status(204).end();
  });

  const checkOwner: RequestHandler = (req, res, next) => {
    if (isSignedIn(req)) {
      next();
      return;
    }
    const body: ApiError = { error: 'Sign in required' };
    res.status(401).json(body);
  };

  return { sessionRoutes, requireOwner: Router().use(parseCookies, checkOwner) };
}
