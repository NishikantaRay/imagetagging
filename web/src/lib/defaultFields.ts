import { GARMENTS } from './garments';
import { TAXONOMY } from './taxonomy';
import type { FieldDef } from './apiClient';
import type { AttributeId } from './types';
import type { GarmentCategory } from './garments';

/** The shipped taxonomy as editable fields, for signed-out users who have no
 *  server-side schema yet. Mirrors the server's defaults. */
export function DEFAULT_FIELDS(): FieldDef[] {
  const cats = Object.keys(GARMENTS) as GarmentCategory[];
  const fields = (Object.keys(TAXONOMY) as AttributeId[]).map((id) => {
    const def = TAXONOMY[id];
    return {
      id,
      label: def.label,
      enabled: true,
      cardinality: def.card,
      ...(def.card === 'multi' ? { cap: def.cap } : {}),
      values: def.values.map((v) => v.value),
      categories: cats.filter((c) => (GARMENTS[c].attributes as readonly string[]).includes(id)),
      custom: false,
    } satisfies FieldDef;
  });
  // Colour is measured from pixels rather than chosen from a list, but it is
  // still a field users can switch off.
  return [
    { id: 'color', label: 'Colour', enabled: true, cardinality: 'single',
      values: ['black','white','grey','beige','brown','red','pink','orange',
               'yellow','green','teal','blue','navy','purple'],
      categories: [], custom: false },
    ...fields,
  ];
}
