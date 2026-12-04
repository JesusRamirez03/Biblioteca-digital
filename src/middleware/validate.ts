import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

type ValidationTarget = 'body' | 'query' | 'params';

export function validate(
  schema: ZodType,
  target: ValidationTarget = 'body'
): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[target]);
    if (!result.success) {
      res.status(400).json({
        success: false,
        message: 'Los datos enviados no son válidos',
        errors: result.error.flatten()
      });
      return;
    }

    if (target === 'body') req.body = result.data;
    next();
  };
}
