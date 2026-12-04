"""MRT Metal Mart — Category Classification Model Training Pipeline.

Reads Item_Master_Categorized.xlsx and trains three TF-IDF + Logistic Regression
classifiers:
  1. HSN Code        (42 classes)
  2. Major Category  (15 classes)
  3. Product Type    (17 classes)

Artifacts are saved to ./models/ for consumption by app.py.

Usage:
    python train_model.py
"""

from __future__ import annotations

import os
import re
import sys
import textwrap
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import LabelEncoder

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "Item_Master_Categorized.xlsx"
MODEL_DIR = ROOT / "models"
MODEL_DIR.mkdir(exist_ok=True)

RANDOM_STATE = 42
TEST_SIZE = 0.20
TFIDF_MAX_FEATURES = 15_000
TFIDF_NGRAM_RANGE = (1, 3)   # unigrams, bigrams, trigrams
TFIDF_SUBLINEAR_TF = True

# Models we train — each maps to a column in the spreadsheet
TARGETS = {
    "hsn":      {"column": "HSN Code",       "tag": "hsn"},
    "category": {"column": "Major Category", "tag": "category"},
    "product":  {"column": "Product Type",   "tag": "product"},
}

# ---------------------------------------------------------------------------
# Text preprocessing
# ---------------------------------------------------------------------------

# Distributor / supplier suffixes to strip from item names
_SUPPLIER_SUFFIXES = re.compile(
    r"\s*[-–]\s*"
    r"(?:KPS|AZD|BNKI|RSH|SAKT|MW|K-P|K\.P|"
    r"[A-Z]{2,5}\s*(?:PRODUCTS?|HANDICRAFTS?|ENTERPRISES?|WORLD|EMPORIUM))"
    r"[\s.]*$",
    re.IGNORECASE,
)

_NON_ALPHA = re.compile(r"[^a-z0-9\s]")
_MULTI_SPACE = re.compile(r"\s+")


def clean_item_name(name: str) -> str:
    """Normalise an item name for TF-IDF featurisation.

    Steps:
        1. Strip trailing distributor codes (e.g. "- KPS K-P").
        2. Lowercase.
        3. Remove non-alphanumeric characters.
        4. Collapse whitespace.
    """
    if not isinstance(name, str):
        return ""
    text = _SUPPLIER_SUFFIXES.sub("", name)
    text = text.lower()
    text = _NON_ALPHA.sub(" ", text)
    text = _MULTI_SPACE.sub(" ", text).strip()
    return text


# ---------------------------------------------------------------------------
# Data loading and validation
# ---------------------------------------------------------------------------

def load_data() -> pd.DataFrame:
    """Load and validate the Item Master spreadsheet."""
    print(f"📂 Loading data from {DATA_PATH} …")
    df = pd.read_excel(DATA_PATH, engine="openpyxl")
    print(f"   Loaded {len(df):,} rows × {len(df.columns)} columns")

    # --- Schema validation ---
    required = {"Item Name", "HSN Code", "Major Category", "Product Type"}
    missing_cols = required - set(df.columns)
    if missing_cols:
        sys.exit(f"❌ Missing columns: {missing_cols}")

    # --- Null check ---
    for col in required:
        n_null = df[col].isna().sum()
        if n_null:
            print(f"   ⚠️  {col}: {n_null} null(s) — dropping those rows")
    df = df.dropna(subset=list(required)).reset_index(drop=True)

    # --- Drop "Needs Manual Review" rows (unclear labels hurt the model) ---
    review_mask = df["Major Category"].str.strip().str.lower() == "needs manual review"
    n_review = review_mask.sum()
    if n_review:
        print(f"   🗑️  Dropping {n_review} rows labelled 'Needs Manual Review'")
        df = df[~review_mask].reset_index(drop=True)

    # --- Clean text feature ---
    df["clean_name"] = df["Item Name"].apply(clean_item_name)

    # Make HSN Code a string (some are numeric in the spreadsheet)
    df["HSN Code"] = df["HSN Code"].astype(str).str.strip()

    print(f"   ✅ {len(df):,} usable rows after cleaning\n")
    return df


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------

def train_target(
    X_train: np.ndarray,
    X_test: np.ndarray,
    y_train: np.ndarray,
    y_test: np.ndarray,
    label_encoder: LabelEncoder,
    target_name: str,
) -> LogisticRegression:
    """Train a Logistic Regression model on pre-vectorised features."""
    n_classes = len(label_encoder.classes_)
    print(f"  Training Logistic Regression ({n_classes} classes) ...")

    model = LogisticRegression(
        max_iter=2000,
        C=1.0,
        solver="lbfgs",
        class_weight="balanced",   # handle imbalanced categories
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )
    model.fit(X_train, y_train)

    # --- Evaluation ---
    y_pred = model.predict(X_test)
    train_acc = model.score(X_train, y_train)
    test_acc = model.score(X_test, y_test)

    print(f"    Train accuracy : {train_acc:.4f}")
    print(f"    Test  accuracy : {test_acc:.4f}")

    if train_acc - test_acc > 0.15:
        print("    WARNING: Possible overfitting detected (>15 pp gap)")

    # Classification report — use explicit labels to handle rare classes
    # that may be absent from the test split
    all_labels = list(range(n_classes))
    target_names = [str(c) for c in label_encoder.classes_]
    report = classification_report(
        y_test, y_pred,
        labels=all_labels,
        target_names=target_names,
        zero_division=0,
    )
    print(f"\n  Classification Report -- {target_name}:")
    print(textwrap.indent(report, "    "))

    # Confusion matrix summary (top misclassifications)
    cm = confusion_matrix(y_test, y_pred, labels=all_labels)
    misclass = []
    for i in range(len(cm)):
        for j in range(len(cm)):
            if i != j and cm[i][j] > 0:
                misclass.append((cm[i][j], target_names[i], target_names[j]))
    misclass.sort(reverse=True)
    if misclass:
        print(f"  Top-5 Misclassifications:")
        for count, true_label, pred_label in misclass[:5]:
            print(f"    {true_label} -> {pred_label} : {count}")
    print()

    return model


def main() -> None:
    """Full training pipeline."""
    print("=" * 70)
    print("  MRT Metal Mart — Category Model Training Pipeline")
    print("=" * 70, "\n")

    df = load_data()

    # --- Distribution summary ---
    for target_key, target_cfg in TARGETS.items():
        col = target_cfg["column"]
        vc = df[col].value_counts()
        print(f"📊 {col} distribution ({len(vc)} classes):")
        for label, count in vc.items():
            print(f"    {label}: {count}")
        print()

    # --- Split BEFORE fitting any transformers (ML best practice) ---
    print("🔀 Splitting data (80% train / 20% test) …")
    X_text = df["clean_name"].values
    train_idx, test_idx = train_test_split(
        np.arange(len(df)), test_size=TEST_SIZE, random_state=RANDOM_STATE,
    )
    X_train_text = X_text[train_idx]
    X_test_text = X_text[test_idx]
    print(f"   Train: {len(train_idx):,}  |  Test: {len(test_idx):,}\n")

    # --- Fit TF-IDF on training data only ---
    print("📝 Fitting TF-IDF vectorizer on training set …")
    vectorizer = TfidfVectorizer(
        max_features=TFIDF_MAX_FEATURES,
        ngram_range=TFIDF_NGRAM_RANGE,
        sublinear_tf=TFIDF_SUBLINEAR_TF,
        strip_accents="unicode",
        analyzer="word",
        token_pattern=r"(?u)\b\w+\b",
        min_df=2,
    )
    X_train_vec = vectorizer.fit_transform(X_train_text)
    X_test_vec = vectorizer.transform(X_test_text)
    print(f"   Vocabulary size: {len(vectorizer.vocabulary_):,}")
    print(f"   Feature matrix : {X_train_vec.shape}\n")

    # --- Save shared vectorizer ---
    vec_path = MODEL_DIR / "vectorizer.pkl"
    joblib.dump(vectorizer, vec_path)
    print(f"💾 Saved vectorizer → {vec_path}\n")

    # --- Train a model for each target ---
    for target_key, target_cfg in TARGETS.items():
        col = target_cfg["column"]
        tag = target_cfg["tag"]
        print("-" * 60)
        print(f"  TARGET: {col}")
        print("-" * 60)

        y_all = df[col].values

        # Encode labels
        le = LabelEncoder()
        le.fit(y_all)  # fit on all data so label_map covers every class
        y_train = le.transform(y_all[train_idx])
        y_test = le.transform(y_all[test_idx])

        model = train_target(
            X_train_vec, X_test_vec, y_train, y_test, le, col,
        )

        # --- Save artefacts ---
        model_path = MODEL_DIR / f"{tag}_model.pkl"
        label_map_path = MODEL_DIR / f"{tag}_label_map.pkl"

        joblib.dump(model, model_path)
        label_map = {int(i): str(label) for i, label in enumerate(le.classes_)}
        joblib.dump(label_map, label_map_path)

        print(f"  💾 Model     → {model_path}")
        print(f"  💾 Label map → {label_map_path}")
        print()

    # --- Also save the HSN model as the legacy "baseline_model.pkl" ---
    # so the existing app.py still works without changes
    legacy_model = MODEL_DIR / "baseline_model.pkl"
    legacy_map = MODEL_DIR / "label_map.pkl"
    joblib.dump(
        joblib.load(MODEL_DIR / "hsn_model.pkl"), legacy_model,
    )
    joblib.dump(
        joblib.load(MODEL_DIR / "hsn_label_map.pkl"), legacy_map,
    )
    print(f"💾 Legacy aliases saved:")
    print(f"   baseline_model.pkl → hsn_model.pkl")
    print(f"   label_map.pkl      → hsn_label_map.pkl")

    print("\n" + "=" * 70)
    print("  ✅  All models trained and saved to ./models/")
    print("=" * 70)
    print("\nArtifacts:")
    for f in sorted(MODEL_DIR.glob("*.pkl")):
        size_kb = f.stat().st_size / 1024
        print(f"  {f.name:30s} {size_kb:8.1f} KB")
    print("\nRun the service with:  uvicorn app:app --reload --port 8000")


if __name__ == "__main__":
    main()
