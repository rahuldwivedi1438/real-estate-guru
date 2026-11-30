// Real eState Guru API server. Serves the built React client too (single port).
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, get } from './db.js';
import { loadUser, requireAuth } from './lib/auth.js';
import { writable, HttpError, maskBuyerPhones } from './lib/common.js';
import { startJobs } from './lib/jobs.js';

import authRoutes from './routes/auth.js';
import notificationRoutes from './routes/notifications.js';
import uploadRoutes from './routes/uploads.js';
import metaRoutes from './routes/meta.js';
import superAdminRoutes from './routes/superadmin.js';
import projectRoutes from './routes/projects.js';
import leadRoutes from './routes/leads.js';
import clientRoutes from './routes/clients.js';
import dashboardRoutes from './routes/dashboard.js';
import employeeRoutes from './routes/employees.js';
import attendanceRoutes from './routes/attendance.js';
import leaveRoutes from './routes/leave.js';
import expenseRoutes from './routes/expenses.js';
import requestRoutes from './routes/requests.js';
import ticketRoutes from './routes/tickets.js';
import settingsRoutes from './routes/settings.js';
import subscriptionRoutes from './routes/subscription.js';
import profileRoutes from './routes/profile.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Seed on first run so the app works out of the box.
if (!get("SELECT name FROM sqlite_master WHERE type='table' AND name='companies'") || !get('SELECT id FROM companies LIMIT 1')) {
  const { seed } = await import('./seed.js');
  seed();
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '12mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(UPLOAD_DIR));
app.use('/api', loadUser);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/meta/search', maskBuyerPhones);
app.use('/api/meta', metaRoutes);

// Super Admin (platform) portal
app.use('/api/sa', requireAuth('platform'), superAdminRoutes);

// Company (tenant) portal — every route is tenant-scoped via req.user.company_id
const company = [requireAuth('company')];
app.use('/api/subscription', ...company, subscriptionRoutes);
app.use('/api/profile', ...company, profileRoutes);
app.use('/api/projects', ...company, writable, projectRoutes);
app.use('/api/leads', ...company, maskBuyerPhones, writable, leadRoutes);
app.use('/api/clients', ...company, maskBuyerPhones, writable, clientRoutes);
app.use('/api/dashboard', ...company, maskBuyerPhones, dashboardRoutes);
app.use('/api/employees', ...company, writable, employeeRoutes);
app.use('/api/attendance', ...company, writable, attendanceRoutes);
app.use('/api/leave', ...company, writable, leaveRoutes);
app.use('/api/expenses', ...company, writable, expenseRoutes);
app.use('/api/requests', ...company, writable, requestRoutes);
app.use('/api/tickets', ...company, writable, ticketRoutes);
app.use('/api/settings', ...company, writable, settingsRoutes);

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API route not found')));

// Built client (npm run build) — SPA fallback
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message, ...(err.extra || {}) });
});

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, () => {
  console.log(`\n  Real eState Guru API running on http://localhost:${PORT}`);
  if (fs.existsSync(dist)) console.log(`  Web app: http://localhost:${PORT}\n`);
  startJobs();
});
