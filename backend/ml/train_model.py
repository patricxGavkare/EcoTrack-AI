"""
=============================================================================
EcoTrack AI - Dataset Training Pipeline (Scikit-Learn)
=============================================================================
Trains a HistGradientBoostingRegressor on the 10,000-record Individual Carbon
Footprint dataset (backend/data/carbon_footprint_dataset.csv), evaluates
held-out test performance alongside Ridge and RandomForest baselines, and
exports the trained pipeline + dataset statistics for live inference.
=============================================================================
"""

import ast
import csv
import json
import os
import joblib
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

ML_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(ML_DIR)
DATASET_PATH = os.path.join(BACKEND_DIR, "data", "carbon_footprint_dataset.csv")
MODEL_PATH = os.path.join(ML_DIR, "carbon_model.joblib")
METADATA_PATH = os.path.join(ML_DIR, "model_metadata.json")

CAT_COLS = [
    "Body Type",
    "Sex",
    "Diet",
    "How Often Shower",
    "Heating Energy Source",
    "Transport",
    "Vehicle Type",
    "Social Activity",
    "Frequency of Traveling by Air",
    "Waste Bag Size",
    "Energy efficiency",
]

BASE_NUM_COLS = [
    "Monthly Grocery Bill",
    "Vehicle Monthly Distance Km",
    "Waste Bag Weekly Count",
    "How Long TV PC Daily Hour",
    "How Many New Clothes Monthly",
    "How Long Internet Daily Hour",
]

RECYCLING_ITEMS = ["Paper", "Plastic", "Glass", "Metal"]
COOKING_ITEMS = ["Stove", "Oven", "Microwave", "Grill", "Airfryer"]

ALL_NUM_COLS = (
    BASE_NUM_COLS
    + ["recycling_count", "cooking_count"]
    + [f"recycle_{item}" for item in RECYCLING_ITEMS]
    + [f"cook_{item}" for item in COOKING_ITEMS]
)

FEATURE_LABELS = {
    "Body Type": "Body Type",
    "Sex": "Sex",
    "Diet": "Diet",
    "How Often Shower": "Shower Frequency",
    "Heating Energy Source": "Heating Energy Source",
    "Transport": "Primary Transport",
    "Vehicle Type": "Vehicle Fuel Type",
    "Social Activity": "Social Activity",
    "Frequency of Traveling by Air": "Air Travel Frequency",
    "Waste Bag Size": "Waste Bag Size",
    "Energy efficiency": "Energy Efficiency",
    "Monthly Grocery Bill": "Monthly Grocery Bill",
    "Vehicle Monthly Distance Km": "Monthly Vehicle Distance (km)",
    "Waste Bag Weekly Count": "Weekly Waste Bag Count",
    "How Long TV PC Daily Hour": "Daily TV/PC Hours",
    "How Many New Clothes Monthly": "New Clothes per Month",
    "How Long Internet Daily Hour": "Daily Internet Hours",
    "recycling_count": "Recycling Streams Count",
    "cooking_count": "Cooking Appliances Count",
}


def _parse_list_field(raw_val):
    if isinstance(raw_val, list):
        return [str(x).strip() for x in raw_val if str(x).strip()]
    if not raw_val:
        return []
    try:
        parsed = ast.literal_eval(str(raw_val))
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip()]
    except Exception:
        pass
    return [p.strip() for p in str(raw_val).split(",") if p.strip()]


def build_feature_row(record):
    """Converts one raw CSV or API profile dict into model feature vector."""
    cats = []
    for col in CAT_COLS:
        val = record.get(col)
        text = str(val).strip() if val is not None else ""
        if not text:
            text = "none"
        cats.append(text)

    rec_list = _parse_list_field(record.get("Recycling"))
    cook_list = _parse_list_field(record.get("Cooking_With"))
    rec_set = {x.lower() for x in rec_list}
    cook_set = {x.lower() for x in cook_list}

    nums = []
    for col in BASE_NUM_COLS:
        try:
            nums.append(float(record.get(col, 0) or 0))
        except (TypeError, ValueError):
            nums.append(0.0)

    nums.append(float(len(rec_set)))
    nums.append(float(len(cook_set)))
    for item in RECYCLING_ITEMS:
        nums.append(1.0 if item.lower() in rec_set else 0.0)
    for item in COOKING_ITEMS:
        nums.append(1.0 if item.lower() in cook_set else 0.0)

    return cats, nums


def rows_to_matrix(records):
    cat_rows = []
    num_rows = []
    for r in records:
        c, n = build_feature_row(r)
        cat_rows.append(c)
        num_rows.append(n)
    return np.hstack([np.array(cat_rows, dtype=object), np.array(num_rows, dtype=float)])


def train_and_save(dataset_path=DATASET_PATH, model_path=MODEL_PATH, metadata_path=METADATA_PATH):
    """Loads dataset, trains Scikit-Learn models, evaluates on test split, and saves artifacts."""
    if not os.path.isfile(dataset_path):
        raise FileNotFoundError(f"Dataset not found at {dataset_path}")

    with open(dataset_path, "r", encoding="utf-8") as f:
        records = list(csv.DictReader(f))

    if len(records) < 100:
        raise ValueError(f"Expected >= 100 records in dataset, found {len(records)}")

    X = rows_to_matrix(records)
    y = np.array([float(r["CarbonEmission"]) for r in records], dtype=float)

    cat_idx = list(range(len(CAT_COLS)))
    num_idx = list(range(len(CAT_COLS), len(CAT_COLS) + len(ALL_NUM_COLS)))

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

    preprocessor = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), cat_idx),
        ("num", StandardScaler(), num_idx),
    ])

    candidates = {
        "HistGradientBoostingRegressor": HistGradientBoostingRegressor(
            max_iter=300,
            learning_rate=0.07,
            max_depth=6,
            min_samples_leaf=20,
            random_state=42,
        ),
        "RandomForestRegressor": RandomForestRegressor(
            n_estimators=100,
            max_depth=18,
            random_state=42,
            n_jobs=-1,
        ),
        "Ridge": Ridge(alpha=1.0),
    }

    comparison = {}
    best_name = None
    best_pipe = None
    best_r2 = -1e9

    for name, estimator in candidates.items():
        pipe = Pipeline([("pre", preprocessor), ("model", estimator)])
        pipe.fit(X_train, y_train)
        preds = pipe.predict(X_test)
        r2 = float(round(r2_score(y_test, preds), 4))
        mae = float(round(mean_absolute_error(y_test, preds), 2))
        rmse = float(round(root_mean_squared_error(y_test, preds), 2))
        comparison[name] = {"r2": r2, "mae": mae, "rmse": rmse}
        if r2 > best_r2:
            best_r2 = r2
            best_name = name
            best_pipe = pipe

    # Permutation importance on raw input columns using held-out test slice
    perm = permutation_importance(
        best_pipe,
        X_test[:1000],
        y_test[:1000],
        n_repeats=5,
        random_state=42,
        n_jobs=-1,
    )
    raw_cols = CAT_COLS + ALL_NUM_COLS
    importances = []
    total_imp = float(np.sum(np.maximum(0.0, perm.importances_mean))) or 1.0
    for idx, col_name in enumerate(raw_cols):
        val = max(0.0, float(perm.importances_mean[idx]))
        if val > 0:
            importances.append({
                "feature": col_name,
                "label": FEATURE_LABELS.get(col_name, col_name.replace("_", " ").title()),
                "sharePct": round((val / total_imp) * 100.0, 1),
            })
    importances.sort(key=lambda d: d["sharePct"], reverse=True)

    # Dataset options, medians, and empirical quantiles
    cat_options = {}
    for col in CAT_COLS:
        vals = sorted({(r.get(col) or "none").strip() or "none" for r in records})
        cat_options[col] = vals

    num_stats = {}
    for col in BASE_NUM_COLS:
        arr = np.array([float(r[col]) for r in records], dtype=float)
        num_stats[col] = {
            "min": float(round(arr.min(), 1)),
            "median": float(round(np.median(arr), 1)),
            "mean": float(round(arr.mean(), 1)),
            "max": float(round(arr.max(), 1)),
        }

    # Group averages by Diet and Transport from actual dataset
    diet_averages = {}
    for d_val in cat_options["Diet"]:
        vals = [float(r["CarbonEmission"]) for r in records if (r.get("Diet") or "none").strip() == d_val]
        if vals:
            diet_averages[d_val] = round(float(np.mean(vals)), 1)

    transport_averages = {}
    for t_val in cat_options["Transport"]:
        vals = [float(r["CarbonEmission"]) for r in records if (r.get("Transport") or "none").strip() == t_val]
        if vals:
            transport_averages[t_val] = round(float(np.mean(vals)), 1)

    quantiles_0_to_100 = [round(float(np.percentile(y, q)), 2) for q in range(101)]

    metadata = {
        "datasetName": "Individual Carbon Footprint Calculation Dataset",
        "datasetFile": "backend/data/carbon_footprint_dataset.csv",
        "rowCount": len(records),
        "trainRows": len(X_train),
        "testRows": len(X_test),
        "selectedModel": best_name,
        "metrics": comparison[best_name],
        "modelComparison": comparison,
        "targetMonthlyStats": {
            "min": round(float(y.min()), 1),
            "p10": round(float(np.percentile(y, 10)), 1),
            "p25": round(float(np.percentile(y, 25)), 1),
            "median": round(float(np.median(y)), 1),
            "mean": round(float(y.mean()), 1),
            "p75": round(float(np.percentile(y, 75)), 1),
            "p90": round(float(np.percentile(y, 90)), 1),
            "max": round(float(y.max()), 1),
        },
        "targetDailyStats": {
            "p25": round(float(np.percentile(y, 25)) / 30.0, 2),
            "median": round(float(np.median(y)) / 30.0, 2),
            "mean": round(float(y.mean()) / 30.0, 2),
            "p75": round(float(np.percentile(y, 75)) / 30.0, 2),
        },
        "monthlyQuantiles": quantiles_0_to_100,
        "categoricalOptions": cat_options,
        "numericStats": num_stats,
        "dietAveragesMonthlyKg": diet_averages,
        "transportAveragesMonthlyKg": transport_averages,
        "topFeatureDrivers": importances[:8],
        "recyclingOptions": RECYCLING_ITEMS,
        "cookingOptions": COOKING_ITEMS,
    }

    os.makedirs(os.path.dirname(model_path), exist_ok=True)
    joblib.dump(best_pipe, model_path, compress=3)
    with open(metadata_path, "w", encoding="utf-8") as mf:
        json.dump(metadata, mf, indent=2)

    return metadata


if __name__ == "__main__":
    meta = train_and_save()
    print(f"Trained {meta['selectedModel']} on {meta['rowCount']} records")
    print("Metrics:", meta["metrics"])
    print("Comparison:", meta["modelComparison"])
    print("Top drivers:", meta["topFeatureDrivers"][:5])
