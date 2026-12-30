import numpy as np
import pandas as pd
from app.services.drift_engine import run_drift_analysis


def test_detects_numerical_mean_shift():
    rng = np.random.default_rng(42)
    ref = pd.DataFrame({"age": rng.normal(35, 8, 400), "region": rng.choice(["North", "South"], 400)})
    cur = pd.DataFrame({"age": rng.normal(52, 8, 400), "region": rng.choice(["North", "South"], 400)})
    result = run_drift_analysis(ref, cur)
    age = next(f for f in result["features"] if f["feature_name"] == "age")
    assert age["drift_status"] == "significant"
    assert age["psi"] > 0.2
    assert age["p_value"] < 0.001


def test_detects_categorical_shift_and_unseen_value():
    rng = np.random.default_rng(7)
    ref = pd.DataFrame({"region": rng.choice(["North", "South"], 400, p=[0.7, 0.3])})
    cur = pd.DataFrame({"region": rng.choice(["North", "South", "West"], 400, p=[0.2, 0.3, 0.5])})
    result = run_drift_analysis(ref, cur)
    region = result["features"][0]
    assert region["drift_status"] == "significant"
    assert "West" in region["new_categories"]
    assert region["js_divergence"] > 0.15
