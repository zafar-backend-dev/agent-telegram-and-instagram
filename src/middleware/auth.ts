import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Tizimga Google hisobingiz bilan kiring.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Avtorizatsiya tokeni bo‘sh.',
    });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({
      ok: false,
      errorType: 'Authorization failed',
      message: 'Sessiya yaroqsiz yoki muddati tugagan. Qayta kiring.',
    });
  }
};
