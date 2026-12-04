# MRT Metal Mart — ML Classification Service (v2)

FastAPI microservice serving multi-target TF-IDF + Logistic Regression classifiers trained on `Item_Master_Categorized.xlsx`:
- **HSN Code** (`42` classes)
- **Major Category** (`15` classes)
- **Product Type** (`17` classes)

## Quick Start

```bash
pip install -r requirements.txt
python train_model.py        # optional if models/*.pkl already exist
uvicorn app:app --host 127.0.0.1 --port 8000 --reload
```

## Endpoints

- `GET /health` — Model load status and `modelVersion` (`hsn-cat-prod-tfidf-logreg-v2`)
- `POST /classify` — Predicts `hsnCode`, `majorCategory`, `productType`, confidences, `reviewRequired`, and top-K candidates
- `POST /classify/batch` — Batch classification for up to 100 items
- `POST /predict-category` — Legacy HSN-only endpoint
