import 'express-session';

declare module 'express-session' {
  interface SessionData {
    administrator?: {
      id: number;
      firstName: string;
      lastName: string;
      email: string;
      permissions: string[];
    };
  }
}
