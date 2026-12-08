"""Convert the review form's CSV export into data/reviews.json.

Only rows where the student gave consent and the teacher marked them as
approved are published. Labels from the form are mapped to the keys defined
in data/catalog.json, so the page and the form share one vocabulary.

Form setup (the live form is short on purpose, so more students answer it):
"Nombre" (short answer), "Tema que vimos juntos" (checkboxes, one or more
topics), "Nota que le das a las clases" (1-5 rating), "Tu reseña" (paragraph)
and "Acepto que se publique mi reseña en web" (a single checkbox whose only
option is "Sí, acepto"). Topic options may use the catalog label or one of its
"aliases". Optional extra questions are still read if added later: "País",
"Nivel", "¿Qué destacarías?", "¿Hace cuánto tomás clases?" and one linear-scale
question per sub-rating ("Claridad", "Paciencia"...), not a grid (grids export
as "Question [Option]" columns).

Usage:
    python3 scripts/import_reviews.py respuestas.csv
    python3 scripts/import_reviews.py respuestas.csv --out data/reviews.json
"""

import argparse
import csv
import hashlib
import json
import sys
from datetime import datetime
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = PROJECT_ROOT / "data" / "catalog.json"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "reviews.json"

# Column titles: must match the questions of the Google Form exactly
COLUMN_TIMESTAMP = "Marca temporal"
COLUMN_NAME = "Nombre"
COLUMN_COUNTRY = "País"
COLUMN_SUBJECT = "Tema que vimos juntos"
COLUMN_LEVEL = "Nivel"
COLUMN_RATING = "Nota que le das a las clases"
COLUMN_TAGS = "¿Qué destacarías?"
COLUMN_TEXT = "Tu reseña"
COLUMN_DURATION = "¿Hace cuánto tomás clases?"
COLUMN_CONSENT = "Acepto que se publique mi reseña en web"
# Columns the teacher adds by hand in the responses sheet
COLUMN_APPROVED = "Aprobada"
COLUMN_REPLY = "Respuesta"

APPROVED_VALUES = {"si", "sí", "x", "ok"}
CONSENT_VALUES = {"sí, acepto", "si, acepto"}
REVIEW_ID_LENGTH = 10
REQUIRED_COLUMNS = (
    COLUMN_TIMESTAMP,
    COLUMN_NAME,
    COLUMN_SUBJECT,
    COLUMN_RATING,
    COLUMN_TEXT,
    COLUMN_CONSENT,
    COLUMN_APPROVED,
)
# Google Forms joins the ticked options of a checkbox question with ", ".
# Form options must therefore never contain ", " themselves.
CHECKBOX_SEPARATOR = ", "
MIN_RATING = 1
MAX_RATING = 5
TIMESTAMP_FORMATS = ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d")


class ReviewError(ValueError):
    """A row that cannot be published as it is."""


def load_catalog(path: Path) -> dict:
    """Read the shared vocabulary (subjects, levels, tags, sub-ratings)."""
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def build_label_map(entries: list[dict]) -> dict[str, str]:
    """Map lowercase labels, and any aliases used by the form, to catalog keys."""
    label_map = {}
    for entry in entries:
        for label in (entry["label"], *entry.get("aliases", [])):
            label_map[label.strip().lower()] = entry["key"]
    return label_map


def parse_rating(raw_value: str, column: str) -> int:
    """Parse a 1-5 score.

    Args:
        raw_value: Cell value from the CSV.
        column: Column name, used in the error message.

    Returns:
        The score as an integer.

    Raises:
        ReviewError: If the value is not an integer between 1 and 5.
    """
    try:
        rating = int(raw_value.strip())
    except ValueError as error:
        raise ReviewError(f"'{column}' no es un número: {raw_value!r}") from error
    if not MIN_RATING <= rating <= MAX_RATING:
        raise ReviewError(f"'{column}' fuera de rango ({MIN_RATING}-{MAX_RATING}): {rating}")
    return rating


def parse_date(raw_value: str) -> str:
    """Convert a Google Forms timestamp into an ISO date (YYYY-MM-DD).

    Raises:
        ReviewError: If the timestamp matches none of TIMESTAMP_FORMATS.
    """
    value = raw_value.strip()
    for date_format in TIMESTAMP_FORMATS:
        try:
            return datetime.strptime(value, date_format).date().isoformat()
        except ValueError:
            continue
    raise ReviewError(f"fecha con formato desconocido: {value!r}")


def map_label(raw_value: str, label_map: dict[str, str], column: str) -> str:
    """Translate a form label into its catalog key.

    Raises:
        ReviewError: If the label is not defined in catalog.json.
    """
    key = label_map.get(raw_value.strip().lower())
    if key is None:
        raise ReviewError(f"'{column}' tiene un valor que no está en catalog.json: {raw_value!r}")
    return key


def map_checkbox_labels(raw_value: str, label_map: dict[str, str], column: str) -> list[str]:
    """Translate the ticked options of a checkbox question into catalog keys.

    Raises:
        ReviewError: If any option is not defined in catalog.json.
    """
    keys = [map_label(option, label_map, column) for option in raw_value.split(CHECKBOX_SEPARATOR)]
    return list(dict.fromkeys(keys))  # drop duplicates, keep order


def is_approved(row: dict[str, str]) -> bool:
    """A row is published only with the student's consent and the teacher's approval."""
    approved = (row.get(COLUMN_APPROVED) or "").strip().lower() in APPROVED_VALUES
    consented = (row.get(COLUMN_CONSENT) or "").strip().lower() in CONSENT_VALUES
    return approved and consented


def required(row: dict[str, str], column: str) -> str:
    """Return a mandatory cell value.

    Raises:
        ReviewError: If the cell is missing or empty.
    """
    value = (row.get(column) or "").strip()
    if not value:
        raise ReviewError(f"falta '{column}'")
    return value


def row_to_review(row: dict[str, str], catalog: dict) -> dict:
    """Turn one approved CSV row into a review object for the page."""
    name = required(row, COLUMN_NAME)
    timestamp = required(row, COLUMN_TIMESTAMP)

    review = {
        "id": hashlib.sha1(f"{timestamp}|{name}".encode()).hexdigest()[:REVIEW_ID_LENGTH],
        "name": name,
        "date": parse_date(timestamp),
        "rating": parse_rating(required(row, COLUMN_RATING), COLUMN_RATING),
        "text": required(row, COLUMN_TEXT),
        "subjects": map_checkbox_labels(
            required(row, COLUMN_SUBJECT), build_label_map(catalog["subjects"]), COLUMN_SUBJECT
        ),
    }

    level = (row.get(COLUMN_LEVEL) or "").strip()
    if level:
        review["level"] = map_label(level, build_label_map(catalog["levels"]), COLUMN_LEVEL)

    subratings = {}
    for entry in catalog["subratings"]:
        raw_value = (row.get(entry["label"]) or "").strip()
        if raw_value:
            subratings[entry["key"]] = parse_rating(raw_value, entry["label"])
    if subratings:
        review["subratings"] = subratings

    raw_tags = (row.get(COLUMN_TAGS) or "").strip()
    if raw_tags:
        tag_map = build_label_map(catalog["tags"])
        review["tags"] = map_checkbox_labels(raw_tags, tag_map, COLUMN_TAGS)

    optional_fields = {"country": COLUMN_COUNTRY, "duration": COLUMN_DURATION, "reply": COLUMN_REPLY}
    for field, column in optional_fields.items():
        value = (row.get(column) or "").strip()
        if value:
            review[field] = value

    return review


def import_reviews(csv_path: Path, catalog: dict) -> tuple[list[dict], list[str]]:
    """Return the publishable reviews and the errors found, one per bad row."""
    reviews: list[dict] = []
    errors: list[str] = []

    with csv_path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        missing_columns = [column for column in REQUIRED_COLUMNS if column not in (reader.fieldnames or [])]
        if missing_columns:
            # Without these columns every row would be skipped and the published reviews wiped
            errors.append(f"faltan columnas en el CSV: {', '.join(missing_columns)}")
            return reviews, errors
        for line_number, row in enumerate(reader, start=2):
            if not is_approved(row):
                continue
            try:
                reviews.append(row_to_review(row, catalog))
            except ReviewError as error:
                errors.append(f"fila {line_number}: {error}")

    reviews.sort(key=lambda review: review["date"], reverse=True)
    return reviews, errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Importa las reseñas aprobadas del CSV del formulario.")
    parser.add_argument("csv_path", type=Path, help="CSV exportado de la planilla de respuestas")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT_PATH, help="archivo JSON de salida")
    args = parser.parse_args()

    if not args.csv_path.is_file():
        print(f"No existe el archivo: {args.csv_path}", file=sys.stderr)
        return 1

    catalog = load_catalog(CATALOG_PATH)
    reviews, errors = import_reviews(args.csv_path, catalog)

    if errors:
        # Nothing is written until every approved row is valid
        print("Hay reseñas aprobadas con errores, no se escribió nada:", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1

    args.out.write_text(json.dumps(reviews, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    noun = "reseña publicada" if len(reviews) == 1 else "reseñas publicadas"
    print(f"{len(reviews)} {noun} en {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
