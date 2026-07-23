"""
scripts/cv_analysis/detect_plants.py — Plant/botanical element detection (placeholder).

This script is a template for fine-tuning YOLOv8 or other object detectors
on Physica Sacra images. Currently uses a pre-trained YOLOv8 model as a
baseline; replace with custom-trained model once you've labeled ~100–200
Physica Sacra pages.

The workflow:
  1. Label images manually (e.g., with CVAT, Roboflow, or Labelimg) — mark plant regions
  2. Train YOLOv8: `yolo detect train data=physica.yaml model=yolov8m.pt epochs=100`
  3. Replace `model_path` below with your fine-tuned model path
  4. Integrate with analyze_page.py to get botanical detections alongside OCR

Usage (from project root):
    python scripts/cv_analysis/detect_plants.py path/to/image.jpg
    python scripts/cv_analysis/detect_plants.py path/to/image.jpg --model path/to/custom_model.pt

Reference:
  - YOLOv8 docs: https://docs.ultralytics.com
  - Roboflow Physica Sacra dataset (if available): https://roboflow.com
"""

import json
import sys
from pathlib import Path
from typing import List, Dict, Tuple
import argparse

import cv2
import numpy as np
from PIL import Image, ImageDraw

try:
    from ultralytics import YOLO
except ImportError:
    YOLO = None


def load_model(model_path: str = "yolov8m.pt") -> 'YOLO':
    """
    Load YOLOv8 model. If model_path doesn't exist locally, downloads from hub.
    
    Options:
      - yolov8n.pt  (nano, fastest)
      - yolov8s.pt  (small)
      - yolov8m.pt  (medium, recommended)
      - yolov8l.pt  (large)
      - yolov8x.pt  (xlarge, slowest)
      - custom path to your fine-tuned model
    """
    if YOLO is None:
        raise ImportError("ultralytics not installed. Run: pip install ultralytics")
    
    print(f"Loading model: {model_path}")
    model = YOLO(model_path)
    return model


def detect_objects(image_path: Path, model: 'YOLO', conf_threshold: float = 0.5) -> Tuple[List[Dict], np.ndarray]:
    """
    Run object detection on image.
    
    Returns:
        (list of detections with class/confidence/bbox, original image as numpy array)
    """
    image = cv2.imread(str(image_path))
    if image is None:
        raise FileNotFoundError(f"Cannot read image: {image_path}")
    
    print(f"Running detection on {image_path} ({image.shape[1]}×{image.shape[0]} px)...")
    
    # Run inference
    results = model.predict(str(image_path), conf=conf_threshold)
    
    detections = []
    for result in results:
        boxes = result.boxes
        for i in range(len(boxes)):
            x1, y1, x2, y2 = boxes.xyxy[i].tolist()
            conf = float(boxes.conf[i])
            cls = int(boxes.cls[i])
            class_name = result.names[cls]
            
            detection = {
                "class": class_name,
                "confidence": conf,
                "bbox": {"x1": int(x1), "y1": int(y1), "x2": int(x2), "y2": int(y2)},
                "area": int((x2 - x1) * (y2 - y1))
            }
            detections.append(detection)
    
    return detections, image


def visualize_detections(image: np.ndarray, detections: List[Dict], output_path: Path) -> None:
    """
    Draw detected objects on image with bounding boxes and labels.
    """
    image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    pil_image = Image.fromarray(image_rgb)
    draw = ImageDraw.Draw(pil_image)
    
    colors = {
        "plant": (0, 255, 0),      # green
        "flower": (255, 0, 255),   # magenta
        "leaf": (0, 255, 255),     # cyan
        "stem": (255, 255, 0),     # yellow
    }
    
    for det in detections:
        bbox = det["bbox"]
        x1, y1, x2, y2 = bbox["x1"], bbox["y1"], bbox["x2"], bbox["y2"]
        conf = det["confidence"]
        cls = det["class"]
        
        color = colors.get(cls, (255, 0, 0))  # red default
        
        # Draw bounding box
        draw.rectangle([x1, y1, x2, y2], outline=color, width=2)
        
        # Draw label
        label = f"{cls} ({conf:.2f})"
        draw.text((x1, y1 - 10), label, fill=color)
    
    pil_image.save(output_path)
    print(f"Saved visualization → {output_path}")


def save_report(detections: List[Dict], image_path: Path, output_path: Path) -> None:
    """Save detection report as JSON."""
    report = {
        "image_path": str(image_path),
        "detections": detections,
        "total_detections": len(detections),
        "class_summary": {}
    }
    
    for det in detections:
        cls = det["class"]
        report["class_summary"][cls] = report["class_summary"].get(cls, 0) + 1
    
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2)
    
    print(f"Saved report → {output_path}")


def main():
    parser = argparse.ArgumentParser(
        description='Detect botanical elements in Physica Sacra pages using YOLOv8.'
    )
    parser.add_argument('image', type=Path, help='Path to page image')
    parser.add_argument('--model', type=str, default='yolov8m.pt',
                        help='Model path or name (default: yolov8m.pt, nano/small/large/xlarge available)')
    parser.add_argument('--conf', type=float, default=0.5, help='Confidence threshold (0–1)')
    parser.add_argument('--output', type=Path, default=None, help='Output directory')
    parser.add_argument('--no-viz', action='store_true', help='Skip visualization')
    
    args = parser.parse_args()
    
    if not args.image.exists():
        print(f"Error: {args.image} not found.", file=sys.stderr)
        sys.exit(1)
    
    output_dir = Path(args.output) if args.output else args.image.parent
    
    # Load model
    model = load_model(args.model)
    
    # Detect
    detections, image = detect_objects(args.image, model, args.conf)
    print(f"Detected {len(detections)} objects")
    
    # Save outputs
    image_name = args.image.stem
    report_path = output_dir / f"{image_name}_detections.json"
    save_report(detections, args.image, report_path)
    
    if not args.no_viz:
        viz_path = output_dir / f"{image_name}_detections_overlay.png"
        visualize_detections(image, detections, viz_path)
    
    # Summary
    print("\n" + "="*60)
    print(f"Page: {args.image.name}")
    print(f"  Total detections: {len(detections)}")
    class_counts = {}
    for det in detections:
        cls = det["class"]
        class_counts[cls] = class_counts.get(cls, 0) + 1
    for cls, count in class_counts.items():
        print(f"    {cls}: {count}")
    print("="*60)
    
    # Guidance
    if len(detections) == 0:
        print("\n⚠️  No detections found. This is expected with a pre-trained model on Physica Sacra.")
        print("   Next steps:")
        print("   1. Label ~100–200 Physica Sacra pages with bounding boxes (use CVAT or Roboflow)")
        print("   2. Train a custom YOLOv8 model: yolo detect train data=physica.yaml epochs=100")
        print("   3. Run this script with --model path/to/custom_model.pt")


if __name__ == '__main__':
    main()
