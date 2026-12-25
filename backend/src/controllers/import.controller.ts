import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middlewares/authenticate';
import { importRows, parseRows } from '../services/import.service';

export async function importData(req: AuthRequest, res: Response): Promise<void> {
  if (typeof req.body !== 'string') {
    res.status(415).json({ error: 'Send the file as Content-Type: text/csv' });
    return;
  }

  const dryRun = z.enum(['true', 'false']).default('false').safeParse(req.query.dryRun);
  if (!dryRun.success) {
    res.status(400).json({ error: 'Invalid dryRun. Use true or false' });
    return;
  }

  const { rows, errors } = parseRows(req.body);
  if (errors.length) {
    res.status(400).json({ imported: 0, skipped: 0, errors: errors.slice(0, 50) });
    return;
  }

  const result = await importRows(req.userId!, rows, dryRun.data === 'true');
  if (!result) {
    res.status(409).json({ error: 'Create your first billing cycle before importing' });
    return;
  }
  res.json({ ...result, errors: [] });
}
