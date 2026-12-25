import { expect, test } from 'vitest';
import request from 'supertest';
import app from '../../src/app';

test('API responds without a database', async () => {
  const response = await request(app).get('/api/health').expect(200);
  expect(response.body).toEqual({ status: 'ok', service: 'recruitiq-backend' });
});
