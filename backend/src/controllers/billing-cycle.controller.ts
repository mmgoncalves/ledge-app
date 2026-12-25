import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middlewares/authenticate';
import * as cycleService from '../services/billing-cycle.service';

const historySchema = z.object({
  past: z.coerce.number().int().min(1).max(36).default(6),
  future: z.coerce.number().int().min(0).max(36).default(6),
});

export async function getCycleHistory(req: AuthRequest, res: Response): Promise<void> {
  const parsed = historySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation error', details: parsed.error.flatten() });
    return;
  }

  const { past, future } = parsed.data;
  res.json(await cycleService.getCycleHistory(req.userId!, past, future));
}

export async function getCycleNeighbors(req: AuthRequest, res: Response): Promise<void> {
  const neighbors = await cycleService.getCycleNeighbors(req.userId!, String(req.params.id));
  if (!neighbors) {
    res.status(404).json({ error: 'Cycle not found' });
    return;
  }
  res.json(neighbors);
}

export async function listCycles(req: AuthRequest, res: Response): Promise<void> {
  const cycles = await cycleService.getCycles(req.userId!);
  res.json(cycles);
}

export async function getCurrentCycle(req: AuthRequest, res: Response): Promise<void> {
  const cycle = await cycleService.getCurrentCycle(req.userId!);
  if (!cycle) {
    res.status(404).json({ error: 'No active cycle found' });
    return;
  }
  res.json(cycle);
}

export async function getCycleById(req: AuthRequest, res: Response): Promise<void> {
  const cycle = await cycleService.getCycleById(req.userId!, String(req.params.id));
  if (!cycle) {
    res.status(404).json({ error: 'Cycle not found' });
    return;
  }
  res.json(cycle);
}

export async function createCycle(req: AuthRequest, res: Response): Promise<void> {
  const parsed = cycleService.createCycleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation error', details: parsed.error.flatten() });
    return;
  }

  const cycle = await cycleService.createCycle(req.userId!, parsed.data);
  if (!cycle) {
    res.status(409).json({ error: 'Cycle overlaps an existing one' });
    return;
  }
  res.status(201).json(cycle);
}

export async function changeCutDay(req: AuthRequest, res: Response): Promise<void> {
  const parsed = cycleService.changeCutDaySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Validation error', details: parsed.error.flatten() });
    return;
  }

  const cycle = await cycleService.changeCutDay(req.userId!, parsed.data.cutDay);
  if (!cycle) {
    res.status(404).json({ error: 'No billing cycle found' });
    return;
  }
  res.json(cycle);
}

export async function getCycleSummary(req: AuthRequest, res: Response): Promise<void> {
  const summary = await cycleService.getCycleSummary(req.userId!, String(req.params.id));
  if (!summary) {
    res.status(404).json({ error: 'Cycle not found' });
    return;
  }
  res.json(summary);
}
