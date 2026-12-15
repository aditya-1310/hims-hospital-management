import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requireAuth } from './auth.js';
import { errorHandler, notFound } from './errors.js';
import { authRouter } from './routes/auth.js';
import { patientsRouter } from './routes/patients.js';
import { departmentsRouter, doctorsRouter } from './routes/doctors.js';
import { appointmentsRouter } from './routes/appointments.js';
import { bedsRouter, wardsRouter } from './routes/beds.js';
import { admissionsRouter } from './routes/admissions.js';
import { billsRouter } from './routes/bills.js';
import { auditRouter, dashboardRouter, ratesRouter, usersRouter } from './routes/admin.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);

  const api = express.Router();
  api.use(requireAuth);
  api.use('/patients', patientsRouter);
  api.use('/departments', departmentsRouter);
  api.use('/doctors', doctorsRouter);
  api.use('/appointments', appointmentsRouter);
  api.use('/wards', wardsRouter);
  api.use('/beds', bedsRouter);
  api.use('/admissions', admissionsRouter);
  api.use('/bills', billsRouter);
  api.use('/rates', ratesRouter);
  api.use('/users', usersRouter);
  api.use('/audit-logs', auditRouter);
  api.use('/dashboard', dashboardRouter);
  app.use('/api', api);
  app.use('/api', () => {
    throw notFound('Endpoint');
  });

  // In production the same service serves the built React app.
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
