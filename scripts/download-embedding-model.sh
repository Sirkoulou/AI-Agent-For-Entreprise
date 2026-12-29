#!/bin/bash
# Script pour télécharger le modèle d'embedding HuggingFace dans le volume Docker
# Usage: make download-embeddings

set -e

echo "=== Téléchargement du modèle d'embedding ==="

# Temporellement désactiver HF_HUB_OFFLINE pour le téléchargement
echo "Téléchargement du modèle paraphrase-multilingual-MiniLM-L12-v2..."

docker run --rm \
  -v ai-entreprise_ai_entreprise_data:/data \
  -e HF_HUB_OFFLINE=0 \
  huggingface/transformers:py3.11 \
  python -c "
import os
import sys
os.makedirs('/data/hf', exist_ok=True)
from huggingface_hub import snapshot_download
print('Downloading model...')
snapshot_download('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', cache_dir='/data/hf', local_files_only=False)
print('Model downloaded and cached successfully!')
"

echo "=== Modèle d'embedding téléchargé avec succès ==="
echo "Vous pouvez maintenant exécuter: make test-integration"