import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  GARMENT_ATTRIBUTES, GARMENT_CATEGORIES, TAXONOMY,
  type AttributeId, type GarmentCategory,
} from './taxonomy.js';

const PATH = process.env.SCHEMA_PATH ?? '.data/schemas.json';

/** A field the model is asked to extract. Built-ins mirror the shipped
 *  taxonomy; custom ones are authored by the user. Values are always an
 *  enum, so "no free-text invention" still holds for custom fields. */
export interface FieldDef {
  id: string;
  label: string;
  /** false hides the field from extraction without deleting it. */
  enabled: boolean;
  cardinality: 'single' | 'multi';
  cap?: number;
  values: string[];
  /** Which garment categories it applies to; empty means all. */
  categories: GarmentCategory[];
  custom: boolean;
}

export interface UserSchema {
  userId: string;
  fields: FieldDef[];
  /** Overrides the default system instructions when set. */
  prompt: string | null;
  updated_at: string;
}

interface SchemaFile { version: 1; schemas: UserSchema[] }

function load(): SchemaFile {
  if (!existsSync(PATH)) return { version: 1, schemas: [] };
  try {
    return JSON.parse(readFileSync(PATH, 'utf8')) as SchemaFile;
  } catch {
    return { version: 1, schemas: [] };
  }
}

function persist(file: SchemaFile): void {
  mkdirSync(dirname(PATH), { recursive: true });
  writeFileSync(PATH, JSON.stringify(file, null, 2), { mode: 0o600 });
}

/** The shipped taxonomy, expressed as editable fields. */
export function defaultFields(): FieldDef[] {
  return (Object.keys(TAXONOMY) as AttributeId[]).map((id) => {
    const def = TAXONOMY[id];
    const categories = GARMENT_CATEGORIES.filter((c) =>
      (GARMENT_ATTRIBUTES[c] as readonly string[]).includes(id));
    return {
      id,
      label: def.label,
      enabled: true,
      cardinality: def.cardinality,
      ...(def.cap ? { cap: def.cap } : {}),
      values: [...def.values],
      categories,
      custom: false,
    };
  });
}

export function getSchema(userId: string): UserSchema {
  const found = load().schemas.find((s) => s.userId === userId);
  return found ?? {
    userId, fields: defaultFields(), prompt: null,
    updated_at: new Date().toISOString(),
  };
}

const SLUG = /^[a-z][a-z0-9_]{1,39}$/;

/** Reject anything that would produce an invalid JSON schema downstream. */
export function validateFields(fields: unknown): string | null {
  if (!Array.isArray(fields)) return 'fields must be an array.';
  if (fields.length === 0) return 'Keep at least one field enabled.';
  if (fields.length > 40) return 'That is more than 40 fields; trim a few.';

  const seen = new Set<string>();
  for (const f of fields as FieldDef[]) {
    if (!f || typeof f.id !== 'string' || !SLUG.test(f.id)) {
      return `Field id "${String(f?.id)}" must be lowercase letters, digits or underscores.`;
    }
    if (seen.has(f.id)) return `Duplicate field id "${f.id}".`;
    seen.add(f.id);
    if (typeof f.label !== 'string' || !f.label.trim()) return `Field "${f.id}" needs a label.`;
    if (f.cardinality !== 'single' && f.cardinality !== 'multi') {
      return `Field "${f.id}" must be single or multi valued.`;
    }
    if (!Array.isArray(f.values) || f.values.length < 2) {
      return `Field "${f.label}" needs at least two allowed values.`;
    }
    if (f.values.length > 60) return `Field "${f.label}" has more than 60 values.`;
    if (f.values.some((v) => typeof v !== 'string' || !SLUG.test(v))) {
      return `Values for "${f.label}" must be lowercase ids, e.g. "mid_weight".`;
    }
    if (new Set(f.values).size !== f.values.length) {
      return `Field "${f.label}" has duplicate values.`;
    }
    if (!Array.isArray(f.categories)
      || f.categories.some((c) => !GARMENT_CATEGORIES.includes(c))) {
      return `Field "${f.label}" refers to an unknown garment category.`;
    }
  }
  return null;
}

export function saveSchema(
  userId: string, fields: FieldDef[], prompt: string | null,
): UserSchema {
  const file = load();
  const next: UserSchema = {
    userId, fields, prompt: prompt?.trim() ? prompt.trim() : null,
    updated_at: new Date().toISOString(),
  };
  file.schemas = file.schemas.filter((s) => s.userId !== userId);
  file.schemas.push(next);
  persist(file);
  return next;
}

export function resetSchema(userId: string): UserSchema {
  const file = load();
  file.schemas = file.schemas.filter((s) => s.userId !== userId);
  persist(file);
  return getSchema(userId);
}
