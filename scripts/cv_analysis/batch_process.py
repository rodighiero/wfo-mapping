"""
scripts/cv_analysis/batch_process.py — Process all Physica Sacra pages in parallel.

Scans a directory for images, runs analyze_page.py on each with optional transcriptions.
Aggregates results into a CSV for bulk analysis.

Usage (from project root):
    python scripts/cv_analysis/batch_process.py references/physica\ sacra/cutouts/
    python scripts/cv_analysis/batch_process.py references/physica\ sacra/cutouts/ \
        --transcriptions data/physica_transcriptions/ --output results/ --workers 4
"""

import json
import sys
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor, as_completed
from typing import List, Dict, Tuple
import argparse
import csv
from dataclasses import asdict

from analyze_page import (
    initialize_ocr, detect_text_regions, calculate_text_density,
    compare_with_transcription, generate_report, save_report
)


def process_one_page(
    image_path: Path,
    transcription_dir: Path = None,
    output_dir: Path = None
) -> Tuple[Path, Dict]:
    """
    Process a single page image.
    Returns (image_path, report_dict) for aggregation.
    """
    try:
        # Try to find matching transcription
        transcription = None
        if transcription_dir and transcription_dir.exists():
            trans_path = transcription_dir / f"{image_path.stem}.txt"
            if trans_path.exists():
                transcription = trans_path.read_text(encoding='utf-8')
        
        # Initialize OCR (local per worker to avoid multiprocessing issues)
        ocr = initialize_ocr()
        
        # Analyze
        regions, image = detect_text_regions(image_path, ocr)
        report = generate_report(image_path, regions, image.shape, transcription)
        
        # Save if output_dir provided
        if output_dir:
            report_path = output_dir / f"{image_path.stem}_report.json"
            save_report(report, report_path)
        
        return image_path, asdict(report)
    
    except Exception as e:
        print(f"Error processing {image_path}: {e}", file=sys.stderr)
        return image_path, {"error": str(e)}


def aggregate_results(results: List[Tuple[Path, Dict]]) -> None:
    """
    Aggregate individual reports into a CSV for bulk analysis.
    """
    output_csv = Path("physica_analysis_summary.csv")
    
    fieldnames = [
        "image_path", "image_width", "image_height", "text_regions",
        "text_density", "avg_confidence", "transcription_match", "error"
    ]
    
    with open(output_csv, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        
        for image_path, report in results:
            row = {
                "image_path": str(image_path),
                "image_width": report.get("image_size", [None])[0],
                "image_height": report.get("image_size", [None])[1],
                "text_regions": report.get("total_text_regions", 0),
                "text_density": report.get("text_density", 0),
                "avg_confidence": report.get("metadata", {}).get("avg_confidence", 0),
                "transcription_match": report.get("transcription_match"),
                "error": report.get("error", ""),
            }
            writer.writerow(row)
    
    print(f"\nAggregated results → {output_csv}")


def main():
    parser = argparse.ArgumentParser(
        description='Batch process Physica Sacra pages with optional transcriptions.'
    )
    parser.add_argument('image_dir', type=Path, help='Directory containing page images')
    parser.add_argument('--transcriptions', type=Path, default=None, 
                        help='Directory containing transcription .txt files (named by image stem)')
    parser.add_argument('--output', type=Path, default=None, help='Output directory for JSON reports')
    parser.add_argument('--workers', type=int, default=2, help='Number of parallel workers')
    parser.add_argument('--ext', default='jpg', help='Image extension to search for (default: jpg)')
    
    args = parser.parse_args()
    
    if not args.image_dir.exists():
        print(f"Error: {args.image_dir} not found.", file=sys.stderr)
        sys.exit(1)
    
    # Find all images
    images = sorted(args.image_dir.glob(f"*.{args.ext}"))
    if not images:
        images = sorted(args.image_dir.glob(f"*.{args.ext.upper()}"))
    
    if not images:
        print(f"No .{args.ext} images found in {args.image_dir}", file=sys.stderr)
        sys.exit(1)
    
    print(f"Found {len(images)} images to process")
    
    output_dir = Path(args.output) if args.output else None
    if output_dir:
        output_dir.mkdir(parents=True, exist_ok=True)
    
    # Process in parallel
    results = []
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        futures = {
            executor.submit(process_one_page, img, args.transcriptions, output_dir): img
            for img in images
        }
        
        completed = 0
        for future in as_completed(futures):
            completed += 1
            img_path, report = future.result()
            results.append((img_path, report))
            status = "✓" if "error" not in report else "✗"
            print(f"[{completed}/{len(images)}] {status} {img_path.name}")
    
    # Aggregate
    aggregate_results(results)
    print(f"\nProcessing complete. {len(images)} pages analyzed.")


if __name__ == '__main__':
    main()
