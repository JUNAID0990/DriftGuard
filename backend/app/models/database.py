"""SQLAlchemy SQLite ORM models for DriftGuard AI."""
from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = "sqlite:///./driftguard.db"

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class Dataset(Base):
    __tablename__ = "datasets"
    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    filename = Column(String, nullable=False)
    role = Column(String, nullable=False)
    storage_path = Column(String, nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    row_count = Column(Integer, nullable=False)
    column_count = Column(Integer, nullable=False)
    missing_pct = Column(Float, default=0.0)
    duplicate_rows = Column(Integer, default=0)
    is_synthetic = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class Analysis(Base):
    __tablename__ = "analyses"
    id = Column(String, primary_key=True, index=True)
    reference_dataset_id = Column(String, ForeignKey("datasets.id"), nullable=False)
    current_dataset_id = Column(String, ForeignKey("datasets.id"), nullable=False)
    overall_status = Column(String, nullable=False)
    total_features = Column(Integer, nullable=False)
    drifted_features_count = Column(Integer, nullable=False)
    schema_changes_json = Column(Text, default="{}")
    thresholds_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=datetime.utcnow)


class FeatureResult(Base):
    __tablename__ = "feature_results"
    id = Column(String, primary_key=True, index=True)
    analysis_id = Column(String, ForeignKey("analyses.id"), nullable=False, index=True)
    feature_name = Column(String, nullable=False)
    feature_type = Column(String, nullable=False)
    ks_statistic = Column(Float, nullable=True)
    chi_square_statistic = Column(Float, nullable=True)
    p_value = Column(Float, nullable=True)
    adjusted_p_value = Column(Float, nullable=True)
    psi = Column(Float, nullable=True)
    js_divergence = Column(Float, nullable=True)
    drift_status = Column(String, nullable=False)
    details_json = Column(Text, default="{}")


class Alert(Base):
    __tablename__ = "alerts"
    id = Column(String, primary_key=True, index=True)
    analysis_id = Column(String, ForeignKey("analyses.id"), nullable=False, index=True)
    feature_name = Column(String, nullable=False)
    severity = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    suggested_action = Column(Text, nullable=False)
    acknowledged = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
