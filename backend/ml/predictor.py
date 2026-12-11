"""
=============================================================================
EcoTrack AI - Trained Dataset Predictor & Benchmark Engine
=============================================================================
Loads the Scikit-Learn model trained on the 10,000-row Individual Carbon
Footprint dataset and serves lifestyle CO2e predictions, dataset percentiles,
and ML counterfactual reduction scenarios.
=============================================================================
"""

import json
import os
import threading
import joblib

from ml.train_model import (
    MODEL_PATH,
    METADATA_PATH,
    CAT_COLS,
    BASE_NUM_COLS,
    rows_to_matrix,
    train_and_save,
)

_LOCK = threading.Lock()
_CACHED_MODEL = None
_CACHED_METADATA = None

DEFAULT_PROFILE = {
    "Body Type": "normal",
    "Sex": "male",
    "Diet": "vegetarian",
    "How Often Shower": "daily",
    "Heating Energy Source": "electricity",
    "Transport": "public",
    "Vehicle Type": "none",
    "Social Activity": "sometimes",
    "Frequency of Traveling by Air": "rarely",
    "Waste Bag Size": "medium",
    "Energy efficiency": "Sometimes",
    "Monthly Grocery Bill": 150,
    "Vehicle Monthly Distance Km": 180,
    "Waste Bag Weekly Count": 2,
    "How Long TV PC Daily Hour": 5,
    "How Many New Clothes Monthly": 3,
    "How Long Internet Daily Hour": 6,
    "Recycling": ["Paper", "Plastic"],
    "Cooking_With": ["Stove", "Microwave"],
}


def ensure_artifacts():
    """Loads cached model & metadata, training on dataset if artifacts are missing."""
    global _CACHED_MODEL, _CACHED_METADATA
    with _LOCK:
        if _CACHED_MODEL is not None and _CACHED_METADATA is not None:
            return _CACHED_MODEL, _CACHED_METADATA

        if not os.path.isfile(MODEL_PATH) or not os.path.isfile(METADATA_PATH):
            train_and_save()

        _CACHED_MODEL = joblib.load(MODEL_PATH)
        with open(METADATA_PATH, "r", encoding="utf-8") as f:
            _CACHED_METADATA = json.load(f)
        return _CACHED_MODEL, _CACHED_METADATA


def get_model_info():
    """Returns metadata, evaluation metrics, feature options, and dataset stats."""
    _, meta = ensure_artifacts()
    return {
        "datasetName": meta["datasetName"],
        "rowCount": meta["rowCount"],
        "trainRows": meta["trainRows"],
        "testRows": meta["testRows"],
        "selectedModel": meta["selectedModel"],
        "metrics": meta["metrics"],
        "modelComparison": meta["modelComparison"],
        "targetMonthlyStats": meta["targetMonthlyStats"],
        "targetDailyStats": meta["targetDailyStats"],
        "categoricalOptions": meta["categoricalOptions"],
        "numericStats": meta["numericStats"],
        "dietAveragesMonthlyKg": meta["dietAveragesMonthlyKg"],
        "transportAveragesMonthlyKg": meta["transportAveragesMonthlyKg"],
        "topFeatureDrivers": meta["topFeatureDrivers"],
        "recyclingOptions": meta["recyclingOptions"],
        "cookingOptions": meta["cookingOptions"],
        "defaultProfile": DEFAULT_PROFILE,
    }


def compute_dataset_percentile(monthly_co2e, quantiles):
    """Returns what % of the 10,000 dataset profiles emit MORE than monthly_co2e."""
    if not quantiles:
        return 50
    # quantiles[q] is the q-th percentile (0..100)
    idx = 0
    for q_idx, val in enumerate(quantiles):
        if monthly_co2e <= val:
            idx = q_idx
            break
    else:
        idx = 100
    better_than_pct = max(0, min(100, 100 - idx))
    return int(round(better_than_pct))


def benchmark_daily_co2e(daily_co2e):
    """Benchmarks a daily kg CO2e value against the 10,000-record dataset."""
    _, meta = ensure_artifacts()
    monthly_equiv = max(0.0, float(daily_co2e) * 30.0)
    quantiles = meta.get("monthlyQuantiles", [])
    better_than_pct = compute_dataset_percentile(monthly_equiv, quantiles)
    stats = meta["targetMonthlyStats"]
    daily_stats = meta["targetDailyStats"]

    if better_than_pct >= 75:
        standing = "Top 25% Eco Performer"
    elif better_than_pct >= 50:
        standing = "Better than Dataset Median"
    elif better_than_pct >= 25:
        standing = "Moderate Footprint Range"
    else:
        standing = "High Emission Quartile"

    return {
        "dailyCo2e": round(float(daily_co2e), 2),
        "monthlyEquivalentCo2e": round(monthly_equiv, 1),
        "betterThanDatasetPct": better_than_pct,
        "standing": standing,
        "datasetRowCount": meta["rowCount"],
        "datasetDailyMedian": daily_stats["median"],
        "datasetDailyMean": daily_stats["mean"],
        "datasetMonthlyMedian": stats["median"],
        "datasetMonthlyMean": stats["mean"],
    }


def _normalize_profile(raw_profile):
    _, meta = ensure_artifacts()
    num_stats = meta.get("numericStats", {})
    profile = dict(DEFAULT_PROFILE)

    if isinstance(raw_profile, dict):
        for col in CAT_COLS:
            if col in raw_profile and raw_profile[col] is not None:
                val = str(raw_profile[col]).strip()
                if col == "Transport" and val != "private" and "Vehicle Type" not in raw_profile:
                    profile["Vehicle Type"] = "none"
                profile[col] = val or "none"

        for col in BASE_NUM_COLS:
            if col in raw_profile and raw_profile[col] is not None:
                val = float(raw_profile[col])
                col_meta = num_stats.get(col, {})
                max_bound = max(5000.0, float(col_meta.get("max", 5000.0)) * 2.0)
                if val < 0 or val > max_bound:
                    raise ValueError(f"Field '{col}' must be between 0 and {int(max_bound)}")
                profile[col] = val

        if "Recycling" in raw_profile:
            rec = raw_profile["Recycling"]
            if isinstance(rec, list):
                profile["Recycling"] = [str(x).strip() for x in rec if str(x).strip()]
            elif isinstance(rec, str):
                profile["Recycling"] = [x.strip() for x in rec.split(",") if x.strip()]
            else:
                profile["Recycling"] = []

        if "Cooking_With" in raw_profile:
            cook = raw_profile["Cooking_With"]
            if isinstance(cook, list):
                profile["Cooking_With"] = [str(x).strip() for x in cook if str(x).strip()]
            elif isinstance(cook, str):
                profile["Cooking_With"] = [x.strip() for x in cook.split(",") if x.strip()]
            else:
                profile["Cooking_With"] = []

    # Consistency rule from dataset: non-private transport has Vehicle Type = 'none'
    if profile.get("Transport") != "private":
        profile["Vehicle Type"] = "none"
    elif profile.get("Vehicle Type") in ("", "none", None):
        profile["Vehicle Type"] = "petrol"

    return profile


def predict_lifestyle(raw_profile):
    """Predicts monthly & daily CO2e using the dataset-trained model + counterfactual scenarios."""
    model, meta = ensure_artifacts()
    profile = _normalize_profile(raw_profile)

    X_in = rows_to_matrix([profile])
    predicted_monthly = max(0.0, float(model.predict(X_in)[0]))
    predicted_daily = predicted_monthly / 30.0
    better_than_pct = compute_dataset_percentile(predicted_monthly, meta.get("monthlyQuantiles", []))

    # Build genuine ML counterfactual scenarios by altering profile features and re-predicting
    scenarios = []
    candidate_changes = []

    if profile["Transport"] == "private":
        alt = dict(profile, Transport="public", **{"Vehicle Type": "none"})
        candidate_changes.append(("Switch private vehicle to public transit", "transport", alt))
    if profile["Transport"] != "walk/bicycle":
        alt = dict(profile, Transport="walk/bicycle", **{"Vehicle Type": "none"}, **{"Vehicle Monthly Distance Km": min(profile["Vehicle Monthly Distance Km"], 40)})
        candidate_changes.append(("Adopt walking/cycling for local travel", "transport", alt))

    if profile["Diet"] == "omnivore":
        candidate_changes.append(("Adopt vegetarian diet", "food", dict(profile, Diet="vegetarian")))
    elif profile["Diet"] in ("pescatarian", "vegetarian"):
        candidate_changes.append(("Transition to plant-based (vegan) diet", "food", dict(profile, Diet="vegan")))

    if profile["Energy efficiency"] != "Yes":
        candidate_changes.append(("Use energy-efficient appliances", "electricity", dict(profile, **{"Energy efficiency": "Yes"})))

    if len(profile.get("Recycling", [])) < 4:
        candidate_changes.append(("Recycle all 4 streams (Paper, Plastic, Glass, Metal)", "waste", dict(profile, Recycling=["Paper", "Plastic", "Glass", "Metal"])))

    if profile["Frequency of Traveling by Air"] in ("frequently", "very frequently"):
        candidate_changes.append(("Reduce air travel to rarely", "transport", dict(profile, **{"Frequency of Traveling by Air": "rarely"})))

    for label, cat, alt_profile in candidate_changes:
        alt_pred = max(0.0, float(model.predict(rows_to_matrix([alt_profile]))[0]))
        saving_mo = round(predicted_monthly - alt_pred, 1)
        if saving_mo > 5.0:
            scenarios.append({
                "title": label,
                "category": cat,
                "newMonthlyCo2e": round(alt_pred, 1),
                "monthlySavingKg": saving_mo,
                "dailySavingKg": round(saving_mo / 30.0, 2),
            })

    scenarios.sort(key=lambda s: s["monthlySavingKg"], reverse=True)

    return {
        "model": meta["selectedModel"],
        "datasetRows": meta["rowCount"],
        "r2": meta["metrics"]["r2"],
        "mae": meta["metrics"]["mae"],
        "predictedMonthlyCo2e": round(predicted_monthly, 1),
        "predictedDailyCo2e": round(predicted_daily, 2),
        "betterThanDatasetPct": better_than_pct,
        "datasetMedianMonthly": meta["targetMonthlyStats"]["median"],
        "datasetMeanMonthly": meta["targetMonthlyStats"]["mean"],
        "profile": profile,
        "counterfactualScenarios": scenarios[:4],
    }
