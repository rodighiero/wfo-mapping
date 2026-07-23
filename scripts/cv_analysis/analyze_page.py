"""
scripts/cv_analysis/analyze_page.py — Analyze a single Physica Sacra page.

Performs:
  1. OCR text detection (paddleOCR) + spatial layout
  2. Text region analysis (density, position, size)
  3. Object detection placeholder (ready for YOLOv8 fine-tuning)
  4. Optional transcription comparison (if provided)
  5. Visualization + JSON report output

Reads:  Any image file (e.g., PNG, JPG, TIFF from Physica Sacra)
        Optional: transcription.txt (line-separated text for this page)
Writes: output_report.json (text regions, detections, metadata)
        debug_overlay.png (visualization with detected regions)

Usage (from project root):
    python scripts/cv_analysis/analyze_page.py path/to/image.jpg
    python scripts/cv_analysis/analyze_page.py path/to/image.jpg --transcription path/to/text.txt --output results/
"""

import json
import sys
from pathlib import Path
from dataclasses import dataclass, asdict
from typing import Optional, List, Tuple
import argparse

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:
    from paddleocr import PaddleOCR
except ImportError:
    PaddleOCR = None

try:
    from difflib import SequenceMatcher
except ImportError:
    SequenceMatcher = None


@dataclass
class TextRegion:
    """A detected text region with spatial info."""
    text: str
    confidence: float
    bbox: List[Tuple[int, int]]  # [[x1,y1], [x2,y2], [x3,y3], [x4,y4]]
    position: str  # "header", "body", "footer", "margin"
    word_count: int


@dataclass
class PageAnalysis:
    """Complete analysis report for one page."""
    image_path: str
    image_size: Tuple[int, int]
    total_text_regions: int
    text_regions: List[dict]
    text_density: float  # % of page covered by text
    transcription_match: Optional[float]  # OCR vs. provided transcription similarity
    metadata: dict


def initialize_ocr():
    """Load PaddleOCR model (downloads if needed; ~100 MB)."""
    if PaddleOCR is None:
        raise ImportError("paddlepaddle and paddleocr not installed. Run: pip install paddlepaddle paddleocr")
    print("Loading PaddleOCR model (first run downloads ~100 MB)...")
    return PaddleOCR(use_textline_orientation=True, lang='en')


def detect_text_regions(image_path: Path, ocr_engine) -> Tuple[List[TextRegion], np.ndarray]:
    """
    Use PaddleOCR to detect text regions and their spatial layout.
    
    Returns:
        (list of TextRegion objects, original image as numpy array)
    """
    img = cv2.imread(str(image_path))
    if img is None:
        raise FileNotFoundError(f"Cannot read image: {image_path}")
    
    print(f"Analyzing {image_path} ({img.shape[1]}×{img.shape[0]} px)...")
    
    # Run OCR
    results = ocr_engine.predict(str(image_path))
    
    regions = []
    
    # Handle PaddleX OCR result structure
    if results and len(results) > 0:
        ocr_dict = results[0]
        
        # Extract lists
        texts = ocr_dict.get('rec_texts', [])
        scores = ocr_dict.get('rec_scores', [])
        polys = ocr_dict.get('rec_polys', [])
        
        for text, score, poly in zip(texts, scores, polys):
            if poly is None or text is None:
                continue
            
            # Convert poly to bbox list
            bbox = poly.tolist() if hasattr(poly, 'tolist') else poly
            
            # Classify region position
            y_coords = [p[1] if isinstance(p, (list, tuple)) else p for p in bbox]
            if len(y_coords) == 0:
                y_normalized = 0.5
            else:
                y_normalized = np.mean(y_coords) / img.shape[0]
            
            if y_normalized < 0.1:
                position = "header"
            elif y_normalized > 0.9:
                position = "footer"
            elif 0.05 < y_normalized < 0.15 or 0.85 < y_normalized < 0.95:
                position = "margin"
            else:
                position = "body"
            
            confidence = float(score) if score is not None else 0.0
            
            region = TextRegion(
                text=str(text),
                confidence=confidence,
                bbox=bbox,
                position=position,
                word_count=len(str(text).split())
            )
            regions.append(region)
    
    return regions, img


def calculate_text_density(regions: List[TextRegion], image_shape: Tuple) -> float:
    """Estimate % of page covered by detected text."""
    if not regions:
        return 0.0
    
    image_area = image_shape[0] * image_shape[1]
    
    # Approximate text bounding box areas
    text_area = 0
    for region in regions:
        bbox = np.array(region.bbox, dtype=np.float32)
        # Fit rotated rectangle
        rect = cv2.minAreaRect(bbox)
        box = cv2.boxPoints(rect)
        area = cv2.contourArea(box)
        text_area += area
    
    density = min(100.0, (text_area / image_area) * 100)
    return round(density, 2)


def compare_with_transcription(ocr_text: str, transcription: Optional[str]) -> Optional[float]:
    """
    Compare concatenated OCR output with provided transcription.
    Returns similarity score (0–1).
    """
    if transcription is None or SequenceMatcher is None:
        return None
    
    # Normalize: lowercase, remove punctuation, collapse whitespace
    ocr_normalized = ' '.join(ocr_text.lower().split())
    trans_normalized = ' '.join(transcription.lower().split())
    
    ratio = SequenceMatcher(None, ocr_normalized, trans_normalized).ratio()
    return round(ratio, 3)


def visualize_regions(image: np.ndarray, regions: List[TextRegion], output_path: Path) -> None:
    """
    Draw detected text regions on image and save as debug overlay.
    """
    # Convert BGR (OpenCV) to RGB for PIL
    image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    pil_image = Image.fromarray(image_rgb)
    draw = ImageDraw.Draw(pil_image)
    
    # Color scheme: green=high confidence, yellow=medium, red=low
    for region in regions:
        bbox = region.bbox
        bbox_array = np.array(bbox, dtype=np.int32)
        
        # Confidence-based color
        if region.confidence > 0.9:
            color = (0, 255, 0)  # green
        elif region.confidence > 0.7:
            color = (255, 255, 0)  # yellow
        else:
            color = (255, 0, 0)  # red
        
        # Draw bounding box (approximate rectangle from 4 points)
        points = [(p[0], p[1]) for p in bbox]
        points.append(points[0])  # close the polygon
        draw.line(points, fill=color, width=2)
        
        # Draw label (text snippet + confidence)
        label = f"{region.text[:20]} ({region.confidence:.2f})"
        top_left = bbox[0]
        draw.text((top_left[0], top_left[1] - 10), label, fill=color)
    
    pil_image.save(output_path)
    print(f"Saved visualization → {output_path}")


def generate_report(
    image_path: Path,
    regions: List[TextRegion],
    image_shape: Tuple,
    transcription: Optional[str] = None
) -> PageAnalysis:
    """Assemble the analysis report."""
    
    ocr_text = ' '.join([r.text for r in regions])
    match_score = compare_with_transcription(ocr_text, transcription)
    density = calculate_text_density(regions, image_shape)
    
    # Region breakdown
    region_counts = {}
    for region in regions:
        region_counts[region.position] = region_counts.get(region.position, 0) + 1
    
    report = PageAnalysis(
        image_path=str(image_path),
        image_size=image_shape[1::-1],  # (width, height)
        total_text_regions=len(regions),
        text_regions=[asdict(r) for r in regions],
        text_density=density,
        transcription_match=match_score,
        metadata={
            "region_positions": region_counts,
            "avg_confidence": round(np.mean([r.confidence for r in regions]), 3) if regions else 0,
            "ocr_engine": "paddleocr",
        }
    )
    
    return report


def save_report(report: PageAnalysis, output_path: Path) -> None:
    """Save JSON report."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(asdict(report), f, indent=2, ensure_ascii=False)
    print(f"Saved report → {output_path}")


def main():
    parser = argparse.ArgumentParser(
        description='Analyze a Physica Sacra page: OCR, text layout, optional transcription match.'
    )
    parser.add_argument('image', type=Path, help='Path to page image (JPG, PNG, TIFF)')
    parser.add_argument('--transcription', type=Path, default=None, help='Optional transcription file')
    parser.add_argument('--output', type=Path, default=None, help='Output directory (default: same as image)')
    parser.add_argument('--no-viz', action='store_true', help='Skip visualization overlay')
    
    args = parser.parse_args()
    
    # Validate input
    if not args.image.exists():
        print(f"Error: {args.image} not found.", file=sys.stderr)
        sys.exit(1)
    
    image_name = args.image.stem
    output_dir = Path(args.output) if args.output else args.image.parent
    
    # Load transcription if provided
    transcription = None
    if args.transcription and args.transcription.exists():
        transcription = args.transcription.read_text(encoding='utf-8')
        print(f"Loaded transcription ({len(transcription)} chars)")
    
    # Initialize OCR
    ocr = initialize_ocr()
    
    # Analyze
    regions, image = detect_text_regions(args.image, ocr)
    print(f"Detected {len(regions)} text regions")
    
    # Generate report
    report = generate_report(args.image, regions, image.shape, transcription)
    
    # Save outputs
    report_path = output_dir / f"{image_name}_report.json"
    save_report(report, report_path)
    
    if not args.no_viz:
        viz_path = output_dir / f"{image_name}_overlay.png"
        visualize_regions(image, regions, viz_path)
    
    # Print summary
    print("\n" + "="*60)
    print(f"Page: {args.image.name}")
    print(f"  Text regions: {report.total_text_regions}")
    print(f"  Text density: {report.text_density}%")
    print(f"  Avg confidence: {report.metadata['avg_confidence']}")
    if report.transcription_match is not None:
        print(f"  Transcription match: {report.transcription_match} (0–1 scale)")
    print(f"  Region breakdown: {report.metadata['region_positions']}")
    print("="*60)


if __name__ == '__main__':
    main()
