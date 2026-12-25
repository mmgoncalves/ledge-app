import { Router } from 'express';
import { registerHandler, loginHandler } from '../controllers/auth.controller';
import { createAuthRateLimit, registrationGate } from '../middlewares/auth-limits';

const router = Router();

router.use(createAuthRateLimit());

router.post('/register', registrationGate, registerHandler);
router.post('/login', loginHandler);

export default router;
