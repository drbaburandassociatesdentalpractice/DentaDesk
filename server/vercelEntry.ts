import type { Request, Response } from 'express';
import { createApiApp } from './apiApp';

const apiApp = createApiApp();

export default function handler(req: Request, res: Response) {
  // Normalize path in case a proxy/rewrite strips the leading /api prefix
  if (req.url && !req.url.startsWith('/api/') && req.url !== '/api') {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  return apiApp(req, res);
}
