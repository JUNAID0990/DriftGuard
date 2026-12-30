"""DriftGuard AI — FastAPI entrypoint mirroring all REST endpoints."""
from __future__ import annotations

import json
import os
import uuid
from pathlib import Path
from typing import Optional

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.models.database import Alert, Analysis, Dataset, FeatureResult, SessionLocal, init_db
from app.services.drift_engine import DriftThresholds, run_drift_analysis

UPLOAD_DIR = Path("./uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
init_db()

app = FastAPI(title="DriftGuard AI API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class RunAnalysisRequest(BaseModel):
    reference_dataset_id: str
    current_dataset_id: str
    ks_alpha: Optional[float] = 0.05
    psi_warning: Optional[float] = 0.1
    psi_critical: Optional[float] = 0.2
    jsd_warning: Optional[float] = 0.05
    jsd_critical: Optional[float] = 0.15
    use_fdr_correction: Optional[bool] = True


def _save_upload(role: str, file: UploadFile, db: Session):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are accepted.")
    raw = file.file.read()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="CSV file exceeds 10 MB limit.")
    ds_id = f"ds_{uuid.uuid4().hex[:10]}"
    target = (UPLOAD_DIR / f"{ds_id}.csv").resolve()
    if not str(target).startswith(str(UPLOAD_DIR.resolve()) + os.sep):
        raise HTTPException(status_code=400, detail="Invalid file path.")
    target.write_bytes(raw)
    try:
        df = pd.read_csv(target)
    except Exception as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Invalid CSV file: {exc}") from exc

    if df.empty or len(df.columns) == 0:
        target.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="CSV must contain headers and at least one data row.")

    record = Dataset(
        id=ds_id,
        name=file.filename.replace(".csv", ""),
        filename=os.path.basename(file.filename),
        role=role,
        storage_path=str(target),
        file_size_bytes=len(raw),
        row_count=int(len(df)),
        column_count=int(len(df.columns)),
        missing_pct=round(float(df.isna().mean().mean() * 100), 2) if len(df.columns) else 0.0,
        duplicate_rows=int(df.duplicated().sum()),
        is_synthetic=False,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return {
        "id": record.id,
        "name": record.name,
        "role": record.role,
        "row_count": record.row_count,
        "column_count": record.column_count,
        "missing_pct": record.missing_pct,
        "duplicate_rows": record.duplicate_rows,
    }


@app.get("/api/health")
def health():
    return {"status": "healthy", "engine": "python-scipy-driftguard"}


@app.post("/api/datasets/reference")
def upload_reference(file: UploadFile = File(...), db: Session = Depends(get_db)):
    return _save_upload("reference", file, db)


@app.post("/api/datasets/current")
def upload_current(file: UploadFile = File(...), db: Session = Depends(get_db)):
    return _save_upload("current", file, db)


@app.get("/api/datasets")
def list_datasets(db: Session = Depends(get_db)):
    rows = db.query(Dataset).order_by(Dataset.created_at.desc()).all()
    return [
        {
            "id": ds.id,
            "name": ds.name,
            "role": ds.role,
            "row_count": ds.row_count,
            "column_count": ds.column_count,
            "missing_pct": ds.missing_pct,
            "duplicate_rows": ds.duplicate_rows,
            "is_synthetic": ds.is_synthetic,
        }
        for ds in rows
    ]


@app.get("/api/datasets/{dataset_id}")
def get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return {
        "id": ds.id,
        "name": ds.name,
        "role": ds.role,
        "row_count": ds.row_count,
        "column_count": ds.column_count,
        "missing_pct": ds.missing_pct,
        "duplicate_rows": ds.duplicate_rows,
    }


@app.delete("/api/datasets/{dataset_id}")
def delete_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")
    target = Path(ds.storage_path).resolve()
    db.delete(ds)
    db.commit()
    if str(target).startswith(str(UPLOAD_DIR.resolve()) + os.sep) and target.exists():
        target.unlink()
    return {"deleted": True, "id": dataset_id}


@app.post("/api/analysis/run")
def run_analysis(req: RunAnalysisRequest, db: Session = Depends(get_db)):
    ref_ds = db.query(Dataset).filter(Dataset.id == req.reference_dataset_id).first()
    cur_ds = db.query(Dataset).filter(Dataset.id == req.current_dataset_id).first()
    if not ref_ds or not cur_ds:
        raise HTTPException(status_code=404, detail="Reference or current dataset not found")

    ref_df = pd.read_csv(ref_ds.storage_path)
    cur_df = pd.read_csv(cur_ds.storage_path)
    thresholds = DriftThresholds(
        ks_alpha=req.ks_alpha or 0.05,
        psi_warning=req.psi_warning or 0.1,
        psi_critical=req.psi_critical or 0.2,
        jsd_warning=req.jsd_warning or 0.05,
        jsd_critical=req.jsd_critical or 0.15,
        use_fdr_correction=bool(req.use_fdr_correction),
    )
    output = run_drift_analysis(ref_df, cur_df, thresholds)
    an_id = f"anl_{uuid.uuid4().hex[:10]}"
    drifted = sum(1 for f in output["features"] if f["drift_status"] == "significant")

    an = Analysis(
        id=an_id,
        reference_dataset_id=ref_ds.id,
        current_dataset_id=cur_ds.id,
        overall_status=output["overall_status"],
        total_features=len(output["features"]),
        drifted_features_count=drifted,
        schema_changes_json=json.dumps(output["schema_changes"]),
        thresholds_json=json.dumps(thresholds.__dict__),
    )
    db.add(an)
    for feat in output["features"]:
        db.add(
            FeatureResult(
                id=f"{an_id}_{feat['feature_name']}",
                analysis_id=an_id,
                feature_name=feat["feature_name"],
                feature_type=feat["feature_type"],
                ks_statistic=feat.get("ks_statistic"),
                chi_square_statistic=feat.get("chi_square_statistic"),
                p_value=feat.get("p_value"),
                adjusted_p_value=feat.get("adjusted_p_value"),
                psi=feat.get("psi"),
                js_divergence=feat.get("js_divergence"),
                drift_status=feat["drift_status"],
                details_json=json.dumps(feat),
            )
        )
        if feat["drift_status"] in ("significant", "warning"):
            db.add(
                Alert(
                    id=f"alt_{uuid.uuid4().hex[:10]}",
                    analysis_id=an_id,
                    feature_name=feat["feature_name"],
                    severity="critical" if feat["drift_status"] == "significant" else "warning",
                    message=f"Drift detected on {feat['feature_name']} ({feat['drift_status']}).",
                    suggested_action=f"Investigate incoming distribution changes for {feat['feature_name']}.",
                )
            )
    db.commit()
    return {"analysis_id": an_id, **output}


@app.get("/api/analysis/{analysis_id}")
@app.get("/api/history/{analysis_id}")
def get_analysis(analysis_id: str, db: Session = Depends(get_db)):
    an = db.query(Analysis).filter(Analysis.id == analysis_id).first()
    if not an:
        raise HTTPException(status_code=404, detail="Analysis not found")
    feats = db.query(FeatureResult).filter(FeatureResult.analysis_id == analysis_id).all()
    return {
        "id": an.id,
        "overall_status": an.overall_status,
        "total_features": an.total_features,
        "drifted_features_count": an.drifted_features_count,
        "schema_changes": json.loads(an.schema_changes_json),
        "features": [json.loads(f.details_json) for f in feats],
    }


@app.get("/api/alerts")
def get_alerts(db: Session = Depends(get_db)):
    rows = db.query(Alert).order_by(Alert.created_at.desc()).all()
    return [
        {
            "id": a.id,
            "analysis_id": a.analysis_id,
            "feature_name": a.feature_name,
            "severity": a.severity,
            "message": a.message,
            "suggested_action": a.suggested_action,
            "acknowledged": a.acknowledged,
        }
        for a in rows
    ]


class AcknowledgeRequest(BaseModel):
    acknowledged: bool


@app.patch("/api/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: str, req: AcknowledgeRequest, db: Session = Depends(get_db)):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    alert.acknowledged = req.acknowledged
    db.commit()
    return {"id": alert.id, "acknowledged": alert.acknowledged}


@app.get("/api/history")
def get_history(db: Session = Depends(get_db)):
    rows = db.query(Analysis).order_by(Analysis.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "reference_dataset_id": r.reference_dataset_id,
            "current_dataset_id": r.current_dataset_id,
            "overall_status": r.overall_status,
            "total_features": r.total_features,
            "drifted_features_count": r.drifted_features_count,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.get("/api/reports/{analysis_id}")
def get_report(analysis_id: str, db: Session = Depends(get_db)):
    return get_analysis(analysis_id, db)
