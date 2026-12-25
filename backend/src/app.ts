import express, { NextFunction, Request, Response } from 'express';
import healthRouter from './routes/health';
import authRouter from './routes/auth';
import cyclesRouter from './routes/billing-cycles';
import transactionsRouter from './routes/transactions';
import exportRouter from './routes/export';
import importRouter from './routes/import';
import { CycleRangeError } from './services/cycle-resolver';

const app = express();

app.use(express.json());

// Routes
app.use('/health', healthRouter);
app.use('/auth', authRouter);
app.use('/cycles', cyclesRouter);
app.use('/transactions', transactionsRouter);
app.use('/export', exportRouter);
app.use('/import', importRouter);

// Erros não tratados pelos controllers
app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof CycleRangeError) {
    res.status(400).json({ error: err.message });
    return;
  }
  // Erros do body-parser já trazem o status (ex: JSON inválido → 400)
  const status = (err as Error & { status?: number }).status;
  if (status && status < 500) {
    res.status(status).json({ error: 'Invalid request' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
