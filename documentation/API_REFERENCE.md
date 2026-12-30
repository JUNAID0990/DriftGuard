# DriftGuard AI — REST API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health status, statistical engine label, and dataset/analysis counts |
| `GET` | `/api/overview` | Live dashboard KPIs, drift history timeline, feature distribution, and activity |
| `GET` | `/api/datasets` | List all stored reference and current datasets |
| `POST` | `/api/datasets/reference` | Upload a reference CSV (`multipart/form-data`, field `file`) |
| `POST` | `/api/datasets/current` | Upload a current CSV (`multipart/form-data`, field `file`) |
| `POST` | `/api/datasets/generate` | Generate paired synthetic reference & current datasets with configurable drift |
| `GET` | `/api/datasets/:datasetId` | Retrieve dataset metadata, column profiles, and sample rows |
| `DELETE` | `/api/datasets/:datasetId` | Delete a dataset and its stored CSV file |
| `POST` | `/api/analysis/run` | Execute KS, PSI, Chi-Square, JSD, and BH-FDR drift analysis and persist results |
| `GET` | `/api/analysis/:analysisId` | Fetch full analysis results, histograms, categories, and generated alerts |
| `GET` | `/api/alerts` | List drift and quality alerts (filterable by `severity` and `analysis_id`) |
| `PATCH` | `/api/alerts/:alertId/acknowledge` | Acknowledge or reopen an alert |
| `GET` | `/api/history` | List all historical drift analyses |
| `GET` | `/api/history/:analysisId` | Retrieve a specific historical analysis |
| `GET` | `/api/reports/:analysisId` | Retrieve structured JSON report (`?format=csv` or `?format=html` for downloads) |
