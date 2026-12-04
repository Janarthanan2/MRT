"""MRT Metal Mart — Category Classification Service.

Loads trained TF-IDF + Logistic Regression artifacts for three targets:
  1. HSN Code
  2. Major Category
  3. Product Type

Exposes a small HTTP API consumed by the MRT frontend/backend.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import joblib
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Paths & config
# ---------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models"
CONFIG_PATH = Path(os.getenv("MRT_ML_CONFIG_PATH", ROOT / "ml_config.json"))
_CFG: dict[str, Any] = json.loads(CONFIG_PATH.read_text(encoding="utf-8")) if CONFIG_PATH.exists() else {}
_MODELS_CFG: dict[str, str] = _CFG.get("models", {})

# Legacy HSN-only paths (backward compatible)
MODEL_PATH = Path(os.getenv("MRT_ML_MODEL_PATH", MODEL_DIR / _MODELS_CFG.get("hsnModel", "baseline_model.pkl")))
VECTORIZER_PATH = Path(
    os.getenv("MRT_ML_VECTORIZER_PATH", MODEL_DIR / _MODELS_CFG.get("vectorizer", "vectorizer.pkl"))
)
LABEL_MAP_PATH = Path(
    os.getenv("MRT_ML_LABEL_MAP_PATH", MODEL_DIR / _MODELS_CFG.get("hsnLabelMap", "label_map.pkl"))
)

# New multi-target paths
CATEGORY_MODEL_PATH = MODEL_DIR / _MODELS_CFG.get("categoryModel", "category_model.pkl")
CATEGORY_LABEL_MAP_PATH = MODEL_DIR / _MODELS_CFG.get("categoryLabelMap", "category_label_map.pkl")
PRODUCT_MODEL_PATH = MODEL_DIR / _MODELS_CFG.get("productModel", "product_model.pkl")
PRODUCT_LABEL_MAP_PATH = MODEL_DIR / _MODELS_CFG.get("productLabelMap", "product_label_map.pkl")

CONFIDENCE_THRESHOLD = float(os.getenv("MRT_ML_CONFIDENCE_THRESHOLD", str(_CFG.get("confidenceThreshold", 0.80))))
TOP_K_DEFAULT = int(os.getenv("MRT_ML_TOP_K", str(_CFG.get("topKDefault", 3))))

MODEL_VERSION = str(_CFG.get("modelVersion", "hsn-cat-prod-tfidf-logreg-v2"))
SAMPLE_QUERIES: list[str] = list(_CFG.get("sampleQueries", []))


# ---------------------------------------------------------------------------
# Text preprocessing (must mirror train_model.py)
# ---------------------------------------------------------------------------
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
    """Normalise an item name for TF-IDF featurisation."""
    if not isinstance(name, str):
        return ""
    text = _SUPPLIER_SUFFIXES.sub("", name)
    text = text.lower()
    text = _NON_ALPHA.sub(" ", text)
    text = _MULTI_SPACE.sub(" ", text).strip()
    return text


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------
app = FastAPI(
    title="MRT Metal Mart ML Service",
    version="2.0.0",
    description="Multi-target classification: HSN Code, Major Category, Product Type.",
)

origins = [
    item.strip()
    for item in os.getenv(
        "MRT_ML_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080,http://localhost:3000",
    ).split(",")
    if item.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request / Response schemas
# ---------------------------------------------------------------------------
class CategoryRequest(BaseModel):
    itemName: str = Field(..., min_length=1, max_length=500)
    topK: int = Field(default=TOP_K_DEFAULT, ge=1, le=10)


class Prediction(BaseModel):
    hsnCode: str
    confidence: float


class CategoryPrediction(BaseModel):
    label: str
    confidence: float


class CategoryResponse(BaseModel):
    """Response for the legacy /predict-category endpoint."""
    itemName: str
    hsnCode: str
    confidence: float
    reviewRequired: bool
    modelVersion: str
    topPredictions: list[Prediction]


class FullClassificationResponse(BaseModel):
    """Response for the new /classify endpoint — all three targets."""
    itemName: str
    modelVersion: str

    # HSN
    hsnCode: str
    hsnConfidence: float

    # Major Category
    majorCategory: str
    categoryConfidence: float

    # Product Type
    productType: str
    productTypeConfidence: float

    reviewRequired: bool

    # Detailed ranked predictions for each target
    topHsnPredictions: list[Prediction]
    topCategoryPredictions: list[CategoryPrediction]
    topProductTypePredictions: list[CategoryPrediction]


class BatchRequest(BaseModel):
    items: list[str] = Field(..., min_length=1, max_length=100)
    topK: int = Field(default=TOP_K_DEFAULT, ge=1, le=10)


# ---------------------------------------------------------------------------
# Model loading
# ---------------------------------------------------------------------------
model: Any = None
vectorizer: Any = None
label_map: dict[int, Any] = {}

category_model: Any = None
category_label_map: dict[int, Any] = {}

product_model: Any = None
product_label_map: dict[int, Any] = {}


def _load_optional(model_path: Path, map_path: Path) -> tuple[Any, dict]:
    """Load a model + label map if the files exist."""
    if model_path.exists() and map_path.exists():
        m = joblib.load(model_path)
        lm = joblib.load(map_path)
        return m, {int(k): v for k, v in lm.items()}
    return None, {}


@app.on_event("startup")
def load_artifacts() -> None:
    global model, vectorizer, label_map
    global category_model, category_label_map
    global product_model, product_label_map

    # --- Vectorizer (shared, required) ---
    if not VECTORIZER_PATH.exists():
        raise RuntimeError(
            f"Vectorizer not found at {VECTORIZER_PATH}. "
            "Run `python train_model.py` first."
        )
    vectorizer = joblib.load(VECTORIZER_PATH)

    # --- HSN model (required) ---
    if not MODEL_PATH.exists():
        raise RuntimeError(
            f"HSN model not found at {MODEL_PATH}. "
            "Run `python train_model.py` first."
        )
    model = joblib.load(MODEL_PATH)
    loaded_map = joblib.load(LABEL_MAP_PATH)
    label_map = {int(k): v for k, v in loaded_map.items()}

    # --- Category & Product models (optional, graceful fallback) ---
    category_model, category_label_map = _load_optional(
        CATEGORY_MODEL_PATH, CATEGORY_LABEL_MAP_PATH,
    )
    product_model, product_label_map = _load_optional(
        PRODUCT_MODEL_PATH, PRODUCT_LABEL_MAP_PATH,
    )

    loaded = ["HSN"]
    if category_model:
        loaded.append("Major Category")
    if product_model:
        loaded.append("Product Type")
    print(f"✅ Loaded models: {', '.join(loaded)}")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _top_k_predictions(
    probabilities,
    lmap: dict[int, Any],
    k: int,
) -> list[dict]:
    ranked = probabilities.argsort()[::-1][:k]
    return [
        {
            "label": str(lmap.get(int(cid), cid)),
            "confidence": round(float(probabilities[cid]), 6),
        }
        for cid in ranked
    ]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "healthy" if model is not None and vectorizer is not None else "not_ready",
        "modelLoaded": model is not None,
        "vectorizerLoaded": vectorizer is not None,
        "categoryModelLoaded": category_model is not None,
        "productModelLoaded": product_model is not None,
        "modelVersion": MODEL_VERSION,
    }


@app.get("/metadata")
def metadata() -> dict[str, Any]:
    return {
        "modelVersion": MODEL_VERSION,
        "confidenceThreshold": CONFIDENCE_THRESHOLD,
        "topKDefault": TOP_K_DEFAULT,
        "sampleQueries": SAMPLE_QUERIES,
    }


@app.post("/predict-category", response_model=CategoryResponse)
def predict_category(request: CategoryRequest) -> CategoryResponse:
    """Legacy endpoint — HSN Code prediction only."""
    if model is None or vectorizer is None:
        raise HTTPException(status_code=503, detail="ML model is not loaded.")

    item_name = " ".join(request.itemName.strip().split())
    if not item_name:
        raise HTTPException(status_code=422, detail="itemName cannot be empty.")

    clean = clean_item_name(item_name)
    features = vectorizer.transform([clean])
    probabilities = model.predict_proba(features)[0]

    ranked = probabilities.argsort()[::-1][: request.topK]

    predictions = [
        Prediction(
            hsnCode=str(label_map.get(int(class_id), class_id)),
            confidence=round(float(probabilities[class_id]), 6),
        )
        for class_id in ranked
    ]

    top = predictions[0]

    return CategoryResponse(
        itemName=item_name,
        hsnCode=top.hsnCode,
        confidence=top.confidence,
        reviewRequired=top.confidence < CONFIDENCE_THRESHOLD,
        modelVersion=MODEL_VERSION,
        topPredictions=predictions,
    )


@app.post("/classify", response_model=FullClassificationResponse)
def classify(request: CategoryRequest) -> FullClassificationResponse:
    """Full multi-target classification: HSN + Major Category + Product Type."""
    if model is None or vectorizer is None:
        raise HTTPException(status_code=503, detail="ML model is not loaded.")

    item_name = " ".join(request.itemName.strip().split())
    if not item_name:
        raise HTTPException(status_code=422, detail="itemName cannot be empty.")

    clean = clean_item_name(item_name)
    features = vectorizer.transform([clean])

    # --- HSN ---
    hsn_probs = model.predict_proba(features)[0]
    hsn_top_idx = hsn_probs.argsort()[::-1][0]
    hsn_code = str(label_map.get(int(hsn_top_idx), hsn_top_idx))
    hsn_conf = round(float(hsn_probs[hsn_top_idx]), 6)

    top_hsn = [
        Prediction(hsnCode=d["label"], confidence=d["confidence"])
        for d in _top_k_predictions(hsn_probs, label_map, request.topK)
    ]

    # --- Major Category ---
    if category_model is not None:
        cat_probs = category_model.predict_proba(features)[0]
        cat_top_idx = cat_probs.argsort()[::-1][0]
        major_cat = str(category_label_map.get(int(cat_top_idx), cat_top_idx))
        cat_conf = round(float(cat_probs[cat_top_idx]), 6)
        top_cat = [
            CategoryPrediction(**d)
            for d in _top_k_predictions(cat_probs, category_label_map, request.topK)
        ]
    else:
        major_cat, cat_conf, top_cat = "N/A", 0.0, []

    # --- Product Type ---
    if product_model is not None:
        prod_probs = product_model.predict_proba(features)[0]
        prod_top_idx = prod_probs.argsort()[::-1][0]
        prod_type = str(product_label_map.get(int(prod_top_idx), prod_top_idx))
        prod_conf = round(float(prod_probs[prod_top_idx]), 6)
        top_prod = [
            CategoryPrediction(**d)
            for d in _top_k_predictions(prod_probs, product_label_map, request.topK)
        ]
    else:
        prod_type, prod_conf, top_prod = "N/A", 0.0, []

    # Review required if ANY of the top confidences is below threshold
    review = min(hsn_conf, cat_conf, prod_conf) < CONFIDENCE_THRESHOLD

    return FullClassificationResponse(
        itemName=item_name,
        modelVersion=MODEL_VERSION,
        hsnCode=hsn_code,
        hsnConfidence=hsn_conf,
        majorCategory=major_cat,
        categoryConfidence=cat_conf,
        productType=prod_type,
        productTypeConfidence=prod_conf,
        reviewRequired=review,
        topHsnPredictions=top_hsn,
        topCategoryPredictions=top_cat,
        topProductTypePredictions=top_prod,
    )


@app.post("/classify/batch")
def classify_batch(request: BatchRequest) -> list[FullClassificationResponse]:
    """Batch classification for multiple items at once."""
    if model is None or vectorizer is None:
        raise HTTPException(status_code=503, detail="ML model is not loaded.")

    results = []
    for item_name_raw in request.items:
        single = classify(CategoryRequest(itemName=item_name_raw, topK=request.topK))
        results.append(single)
    return results
