import json
import logging
import os
from pathlib import Path
from typing import List, Dict, Any, Sequence
from app.rag.retrieval import retrieve, Passage
from app.db.connection import get_connection
from app.config import get_settings

# Configuration
GOLDEN_SET_PATH = Path("tests/rag_eval/golden.jsonl")
DATA_DIR = Path(get_settings().data_dir)
# Use CHUNKING_ENGINE env var to determine output file
engine = os.getenv("CHUNKING_ENGINE", "legacy")
OUTPUT_PATH = DATA_DIR / "eval" / f"baseline_{engine}.json"
OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def get_role_folders(role_name: str) -> List[int]:
    db = get_connection()
    try:
        cur = db.execute(
            """
            SELECT rf.folder_id 
            FROM role_folders rf
            JOIN roles r ON r.id = rf.role_id
            WHERE r.name = ?
            """,
            (role_name,)
        )
        return [row[0] for row in cur.fetchall()]
    finally:
        db.close()

def calculate_metrics(retrieved_passages: List[Passage], expected: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Calcule les métriques pour une question donnée."""
    if not expected:
        # Hors corpus
        return {
            "hit_at_5": 1 if not retrieved_passages else 0, # Should be empty?
            "mrr": 1 if not retrieved_passages else 0,
            "page_accuracy": 1 if not retrieved_passages else 0,
            "relevant": False
        }

    hit_at_5 = 0
    mrr = 0
    page_accuracy = 0
    
    first_relevant_rank = None
    
    for rank, passage in enumerate(retrieved_passages, start=1):
        is_relevant = False
        for exp in expected:
            if passage.title == exp["document"]:
                is_relevant = True
                if passage.page in exp["pages"]:
                    page_accuracy = 1 # Found at least one correct page
                break
        
        if is_relevant:
            if first_relevant_rank is None:
                first_relevant_rank = rank
            hit_at_5 = 1

    if first_relevant_rank is not None:
        mrr = 1.0 / first_relevant_rank
        
    return {
        "hit_at_5": hit_at_5,
        "mrr": mrr,
        "page_accuracy": page_accuracy,
        "relevant": True
    }

def evaluate_baseline():
    """Mesure la baseline du moteur sur golden.jsonl."""
    engine = os.getenv("CHUNKING_ENGINE", "legacy")
    logger.info(f"Starting {engine} baseline evaluation...")
    if not GOLDEN_SET_PATH.exists():
        logger.error(f"Golden set not found at {GOLDEN_SET_PATH}")
        return

    results = []
    with open(GOLDEN_SET_PATH, 'r') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            item = json.loads(line)
            
            role = item.get("role", "Stagiaire")
            folder_ids = get_role_folders(role)
            
            logger.info(f"Evaluating ({role}): {item['question']}")
            
            passages = retrieve(item['question'], folder_ids=folder_ids, limit=5)
            metrics = calculate_metrics(passages, item['expected'])
            
            results.append({
                "id": item['id'], 
                "question": item['question'],
                "metrics": metrics,
                "retrieved": [p.as_source() for p in passages]
            })

    # Summary metrics
    relevant_results = [r for r in results if r["metrics"]["relevant"]]
    if relevant_results:
        avg_hit = sum(r["metrics"]["hit_at_5"] for r in relevant_results) / len(relevant_results)
        avg_mrr = sum(r["metrics"]["mrr"] for r in relevant_results) / len(relevant_results)
        avg_page = sum(r["metrics"]["page_accuracy"] for r in relevant_results) / len(relevant_results)
    else:
        avg_hit = avg_mrr = avg_page = 0

    summary = {
        "avg_hit_at_5": avg_hit,
        "avg_mrr": avg_mrr,
        "avg_page_accuracy": avg_page,
        "count": len(relevant_results),
        "total": len(results)
    }
    
    output_data = {
        "summary": summary,
        "details": results
    }

    with open(OUTPUT_PATH, 'w') as f:
        json.dump(output_data, f, indent=2)
    
    logger.info("--- Evaluation Results ---")
    logger.info(f"Hit@5: {avg_hit:.2%}")
    logger.info(f"MRR: {avg_mrr:.4f}")
    logger.info(f"Page Accuracy: {avg_page:.2%}")
    logger.info(f"Results saved to {OUTPUT_PATH}")

if __name__ == "__main__":
    evaluate_baseline()
