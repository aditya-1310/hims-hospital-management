import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { prisma } from './db.js';
import { HttpError } from './errors.js';

export const COOKIE = 'hims_token';
const TTL_SECONDS = 8 * 60 * 60; // one hospital shift

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  doctorId: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET is not set');
  return s;
}

export function setSession(res: Response, userId: number) {
  const token = jwt.sign({ sub: String(userId) }, secret(), { expiresIn: TTL_SECONDS });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TTL_SECONDS * 1000,
  });
}

// Verifies the session cookie and reloads the user, so a deactivated
// account or changed role takes effect on the very next request.
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Please log in');
  let userId: number;
  try {
    userId = Number((jwt.verify(token, secret()) as jwt.JwtPayload).sub);
  } catch {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Session expired, please log in again');
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { doctor: { select: { id: true } } } });
  if (!user || !user.active) throw new HttpError(401, 'UNAUTHENTICATED', 'Please log in');
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role, doctorId: user.doctor?.id ?? null };
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Your role is not allowed to do this');
    }
    next();
  };
}
