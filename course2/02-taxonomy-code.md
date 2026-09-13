# 02 — The Taxonomy in Code

*Part A — Setup and Schema* · Implements [`course/05`](../course/05-taxonomy.md)

---

## What we're building

`taxonomy.yaml` plus a loader that validates it, generates JSON schemas for the VLM, and
normalizes messy input values.

Everything else in the system derives from this file. Get it right and the rest follows;
get it wrong and you retag catalogs later.

```
              taxonomy.yaml
                    │
      ┌─────────────┼─────────────┬──────────────┐
      ▼             ▼             ▼              ▼
 JSON schema   head output   eval classes   normalization
  (Ch 5)        dims (Ch 6)    (Ch 7)         map (here)
```

---

## The file

```yaml
# taxonomy/taxonomy.yaml
version: "0.1.0"

categories: [tops, dresses, bottoms, outerwear, knitwear]

color_families:
  black:  { lab: [0, 0, 0] }
  white:  { lab: [100, 0, 0] }
  grey:   { lab: [54, 0, 0] }
  navy:   { lab: [26, 12, -34] }
  blue:   { lab: [47, -4, -42] }
  red:    { lab: [54, 73, 57] }
  pink:   { lab: [70, 45, 5] }
  green:  { lab: [52, -50, 30] }
  yellow: { lab: [92, -5, 90] }
  brown:  { lab: [37, 18, 26] }
  beige:  { lab: [82, 3, 14] }

attributes:
  neckline:
    applies_to: [tops, dresses, outerwear, knitwear]
    cardinality: one
    values:
      crew:
        display: "Crew Neck"
        definition: "Round neckline sitting at or near the base of the neck."
        synonyms: ["crew", "round neck", "crewneck", "round"]
      v_neck:
        display: "V-Neck"
        definition: "Neckline forming a V shape with a distinct point."
        boundary: "If the base is rounded rather than pointed, it is scoop."
        synonyms: ["v neck", "vneck", "v-neckline", "deep v"]
      scoop:
        display: "Scoop Neck"
        definition: "Wide, deep, U-shaped neckline."
        boundary: "Deeper and wider than crew; rounded base unlike v_neck."
        synonyms: ["scoop", "u neck", "scooped"]
      collared:
        display: "Collared"
        definition: "Has a folded or structured collar."
        synonyms: ["collar", "shirt collar", "polo"]
      turtleneck:
        display: "Turtleneck"
        definition: "High neckline covering all or most of the neck."
        synonyms: ["turtle neck", "roll neck", "mock neck", "high neck"]
      unknown:
        display: "Unknown"
        definition: "Neckline not visible or not determinable."

  sleeve_length:
    applies_to: [tops, dresses, outerwear, knitwear]
    cardinality: one
    values:
      sleeveless:
        display: "Sleeveless"
        definition: "No sleeve; shoulder or arm fully exposed."
        synonyms: ["no sleeve", "tank", "strappy"]
      short:
        display: "Short Sleeve"
        definition: "Sleeve ends between shoulder and elbow."
        synonyms: ["short", "ss", "half sleeve"]
      three_quarter:
        display: "3/4 Sleeve"
        definition: "Sleeve ends between elbow and wrist."
        boundary: "If the sleeve reaches the wrist bone, it is long."
        synonyms: ["3/4", "three quarter", "elbow length"]
      long:
        display: "Long Sleeve"
        definition: "Sleeve reaches the wrist or beyond."
        synonyms: ["long", "ls", "full sleeve"]
      unknown:
        display: "Unknown"
        definition: "Sleeve length not visible or not determinable."

  pattern:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: one
    values:
      solid:
        display: "Solid"
        definition: "Single uniform color, no print or woven pattern."
        synonyms: ["plain", "solid colour", "no pattern"]
      stripe:
        display: "Striped"
        definition: "Parallel bands of contrasting color."
        synonyms: ["striped", "stripes", "pinstripe"]
      check:
        display: "Check"
        definition: "Intersecting horizontal and vertical bands."
        synonyms: ["checked", "plaid", "gingham", "tartan"]
      floral:
        display: "Floral"
        definition: "Print depicting flowers or botanical motifs."
        synonyms: ["flower", "flowers", "botanical"]
      graphic:
        display: "Graphic"
        definition: "Text, logo, or illustrative print."
        synonyms: ["print", "logo", "slogan"]
      unknown:
        display: "Unknown"
        definition: "Pattern not visible or not determinable."

  fit:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: one
    values:
      slim:
        display: "Slim"
        definition: "Follows the body closely with minimal ease."
        boundary: "If fabric drapes away from the torso at the waist, not slim."
        synonyms: ["fitted", "slim fit", "skinny", "bodycon"]
      regular:
        display: "Regular"
        definition: "Standard ease; skims the body without clinging or draping."
        synonyms: ["classic", "standard", "straight"]
      relaxed:
        display: "Relaxed"
        definition: "Generous ease; drapes away from the body."
        synonyms: ["loose", "easy", "boxy"]
      oversized:
        display: "Oversized"
        definition: "Deliberately much larger than body; dropped shoulders."
        synonyms: ["oversize", "baggy"]
      unknown:
        display: "Unknown"
        definition: "Fit not visible or not determinable."

  detailing:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: many
    max_values: 3
    values:
      pockets:     { display: "Pockets",     definition: "Visible functional or decorative pockets." }
      ruffles:     { display: "Ruffles",     definition: "Gathered fabric frills." }
      pleats:      { display: "Pleats",      definition: "Pressed or stitched folds." }
      embroidery:  { display: "Embroidery",  definition: "Decorative stitching." }
      buttons:     { display: "Buttons",     definition: "Visible button closure or detail." }
```

Five attributes, coarse values, `unknown` everywhere. Small enough to hand-label 200 images
against in a day — which is Chapter 7's requirement.

---

## The loader

```python
# src/taxonomy.py
from __future__ import annotations
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
import yaml

from config import TAXONOMY


@dataclass
class Attribute:
    name: str
    applies_to: list[str]
    cardinality: str                     # "one" | "many"
    values: dict[str, dict]
    max_values: int = 1

    @property
    def value_names(self) -> list[str]:
        return list(self.values.keys())

    @property
    def known_values(self) -> list[str]:
        """Values excluding 'unknown' — used for zero-shot prompts."""
        return [v for v in self.values if v != "unknown"]

    def index_of(self, value: str) -> int:
        return self.value_names.index(value)

    def display(self, value: str) -> str:
        return self.values[value].get("display", value)


@dataclass
class Taxonomy:
    version: str
    categories: list[str]
    attributes: dict[str, Attribute]
    color_families: dict[str, dict] = field(default_factory=dict)
    _synonyms: dict[str, dict[str, str]] = field(default_factory=dict, repr=False)

    # ---------- loading ----------

    @classmethod
    def load(cls, path: Path | str = TAXONOMY) -> "Taxonomy":
        raw = yaml.safe_load(Path(path).read_text())

        attributes = {}
        for name, spec in raw["attributes"].items():
            attributes[name] = Attribute(
                name=name,
                applies_to=spec["applies_to"],
                cardinality=spec["cardinality"],
                values=spec["values"],
                max_values=spec.get("max_values", 1),
            )

        tax = cls(
            version=raw["version"],
            categories=raw["categories"],
            attributes=attributes,
            color_families=raw.get("color_families", {}),
        )
        tax._build_synonyms()
        tax.validate()
        return tax

    def _build_synonyms(self) -> None:
        """attribute -> {lowercased synonym: canonical value}"""
        for name, attr in self.attributes.items():
            table: dict[str, str] = {}
            for value, spec in attr.values.items():
                table[value.lower()] = value
                table[attr.display(value).lower()] = value
                for syn in spec.get("synonyms", []):
                    table[syn.lower().strip()] = value
            self._synonyms[name] = table

    # ---------- validation ----------

    def validate(self) -> None:
        errors: list[str] = []

        for name, attr in self.attributes.items():
            for cat in attr.applies_to:
                if cat not in self.categories:
                    errors.append(f"{name}: unknown category {cat!r}")

            if attr.cardinality not in ("one", "many"):
                errors.append(f"{name}: cardinality must be 'one' or 'many'")

            if attr.cardinality == "one" and "unknown" not in attr.values:
                errors.append(f"{name}: single-valued attributes need an 'unknown' value")

            if attr.cardinality == "many" and attr.max_values < 1:
                errors.append(f"{name}: max_values must be >= 1")

            for value, spec in attr.values.items():
                if "definition" not in spec:
                    errors.append(f"{name}.{value}: missing definition")

            # a synonym must not map to two different values
            seen: dict[str, str] = {}
            for value, spec in attr.values.items():
                for syn in spec.get("synonyms", []):
                    s = syn.lower().strip()
                    if s in seen and seen[s] != value:
                        errors.append(
                            f"{name}: synonym {syn!r} maps to both "
                            f"{seen[s]!r} and {value!r}")
                    seen[s] = value

        if errors:
            raise ValueError("Invalid taxonomy:\n  " + "\n  ".join(errors))

    # ---------- queries ----------

    def attributes_for(self, category: str) -> dict[str, Attribute]:
        if category not in self.categories:
            raise ValueError(f"unknown category {category!r}")
        return {n: a for n, a in self.attributes.items() if category in a.applies_to}

    def normalize(self, attribute: str, raw_value: str) -> str | None:
        """Map a messy incoming value onto a canonical id. None if unmappable."""
        if attribute not in self._synonyms:
            return None
        key = str(raw_value).lower().strip().replace("-", " ").replace("_", " ")
        table = self._synonyms[attribute]
        if key in table:
            return table[key]
        # try again without spaces: "v neck" -> "vneck"
        squashed = key.replace(" ", "")
        for syn, value in table.items():
            if syn.replace(" ", "").replace("-", "").replace("_", "") == squashed:
                return value
        return None

    # ---------- schema generation ----------

    def json_schema(self, category: str) -> dict[str, Any]:
        """JSON schema for the VLM tool call, for one category."""
        props: dict[str, Any] = {}
        for name, attr in self.attributes_for(category).items():
            if attr.cardinality == "one":
                props[name] = {
                    "type": "string",
                    "enum": attr.value_names,
                    "description": self._value_help(attr),
                }
            else:
                props[name] = {
                    "type": "array",
                    "items": {"type": "string", "enum": attr.value_names},
                    "maxItems": attr.max_values,
                    "description": self._value_help(attr),
                }
        return {"type": "object", "properties": props, "required": list(props)}

    @staticmethod
    def _value_help(attr: Attribute) -> str:
        parts = []
        for value, spec in attr.values.items():
            line = f"{value}: {spec['definition']}"
            if "boundary" in spec:
                line += f" ({spec['boundary']})"
            parts.append(line)
        return " | ".join(parts)


if __name__ == "__main__":
    t = Taxonomy.load()
    print(f"taxonomy v{t.version}")
    print(f"categories: {', '.join(t.categories)}")
    for name, attr in t.attributes.items():
        kind = "multi" if attr.cardinality == "many" else "single"
        print(f"  {name:16s} {kind:6s} {len(attr.values)} values "
              f"-> {', '.join(attr.applies_to)}")
```

---

## Run it

```bash
uv run python src/taxonomy.py
```

```
taxonomy v0.1.0
categories: tops, dresses, bottoms, outerwear, knitwear
  neckline         single 6 values -> tops, dresses, outerwear, knitwear
  sleeve_length    single 5 values -> tops, dresses, outerwear, knitwear
  pattern          single 6 values -> tops, dresses, bottoms, outerwear, knitwear
  fit              single 5 values -> tops, dresses, bottoms, outerwear, knitwear
  detailing        multi  5 values -> tops, dresses, bottoms, outerwear, knitwear
```

---

## Verify

```python
# tests/test_taxonomy.py
import pytest
from src.taxonomy import Taxonomy

t = Taxonomy.load()

def test_normalization():
    for messy in ["V-Neck", "v neck", "vneck", "  DEEP V  ", "v_neck"]:
        assert t.normalize("neckline", messy) == "v_neck", messy

def test_unmappable_returns_none():
    assert t.normalize("neckline", "banana") is None

def test_category_scoping():
    assert "neckline" in t.attributes_for("tops")
    assert "neckline" not in t.attributes_for("bottoms")     # trousers have no neckline

def test_schema_enums_match_taxonomy():
    schema = t.json_schema("tops")
    assert schema["properties"]["neckline"]["enum"] == t.attributes["neckline"].value_names

def test_multi_valued_is_array_with_cap():
    schema = t.json_schema("tops")
    d = schema["properties"]["detailing"]
    assert d["type"] == "array"
    assert d["maxItems"] == 3

def test_every_single_valued_attribute_has_unknown():
    for attr in t.attributes.values():
        if attr.cardinality == "one":
            assert "unknown" in attr.values, attr.name
```

```bash
uv run pytest tests/ -v
```

All six must pass. `test_category_scoping` is the one that catches the most damaging class of
bug — asking a model about the neckline of trousers produces confident nonsense that then
poisons everything downstream.

---

## The normalization math

Normalization is a lookup after canonicalization. The canonicalization is what makes the
lookup work:

```
input:        "  V-Neck  "
  strip    →  "V-Neck"
  lower    →  "v-neck"
  dashes   →  "v neck"
  underscr →  "v neck"
                  │
                  ▼
          synonym table lookup
                  │
                  ▼
              "v_neck"  ✓
```

If the direct lookup misses, the fallback squashes all separators and retries:

```
"vneck"  →  squash  →  "vneck"
                          │
  table entry "v neck"  →  "vneck"   match ✓
```

This two-stage approach handles the realistic mess — spacing, casing, hyphens, and
run-together spellings — without needing to enumerate every variant.

---

## What breaks here

**`ValueError: Invalid taxonomy`** — read the list; each line names the attribute and the
problem. The usual cause is a missing `definition`.

**A synonym maps to two values** — the validator catches this. Decide which value owns it.
This genuinely happens as taxonomies grow: "mock neck" could be `turtleneck` or its own
value.

**`normalize` returns `None` for something obvious** — add it to `synonyms`. Log every
unmappable value you see in real customer data; the log is a to-do list for the taxonomy.

**Schema too large for the VLM** — if you grow to 20 attributes with long definitions, the
description strings dominate. Move definitions from the schema into the prompt text
([Chapter 5](05-labeler.md)).

---

## Check yourself

1. Why does `attributes_for("bottoms")` exclude `neckline`, and what breaks if it doesn't?
2. Trace `normalize("neckline", "VNECK")` through both lookup stages.
3. Why must every single-valued attribute have an `unknown` value?
4. What does `json_schema` guarantee about the VLM's output?
5. Why is the synonym-collision check worth having?

---

Previous: [01 — Project Setup](01-setup.md) · Next: [03 — Loading and Preparing Images](03-images.md)
