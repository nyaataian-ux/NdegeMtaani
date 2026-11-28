import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import {
  buildAdminOverview,
  advanceFootballServer,
  cashoutCrashRoundServer,
  claimAdminPasscodeServer,
  claimMissionRewardServer,
  dryRunTestCallbackPayloadServer,
  getAdminAuthStatus,
  getAdminMpesaCallbacks,
  getFootballStateServer,
  getPaymentCallbackHealth,
  getPaymentGatewayStatusSummary,
  getPublicAppState,
  handleMpesaB2CResultServer,
  handleMpesaB2CTimeoutServer,
  handleMpesaStkCallbackServer,
  initiateMpesaStkDepositServer,
  loginAdminServer,
  playLottoRoundServer,
  playWheelRoundServer,
  placeFootballBetServer,
  refreshMpesaStkStatusServer,
  requestWithdrawalServer,
  resetWalletServer,
  reviewWithdrawalAdmin,
  startCrashRoundServer,
  testMpesaAuthAdmin,
  tickCrashRoundServer,
  topUpDemoServer,
  updateConfigAdmin,
  verifyAdminToken,
} from './server/spinxStore.ts';
import {
  getMpesaDarajaStatus,
  getMpesaEnvironment,
  verifyCallbackToken,
} from './server/mpesaDaraja.ts';
import type { DemoConfig } from './src/types/index.ts';

function extractTrustedRequestOrigin(req: Request): string | undefined {
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol;
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host')?.trim();
  if (!proto || !host) return undefined;
  return `${proto}://${host}`;
}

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
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'bet-mtaani',
      mpesaEnvironment: getMpesaEnvironment(),
    });
  });

  // --- Public Demo Player State & Games API ---
  app.get('/api/state', (req, res) => {
    res.json(getPublicAppState(extractTrustedRequestOrigin(req)));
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
    const result = requestWithdrawalServer(
      amount,
      accountRef,
      extractTrustedRequestOrigin(req)
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/wallet/reset', (_req, res) => {
    res.json(resetWalletServer());
  });

  // --- Safaricom M-Pesa Daraja API Routes ---
  app.get('/api/mpesa/status', (req, res) => {
    res.json(getMpesaDarajaStatus(extractTrustedRequestOrigin(req)));
  });

  app.post('/api/mpesa/stkpush', async (req, res) => {
    const amount = Number(req.body?.amount);
    const phone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const result = await initiateMpesaStkDepositServer(
      amount,
      phone,
      extractTrustedRequestOrigin(req)
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  async function handlePaymentStatusLookup(req: Request, res: Response): Promise<void> {
    const checkoutRequestId = String(req.params.checkoutRequestId || '').trim();
    if (!checkoutRequestId || checkoutRequestId.length > 120) {
      res.status(400).json({ error: 'Invalid CheckoutRequestID.' });
      return;
    }
    const result = await refreshMpesaStkStatusServer(
      checkoutRequestId,
      extractTrustedRequestOrigin(req)
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  }

  app.get('/api/payments/status', (req, res) => {
    res.json(getPaymentGatewayStatusSummary(extractTrustedRequestOrigin(req)));
  });

  app.get('/api/payments/callback/health', (req, res) => {
    res.json(getPaymentCallbackHealth(extractTrustedRequestOrigin(req)));
  });

  app.post('/api/payments/callback/test', (req, res) => {
    if (isProd) {
      res.status(403).json({
        error: 'Simulated test callback endpoint is disabled in production.',
      });
      return;
    }
    const result = dryRunTestCallbackPayloadServer(req.body);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/payments/status/:checkoutRequestId', (req, res) => {
    void handlePaymentStatusLookup(req, res);
  });

  app.get('/api/mpesa/stk/status/:checkoutRequestId', (req, res) => {
    void handlePaymentStatusLookup(req, res);
  });

  function requireMpesaCallbackSecret(req: Request, res: Response, next: NextFunction): void {
    const tokenFromQuery = typeof req.query?.token === 'string' ? req.query.token : undefined;
    const tokenFromHeader = req.header('x-mpesa-callback-token') ?? undefined;
    const check = verifyCallbackToken(tokenFromQuery || tokenFromHeader);
    if (!check.configured) {
      console.warn(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          component: 'mpesa-daraja',
          event: 'mpesa_callback_rejected',
          reason: 'secret_not_configured',
          path: req.path,
        })
      );
      res.status(503).json({ error: 'M-Pesa callback secret is not configured.' });
      return;
    }
    if (!check.valid) {
      console.warn(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          component: 'mpesa-daraja',
          event: 'mpesa_callback_rejected',
          reason: 'invalid_callback_token',
          path: req.path,
        })
      );
      res.status(403).json({ error: 'Invalid M-Pesa callback token.' });
      return;
    }
    next();
  }

  function handleStkCallbackRoute(req: Request, res: Response): void {
    try {
      const outcome = handleMpesaStkCallbackServer(req.body);
      if (!outcome.accepted) {
        res.status(400).json({ ResultCode: 1, ResultDesc: outcome.reason ?? 'Rejected' });
        return;
      }
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          component: 'mpesa-daraja',
          event: 'mpesa_callback_error',
          error: error instanceof Error ? error.message : 'unknown',
        })
      );
      res.status(500).json({ ResultCode: 1, ResultDesc: 'Callback processing error' });
    }
  }

  app.post('/api/payments/callback', requireMpesaCallbackSecret, handleStkCallbackRoute);
  app.post('/api/mpesa/callback', requireMpesaCallbackSecret, handleStkCallbackRoute);

  app.post('/api/mpesa/b2c/result', requireMpesaCallbackSecret, (req, res) => {
    const outcome = handleMpesaB2CResultServer(req.body);
    if (!outcome.accepted) {
      res.status(400).json({ ResultCode: 1, ResultDesc: 'Rejected' });
      return;
    }
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  app.post('/api/mpesa/b2c/timeout', requireMpesaCallbackSecret, (req, res) => {
    const outcome = handleMpesaB2CTimeoutServer(req.body);
    if (!outcome.accepted) {
      res.status(400).json({ ResultCode: 1, ResultDesc: 'Rejected' });
      return;
    }
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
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

  app.get('/api/admin/overview', requireAdminAuth, (req, res) => {
    res.json(buildAdminOverview(extractTrustedRequestOrigin(req)));
  });

  app.get('/api/admin/mpesa/callbacks', requireAdminAuth, (_req, res) => {
    res.json({ callbacks: getAdminMpesaCallbacks() });
  });

  app.post('/api/admin/mpesa/test-auth', requireAdminAuth, async (req, res) => {
    const result = await testMpesaAuthAdmin(extractTrustedRequestOrigin(req));
    res.json(result);
  });

  app.post('/api/admin/withdrawals/:id/review', requireAdminAuth, async (req, res) => {
    const id = String(req.params.id || '');
    const action = req.body?.action;
    if (action !== 'APPROVE' && action !== 'REJECT') {
      res.status(400).json({ error: 'Action must be APPROVE or REJECT.' });
      return;
    }
    const adminNote =
      typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined;
    const result = await reviewWithdrawalAdmin(
      id,
      action,
      adminNote,
      extractTrustedRequestOrigin(req)
    );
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
    const result = updateConfigAdmin(
      nextConfig,
      summary,
      extractTrustedRequestOrigin(req)
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.overview);
  });

  app.post('/api/admin/wallet/reset', requireAdminAuth, (req, res) => {
    resetWalletServer();
    res.json(buildAdminOverview(extractTrustedRequestOrigin(req)));
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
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

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      if (req.path.startsWith('/api/payments/callback') || req.path.startsWith('/api/mpesa/')) {
        res.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid JSON payload' });
        return;
      }
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    console.error(
      `[Server] Request error on ${req.method} ${req.path}: ${err instanceof Error ? err.message : 'unknown'}`
    );
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error.' });
    }
  });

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
