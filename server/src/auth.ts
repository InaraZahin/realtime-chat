import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { User } from './store.ts';

export class Auth {
  private readonly secret: string;
  private readonly ttlSeconds: number;

  constructor(secret: string, ttlSeconds: number) {
    this.secret = secret;
    this.ttlSeconds = ttlSeconds;
  }

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  issue(user: User): string {
    return jwt.sign({ username: user.username }, this.secret, {
      subject: String(user.id),
      expiresIn: this.ttlSeconds,
      algorithm: 'HS256',
    });
  }

  /** Returns the user in a valid token, or undefined for a missing, expired or forged token. */
  verify(token: string | undefined): User | undefined {
    if (!token) return undefined;
    try {
      const payload = jwt.verify(token, this.secret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      return { id: Number(payload.sub), username: String(payload.username) };
    } catch {
      return undefined;
    }
  }

  /** Express middleware: requires "Authorization: Bearer <token>". */
  required = (req: Request, res: Response, next: NextFunction): void => {
    const header = req.get('authorization');
    const user = this.verify(header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.locals.user = user;
    next();
  };
}
