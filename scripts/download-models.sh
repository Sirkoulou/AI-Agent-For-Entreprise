#!/bin/bash
# Script pour télécharger les modèles dans les volumes Docker
# Usage: make download-all-models

set -e

echo "=== Téléchargement des modèles ==="

# 1. Modèle Ollama
echo ""
echo "📥 Téléchargement modèle Ollama qwen2.5:1.5b..."
docker run --rm --privileged \
  -v ai-entreprise_ollama_models:/root/.ollama \
  ollama/ollama:latest \
  /bin/sh -c "ollama serve & sleep 3 && ollama pull qwen2.5:1.5b && pkill ollama"

echo ""
echo "📥 Téléchargement modèle Embedding HuggingFace..."

# 2. Modèle HuggingFace
docker run --rm \
  -e HF_HUB_OFFLINE=0 \
  -v ai-entreprise_ai_entreprise_data:/data \
  python:3.12-slim \
  bash -c "pip install --quiet huggingface_hub && python -c \"
import os; os.makedirs('/data/hf', exist_ok=True)
from huggingface_hub import snapshot_download
snapshot_download('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', cache_dir='/data/hf', local_files_only=False)
\""

echo ""
echo "=== Tous les modèles téléchargés avec succès ==="