import express, { Router } from 'express';
import { authenticate } from '../middlewares/authenticate';
import { importData } from '../controllers/import.controller';

const router = Router();

router.use(authenticate);

router.post('/', express.text({ type: 'text/csv', limit: '1mb' }), importData);

export default router;
