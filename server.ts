import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import {
  buildAdminOverview,
  advanceFootballServer,
  cashoutCrashRoundServer,
  claimAdminPasscodeServer,
  claimMissionRewardServer,
  getAdminAuthStatus,
  getFootballStateServer,
  getPublicAppState,
  loginAdminServer,
  playLottoRoundServer,
  playWheelRoundServer,
  placeFootballBetServer,
  requestWithdrawalServer,
  resetWalletServer,
  reviewWithdrawalAdmin,
  startCrashRoundServer,
  tickCrashRoundServer,
  topUpDemoServer,
  updateConfigAdmin,
  verifyAdminToken,
} from './server/spinxStore.ts';
import type { DemoConfig } from './src/types/index.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Lightweight in-memory rate limiter for Admin auth routes
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function rateLimitAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const bucket = authAttempts.get(key);
  if (!bucket || bucket.resetAt < now) {
    authAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    next();
    return;
  }
  if (bucket.count >= 15) {
    res.status(429).json({
      error: 'Too many authentication attempts. Please wait a few minutes and try again.',
    });
    return;
  }
  bucket.count += 1;
  next();
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Invalid or expired Admin session token.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Public Demo Player State & Games API ---
  app.get('/api/state', (_req, res) => {
    res.json(getPublicAppState());
  });

  app.post('/api/wallet/topup', (req, res) => {
    const amount = Number(req.body?.amount);
    const phoneRef =
      typeof req.body?.phoneRef === 'string' ? req.body.phoneRef.trim() : undefined;
    const result = topUpDemoServer(amount, phoneRef);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/wallet/withdraw', (req, res) => {
    const amount = Number(req.body?.amount);
    const accountRef =
      typeof req.body?.accountRef === 'string' ? req.body.accountRef : '';
    const result = requestWithdrawalServer(amount, accountRef);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/wallet/reset', (_req, res) => {
    res.json(resetWalletServer());
  });

  app.post('/api/games/wheel/spin', (req, res) => {
    const stake = Number(req.body?.stake);
    const result = playWheelRoundServer(stake);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/games/crash/start', (req, res) => {
    const stake = Number(req.body?.stake);
    const rawAuto = req.body?.autoCashOut;
    const autoCashOut =
      rawAuto === null || rawAuto === undefined ? null : Number(rawAuto);
    const result = startCrashRoundServer(stake, autoCashOut);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/games/crash/tick', (_req, res) => {
    res.json(tickCrashRoundServer());
  });

  app.post('/api/games/crash/cashout', (_req, res) => {
    const result = cashoutCrashRoundServer();
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/games/lotto/draw', (req, res) => {
    const selectedNumbers = Array.isArray(req.body?.selectedNumbers)
      ? req.body.selectedNumbers.map((n: unknown) => Number(n))
      : [];
    const result = playLottoRoundServer(selectedNumbers);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/games/football/state', (_req, res) => {
    res.json(getFootballStateServer());
  });

  app.post('/api/games/football/bets', (req, res) => {
    const result = placeFootballBetServer({
      matchId: req.body?.matchId,
      selection: req.body?.selection,
      stake: Number(req.body?.stake),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/missions/:id/claim', (req, res) => {
    const id = String(req.params.id || '');
    const result = claimMissionRewardServer(id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // --- Admin Authentication & Control Plane ---
  app.get('/api/admin/status', (_req, res) => {
    res.json(getAdminAuthStatus());
  });

  app.post('/api/admin/claim', rateLimitAdminAuth, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = claimAdminPasscodeServer(passcode);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ token: result.token });
  });

  app.post('/api/admin/login', rateLimitAdminAuth, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = loginAdminServer(passcode);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ token: result.token });
  });

  app.get('/api/admin/overview', requireAdminAuth, (_req, res) => {
    res.json(buildAdminOverview());
  });

  app.post('/api/admin/withdrawals/:id/review', requireAdminAuth, (req, res) => {
    const id = String(req.params.id || '');
    const action = req.body?.action;
    if (action !== 'APPROVE' && action !== 'REJECT') {
      res.status(400).json({ error: 'Action must be APPROVE or REJECT.' });
      return;
    }
    const adminNote =
      typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined;
    const result = reviewWithdrawalAdmin(id, action, adminNote);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.overview);
  });

  app.put('/api/admin/config', requireAdminAuth, (req, res) => {
    const nextConfig = req.body?.config as DemoConfig | undefined;
    const summary =
      typeof req.body?.summary === 'string'
        ? req.body.summary
        : 'Updated demo settings via Admin Console';
    if (!nextConfig || typeof nextConfig !== 'object') {
      res.status(400).json({ error: 'Missing config payload.' });
      return;
    }
    const result = updateConfigAdmin(nextConfig, summary);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.overview);
  });

  app.post('/api/admin/wallet/reset', requireAdminAuth, (_req, res) => {
    resetWalletServer();
    res.json(buildAdminOverview());
  });

  // --- Frontend Dev / Static Hosting ---
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  advanceFootballServer();
  setInterval(() => {
    try {
      advanceFootballServer();
    } catch (error) {
      console.error('Virtual football scheduler failed:', error);
    }
  }, 250);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bet Mtaani server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SpinX server:', err);
  process.exit(1);
});
