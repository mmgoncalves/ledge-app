import express from 'express';
import request from 'supertest';
import { createAuthRateLimit, registrationGate } from '../../src/middlewares/auth-limits';

const ok = (_req: express.Request, res: express.Response) => {
  res.sendStatus(200);
};

describe('auth rate limit', () => {
  it('returns 429 after the limit', async () => {
    const app = express().use(createAuthRateLimit(2)).get('/', ok);

    expect((await request(app).get('/')).status).toBe(200);
    expect((await request(app).get('/')).status).toBe(200);
    expect((await request(app).get('/')).status).toBe(429);
  });
});

describe('registrationGate', () => {
  const app = express().get('/', registrationGate, ok);
  afterEach(() => delete process.env.REGISTRATION_ENABLED);

  it('lets requests through by default', async () => {
    expect((await request(app).get('/')).status).toBe(200);
  });

  it('returns 403 when registration is disabled', async () => {
    process.env.REGISTRATION_ENABLED = 'false';
    expect((await request(app).get('/')).status).toBe(403);
  });
});
