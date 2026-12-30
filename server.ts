import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type { DatasetRole } from './src/shared/types.ts';
import {
  deleteDatasetById,
  executeAndPersistAnalysis,
  getAnalysisDetail,
  getDatasetById,
  getDb,
  getOverviewMetrics,
  listAlerts,
  listAnalyses,
  listDatasets,
  loadDatasetTable,
  saveDatasetRecord,
  setAlertAcknowledged,
} from './src/server/db.ts';
import {
  ALL_SYNTHETIC_FEATURES,
  generateSyntheticDatasetPair,
} from './src/server/syntheticGenerator.ts';
import {
  buildCsvReport,
  buildHtmlReport,
  buildJsonReport,
} from './src/server/reportBuilder.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedMime = new Set([
      'text/csv',
      'application/csv',
      'text/x-csv',
      'application/x-csv',
      'text/comma-separated-values',
      'application/vnd.ms-excel',
      'text/plain',
      'application/octet-stream',
    ]);
    if (ext !== '.csv' || (file.mimetype && !allowedMime.has(file.mimetype.toLowerCase()))) {
      cb(new Error('Only valid CSV (.csv) files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

const generateSchema = z.object({
  scenario: z.enum([
    'none',
    'mean_shift',
    'variance_shift',
    'sudden_change',
    'categorical_shift',
  ]),
  sampleSize: z.number().int().min(80).max(5000).default(500),
  strength: z.number().min(0.1).max(1.0).default(0.75),
  targetFeatures: z.array(z.string()).max(20).default([]),
  missingRate: z.number().min(0).max(0.15).optional().default(0.015),
  labelPrefix: z.string().max(80).optional(),
});

const runAnalysisSchema = z.object({
  reference_dataset_id: z.string().min(1),
  current_dataset_id: z.string().min(1),
  thresholds: z
    .object({
      ksAlpha: z.number().min(0.001).max(0.25).optional(),
      psiWarning: z.number().min(0.01).max(1).optional(),
      psiCritical: z.number().min(0.02).max(2).optional(),
      chiSquareAlpha: z.number().min(0.001).max(0.25).optional(),
      jsdWarning: z.number().min(0.005).max(0.9).optional(),
      jsdCritical: z.number().min(0.01).max(1.0).optional(),
      useFdrCorrection: z.boolean().optional(),
      numBins: z.number().int().min(4).max(20).optional(),
    })
    .refine(
      (t) =>
        t.psiWarning === undefined ||
        t.psiCritical === undefined ||
        t.psiCritical >= t.psiWarning,
      { message: 'PSI Critical threshold must be greater than or equal to PSI Warning.' }
    )
    .refine(
      (t) =>
        t.jsdWarning === undefined ||
        t.jsdCritical === undefined ||
        t.jsdCritical >= t.jsdWarning,
      { message: 'JSD Critical threshold must be greater than or equal to JSD Warning.' }
    )
    .optional(),
});

const acknowledgeSchema = z.object({
  acknowledged: z.boolean(),
});

function sanitizeId(raw: string): string {
  return String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
}

async function startServer(): Promise<void> {
  // Initialize SQLite schema & deterministic baseline datasets
  getDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const handleUpload = (role: DatasetRole) => (req: Request, res: Response) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please attach a CSV file using the "file" field.' });
        return;
      }
      try {
        const customName =
          typeof req.body?.name === 'string' && req.body.name.trim()
            ? req.body.name.trim().slice(0, 120)
            : file.originalname.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ');
        const dataset = saveDatasetRecord({
          name: customName,
          filename: file.originalname,
          role,
          csvContent: file.buffer.toString('utf8'),
          isSynthetic: false,
        });
        res.status(201).json(dataset);
      } catch (parseErr) {
        const message =
          parseErr instanceof Error ? parseErr.message : 'Failed to parse CSV file.';
        res.status(400).json({ error: message });
      }
    });
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    const db = getDb();
    const dsCount = (db.prepare('SELECT COUNT(*) as c FROM datasets').get() as { c: number }).c;
    const anCount = (db.prepare('SELECT COUNT(*) as c FROM analyses').get() as { c: number }).c;
    res.json({
      status: 'healthy',
      engine: 'DriftGuard Statistical Engine (KS, PSI, Chi-Square, JSD, BH-FDR)',
      database: 'sqlite',
      datasetsCount: dsCount,
      analysesCount: anCount,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/overview', (_req: Request, res: Response) => {
    res.json(getOverviewMetrics());
  });

  app.get('/api/datasets', (_req: Request, res: Response) => {
    res.json(listDatasets());
  });

  app.post('/api/datasets/reference', handleUpload('reference'));
  app.post('/api/datasets/current', handleUpload('current'));

  app.post('/api/datasets/generate', (req: Request, res: Response) => {
    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid generation parameters.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const { scenario, sampleSize, strength, targetFeatures, missingRate, labelPrefix } =
      parsed.data;

    const validFeatures = targetFeatures.filter((f) =>
      (ALL_SYNTHETIC_FEATURES as readonly string[]).includes(f)
    );
    if (scenario !== 'none' && validFeatures.length === 0) {
      res.status(400).json({ error: 'Select at least one valid synthetic feature to modify.' });
      return;
    }

    const generated = generateSyntheticDatasetPair({
      scenario,
      sampleSize,
      strength,
      targetFeatures: validFeatures.length > 0 ? validFeatures : ['customer_age'],
      missingRate,
    });

    const prefix = labelPrefix?.trim()
      ? labelPrefix.trim().slice(0, 60)
      : generated.scenarioLabel;
    const tag = new Date().toISOString().slice(11, 19).replace(/:/g, '');

    const refDataset = saveDatasetRecord({
      name: `${prefix} — Reference`,
      filename: `synthetic_${scenario}_ref_${tag}.csv`,
      role: 'reference',
      csvContent: generated.referenceCsv,
      isSynthetic: true,
      syntheticScenario: `${generated.scenarioLabel} (Reference)`,
    });

    const curDataset = saveDatasetRecord({
      name: `${prefix} — Current (${Math.round(strength * 100)}%)`,
      filename: `synthetic_${scenario}_cur_${tag}.csv`,
      role: 'current',
      csvContent: generated.currentCsv,
      isSynthetic: true,
      syntheticScenario: generated.scenarioLabel,
    });

    res.status(201).json({
      scenario,
      scenarioLabel: generated.scenarioLabel,
      referenceDataset: refDataset,
      currentDataset: curDataset,
    });
  });

  app.get('/api/datasets/:datasetId', (req: Request, res: Response) => {
    const datasetId = sanitizeId(req.params.datasetId);
    const meta = getDatasetById(datasetId);
    if (!meta) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    try {
      const loaded = loadDatasetTable(datasetId);
      res.json({
        ...meta,
        previewRows: loaded?.previewRows ?? [],
      });
    } catch {
      res.json({ ...meta, previewRows: [] });
    }
  });

  app.delete('/api/datasets/:datasetId', (req: Request, res: Response) => {
    const datasetId = sanitizeId(req.params.datasetId);
    const deleted = deleteDatasetById(datasetId);
    if (!deleted) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ deleted: true, id: datasetId });
  });

  app.post('/api/analysis/run', (req: Request, res: Response) => {
    const parsed = runAnalysisSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid analysis request payload.',
        details: parsed.error.flatten(),
      });
      return;
    }
    try {
      const detail = executeAndPersistAnalysis(
        sanitizeId(parsed.data.reference_dataset_id),
        sanitizeId(parsed.data.current_dataset_id),
        parsed.data.thresholds
      );
      res.status(201).json(detail);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Analysis execution failed.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/analysis/:analysisId', (req: Request, res: Response) => {
    const detail = getAnalysisDetail(sanitizeId(req.params.analysisId));
    if (!detail) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/alerts', (req: Request, res: Response) => {
    const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
    const analysisId =
      typeof req.query.analysis_id === 'string' ? sanitizeId(req.query.analysis_id) : undefined;
    res.json(listAlerts(severity, analysisId));
  });

  app.patch('/api/alerts/:alertId/acknowledge', (req: Request, res: Response) => {
    const parsed = acknowledgeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide { acknowledged: boolean }.' });
      return;
    }
    const updated = setAlertAcknowledged(
      sanitizeId(req.params.alertId),
      parsed.data.acknowledged
    );
    if (!updated) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/history', (_req: Request, res: Response) => {
    res.json(listAnalyses());
  });

  app.get('/api/history/:analysisId', (req: Request, res: Response) => {
    const detail = getAnalysisDetail(sanitizeId(req.params.analysisId));
    if (!detail) {
      res.status(404).json({ error: 'Analysis history entry not found.' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/reports/:analysisId', (req: Request, res: Response) => {
    const analysisId = sanitizeId(req.params.analysisId);
    const detail = getAnalysisDetail(analysisId);
    if (!detail) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    const report = buildJsonReport(detail);
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';

    if (format === 'csv') {
      const csv = buildCsvReport(report);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="driftguard_report_${analysisId}.csv"`
      );
      res.send(csv);
      return;
    }

    if (format === 'html') {
      const html = buildHtmlReport(report);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="driftguard_report_${analysisId}.html"`
      );
      res.send(html);
      return;
    }

    if (format !== 'json' && format !== 'csv' && format !== 'html') {
      res.status(400).json({ error: 'Unsupported report format. Use json, csv, or html.' });
      return;
    }

    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="driftguard_report_${analysisId}.json"`
      );
    }
    res.json(report);
  });

  // Explicit 404 JSON for unknown API endpoints
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Error handler for API routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error.';
    res.status(500).json({ error: message });
  });

  // Mount Vite middleware in development or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DriftGuard AI server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DriftGuard AI server:', err);
  process.exit(1);
});
