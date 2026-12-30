"""DriftGuard AI statistical drift detection engine using Pandas, NumPy, and SciPy."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
import pandas as pd
from scipy import stats
from scipy.spatial.distance import jensenshannon

EPSILON = 1e-6


@dataclass
class DriftThresholds:
    ks_alpha: float = 0.05
    psi_warning: float = 0.1
    psi_critical: float = 0.2
    chi_square_alpha: float = 0.05
    jsd_warning: float = 0.05
    jsd_critical: float = 0.15
    use_fdr_correction: bool = True
    num_bins: int = 10


def infer_column_type(series: pd.Series) -> str:
    non_null = series.dropna()
    if non_null.empty:
        return "categorical"
    converted = pd.to_numeric(non_null, errors="coerce")
    if converted.notna().mean() >= 0.9:
        return "numerical"
    return "categorical"


def calculate_psi(ref: np.ndarray, cur: np.ndarray, num_bins: int = 10) -> Tuple[float, List[Dict[str, Any]]]:
    if len(ref) == 0 or len(cur) == 0:
        return 0.0, []
    if np.nanmin(ref) == np.nanmax(ref):
        const_val = float(ref[0])
        same_ratio = float(np.mean(cur == const_val))
        p_ref = np.array([1.0 - EPSILON, EPSILON])
        p_cur = np.array([max(EPSILON, same_ratio), max(EPSILON, 1.0 - same_ratio)])
        p_cur = p_cur / p_cur.sum()
        psi = float(np.sum((p_cur - p_ref) * np.log(p_cur / p_ref)))
        return max(0.0, round(psi, 6)), []

    quantiles = np.linspace(0, 1, num_bins + 1)
    interior = np.unique(np.quantile(ref, quantiles[1:-1]))
    edges = np.concatenate(([-np.inf], interior, [np.inf]))
    ref_counts, _ = np.histogram(ref, bins=edges)
    cur_counts, _ = np.histogram(cur, bins=edges)

    p_ref = np.maximum(EPSILON, ref_counts / max(1, len(ref)))
    p_cur = np.maximum(EPSILON, cur_counts / max(1, len(cur)))
    p_ref /= p_ref.sum()
    p_cur /= p_cur.sum()

    contribs = (p_cur - p_ref) * np.log(p_cur / p_ref)
    psi = float(np.sum(contribs))

    histogram: List[Dict[str, Any]] = []
    for idx in range(len(ref_counts)):
        lo = edges[idx]
        hi = edges[idx + 1]
        label = f"<= {hi:.2f}" if not np.isfinite(lo) else f"> {lo:.2f}" if not np.isfinite(hi) else f"{lo:.2f}-{hi:.2f}"
        histogram.append(
            {
                "label": label,
                "reference_count": int(ref_counts[idx]),
                "current_count": int(cur_counts[idx]),
                "reference_pct": round(float(ref_counts[idx] / len(ref) * 100), 2),
                "current_pct": round(float(cur_counts[idx] / len(cur) * 100), 2),
                "psi_contribution": round(float(contribs[idx]), 6),
            }
        )
    return max(0.0, round(psi, 6)), histogram


def benjamini_hochberg(p_values: List[Optional[float]]) -> List[Optional[float]]:
    indexed = [(i, p) for i, p in enumerate(p_values) if p is not None]
    m = len(indexed)
    out: List[Optional[float]] = [None] * len(p_values)
    if m == 0:
        return out
    indexed.sort(key=lambda pair: pair[1])
    adj = [1.0] * m
    for rank_idx in range(m - 1, -1, -1):
        raw = indexed[rank_idx][1] * m / (rank_idx + 1)
        adj[rank_idx] = min(1.0, raw) if rank_idx == m - 1 else min(adj[rank_idx + 1], min(1.0, raw))
    for i, (orig_idx, _) in enumerate(indexed):
        out[orig_idx] = round(float(adj[i]), 8)
    return out


def run_drift_analysis(
    ref_df: pd.DataFrame,
    cur_df: pd.DataFrame,
    thresholds: Optional[DriftThresholds] = None,
) -> Dict[str, Any]:
    cfg = thresholds or DriftThresholds()
    added_cols = [c for c in cur_df.columns if c not in ref_df.columns]
    removed_cols = [c for c in ref_df.columns if c not in cur_df.columns]
    common_cols = [c for c in ref_df.columns if c in cur_df.columns]

    results: List[Dict[str, Any]] = []
    type_mismatches: List[Dict[str, str]] = []

    for col in common_cols:
        ref_type = infer_column_type(ref_df[col])
        cur_type = infer_column_type(cur_df[col])
        ref_missing_pct = round(float(ref_df[col].isna().mean() * 100), 2)
        cur_missing_pct = round(float(cur_df[col].isna().mean() * 100), 2)

        if ref_type != cur_type and not ref_df[col].dropna().empty and not cur_df[col].dropna().empty:
            type_mismatches.append({"column": col, "reference_type": ref_type, "current_type": cur_type})
            results.append(
                {
                    "feature_name": col,
                    "feature_type": ref_type,
                    "p_value": None,
                    "drift_status": "error",
                    "practical_magnitude": "none",
                    "reference_missing_pct": ref_missing_pct,
                    "current_missing_pct": cur_missing_pct,
                    "explanation": f"Schema type mismatch: {ref_type} vs {cur_type}.",
                }
            )
            continue

        if ref_df[col].dropna().empty or cur_df[col].dropna().empty:
            results.append(
                {
                    "feature_name": col,
                    "feature_type": ref_type,
                    "p_value": None,
                    "drift_status": "error",
                    "practical_magnitude": "none",
                    "reference_missing_pct": ref_missing_pct,
                    "current_missing_pct": cur_missing_pct,
                    "explanation": "Column is completely empty in one or both datasets.",
                }
            )
            continue

        if ref_type == "numerical":
            ref_vals = pd.to_numeric(ref_df[col], errors="coerce").dropna().to_numpy(dtype=float)
            cur_vals = pd.to_numeric(cur_df[col], errors="coerce").dropna().to_numpy(dtype=float)
            ks_stat, p_val = stats.ks_2samp(ref_vals, cur_vals)
            psi_val, histogram = calculate_psi(ref_vals, cur_vals, cfg.num_bins)
            magnitude = (
                "significant" if psi_val >= cfg.psi_critical else "moderate" if psi_val >= cfg.psi_warning else "none"
            )
            results.append(
                {
                    "feature_name": col,
                    "feature_type": "numerical",
                    "ks_statistic": round(float(ks_stat), 6),
                    "p_value": round(float(p_val), 8),
                    "psi": psi_val,
                    "practical_magnitude": magnitude,
                    "reference_missing_pct": ref_missing_pct,
                    "current_missing_pct": cur_missing_pct,
                    "histogram": histogram,
                }
            )
        else:
            ref_counts = ref_df[col].dropna().astype(str).value_counts()
            cur_counts = cur_df[col].dropna().astype(str).value_counts()
            categories = sorted(set(ref_counts.index) | set(cur_counts.index))
            r_vec = np.array([ref_counts.get(c, 0) for c in categories], dtype=float)
            c_vec = np.array([cur_counts.get(c, 0) for c in categories], dtype=float)

            if len(categories) > 1:
                chi2, p_val, dof, _ = stats.chi2_contingency(np.vstack([r_vec, c_vec]))
            else:
                chi2, p_val, dof = 0.0, 1.0, 0

            # SciPy jensenshannon returns distance sqrt(JSD); square with base=2 for divergence in [0, 1]
            js_dist = float(jensenshannon(r_vec / r_vec.sum(), c_vec / c_vec.sum(), base=2))
            js_div = round(float(js_dist ** 2), 6) if np.isfinite(js_dist) else 0.0
            magnitude = (
                "significant" if js_div >= cfg.jsd_critical else "moderate" if js_div >= cfg.jsd_warning else "none"
            )
            results.append(
                {
                    "feature_name": col,
                    "feature_type": "categorical",
                    "chi_square_statistic": round(float(chi2), 6),
                    "degrees_of_freedom": int(dof),
                    "p_value": round(float(p_val), 8),
                    "js_divergence": js_div,
                    "new_categories": [c for c in categories if ref_counts.get(c, 0) == 0 and cur_counts.get(c, 0) > 0],
                    "missing_categories": [c for c in categories if ref_counts.get(c, 0) > 0 and cur_counts.get(c, 0) == 0],
                    "practical_magnitude": magnitude,
                    "reference_missing_pct": ref_missing_pct,
                    "current_missing_pct": cur_missing_pct,
                }
            )

    adjusted = benjamini_hochberg([r.get("p_value") for r in results])
    for item, q_val in zip(results, adjusted):
        if item.get("drift_status") == "error":
            continue
        item["adjusted_p_value"] = q_val
        eff_p = q_val if cfg.use_fdr_correction else item.get("p_value")
        alpha = cfg.ks_alpha if item["feature_type"] == "numerical" else cfg.chi_square_alpha
        sig = eff_p is not None and eff_p < alpha
        item["statistically_significant"] = bool(sig)
        mag = item["practical_magnitude"]
        if mag == "significant" and sig:
            item["drift_status"] = "significant"
        elif mag in ("significant", "moderate") or (sig and mag == "none"):
            item["drift_status"] = "warning"
        else:
            item["drift_status"] = "normal"

    overall = (
        "critical"
        if any(r["drift_status"] == "significant" for r in results) or type_mismatches
        else "warning"
        if any(r["drift_status"] in ("warning", "error") for r in results) or removed_cols
        else "healthy"
    )
    return {
        "overall_status": overall,
        "schema_changes": {
            "added_columns": added_cols,
            "removed_columns": removed_cols,
            "type_mismatches": type_mismatches,
        },
        "features": results,
    }
