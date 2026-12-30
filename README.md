# DriftGuard AI — Automated Data Drift Detection & Monitoring Platform

DriftGuard AI compares historical reference datasets against incoming production CSV datasets using real statistical algorithms, stores history and alerts in SQLite, visualizes distributions interactively with Chart.js, and exports downloadable JSON, CSV, and printable HTML reports.

## Statistical Engine
- **Numerical features**: Two-sample Kolmogorov-Smirnov (KS) test + Population Stability Index (PSI) with reference-derived quantile bins.
- **Categorical features**: Chi-square test of homogeneity + Jensen-Shannon divergence (base 2, bounded `[0, 1]`).
- **Multiple-testing correction**: Benjamini-Hochberg False Discovery Rate (FDR) adjustment with explicit separation between statistical significance and practical magnitude.
- **Data quality checks**: Missing value %, duplicate records, schema drift (added/removed columns, type mismatches), unseen/dropped categories, constant columns, empty columns, and small-sample warnings.

## Running the Live Web Application
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. The live server uses Express, Chart.js, React, and persistent SQLite (`node:sqlite` at `data/driftguard.sqlite`).

### Unit Tests (Statistical Engine)
```bash
npx --yes tsx --test src/server/driftEngine.test.ts
```

## Companion Python FastAPI Backend (`/backend`)
A complete FastAPI + Pandas + NumPy + SciPy + SQLAlchemy + Pytest implementation is included under `/backend` for local Python execution and college project evaluation:
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest
```

## Sample Datasets (`/datasets`)
Ready-to-upload CSV sample files are generated into `/datasets/` demonstrating reference baseline vs. drifted batches.
