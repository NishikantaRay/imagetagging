# Taxonomy, fields and prompts

The taxonomy is the contract between the model and the catalog. Every value
the API returns is an id from an enum, so output lines up with existing
catalog data instead of adding yet another spelling of "V-neck" (§2.1, §2.2).

Source of truth: [api/src/taxonomy.ts](../api/src/taxonomy.ts), version
**`apparel-v1.4.2`** (`TAXONOMY_VERSION`). Every response carries this version.

## Built-in attributes

| Id | Label | Cardinality | Values |
|---|---|---|---|
| `silhouette` | Silhouette / fit | single | `slim` `regular` `relaxed` `oversized` `bodycon` `a_line` |
| `neckline` | Neckline | single | `crew` `v_neck` `scoop` `boat` `halter` `turtleneck` `square` `collared` |
| `sleeve_length` | Sleeve length | single | `sleeveless` `cap` `short` `elbow` `three_quarter` `long` |
| `sleeve_style` | Sleeve style | single | `set_in` `puff` `bishop` `raglan` `bell` `dolman` |
| `length` | Length | single | `cropped` `hip` `tunic` `mini` `midi` `maxi` |
| `pattern` | Pattern | single | `solid` `stripe` `check` `floral` `polka_dot` `animal` `geometric` `tie_dye` `colorblock` |
| `material` | Material appearance | single | `denim` `knit` `leather_look` `satin` `lace` `corduroy` `fleece` `mesh` `woven` |
| `closure` | Closure | single | `pullover` `button` `zip` `wrap` `tie` `snap` |
| `occasion` | Occasion | single | `casual` `workwear` `formal` `athleisure` `loungewear` `party` `outerwear` |
| `detailing` | Detailing | multi, cap 3 | `pockets` `ruffles` `pleats` `embroidery` `sequins` `distressing` `cutouts` |
| `color` | Colour | single | `black` `white` `grey` `beige` `brown` `red` `pink` `orange` `yellow` `green` `teal` `blue` `navy` `purple` |

Display names come from `displayOf()`, which title-cases the id and fixes a few
cases by hand (`v_neck` → `V-Neck`, `a_line` → `A-Line`, `three_quarter` →
`Three-Quarter`, `tie_dye` → `Tie-Dye`, `leather_look` → `Leather-Look`,
`set_in` → `Set-In`).

## Garment categories and applicability

The model assigns each detected garment one of seven categories. An attribute
is only requested and only kept when it applies to that category. The API
never returns a neckline for trousers.

| Attribute | shirt | dress | jacket | trousers | skirt | shoes | bag |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| color | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| neckline | ✓ | ✓ | ✓ | | | | |
| silhouette | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| length | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| sleeve_length | ✓ | ✓ | ✓ | | | | |
| sleeve_style | ✓ | ✓ | | | | | |
| pattern | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| material | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| closure | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| detailing | ✓ | ✓ | ✓ | ✓ | ✓ | | ✓ |
| occasion | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

This matrix only defines the **defaults**. Once a user edits their fields,
each field's own `categories` list decides applicability (an empty list means
all categories).

## Thresholds

`classify()` routes each value by the per-attribute thresholds in
`THRESHOLDS`:

| Attribute | `auto_accept` at ≥ | `abstain` below |
|---|---|---|
| color | 0.85 | 0.50 |
| pattern | 0.86 | 0.55 |
| sleeve_length | 0.86 | 0.55 |
| detailing | 0.90 | 0.60 |
| silhouette | 0.92 | 0.62 |
| occasion | 0.92 | 0.62 |
| *everything else, including custom fields* | 0.88 | 0.55 |

Values in between are `needs_review`. The spread follows the spec: "high-signal"
attributes (colour, pattern, sleeve length) get lower bars, and judgement calls
(fit, occasion) get higher ones.

Thresholds are server-wide constants for now. The spec's per-customer threshold
configuration (§2.5) is not built.

## Per-user fields

A signed-in user can reshape what gets extracted. Runs made with their session
or API key use their saved field set. Anonymous runs always use the defaults.

```ts
interface FieldDef {
  id: string;                 // slug: ^[a-z][a-z0-9_]{1,39}$
  label: string;              // shown in UIs
  enabled: boolean;           // false = kept but not extracted
  cardinality: 'single' | 'multi';
  cap?: number;               // multi only; default 3
  values: string[];           // the enum, each a slug
  categories: GarmentCategory[]; // [] = applies to all categories
  custom: boolean;            // false for built-ins
}
```

A custom field is enforced exactly like a built-in one. `buildSchema()` turns
every enabled field into an `enum` in the JSON Schema, and `normalize()` drops
any value outside it. A custom field cannot bring back free-text output.

### Validation rules

`PUT /v1/schema` rejects the whole payload (`400`) if any of these fail:

- `fields` is an array of 1–40 entries
- every `id` matches `^[a-z][a-z0-9_]{1,39}$` and is unique
- every `label` is non-empty
- `cardinality` is `single` or `multi`
- 2–60 `values`, each a slug of the same shape, with no duplicates
- `categories` holds only known categories

Not validated: `cap` (it defaults to 3 only when omitted, so a `cap` of `0`
or a negative number makes the field useless) and `enabled`/`custom`, which
are used as sent.

### Changing fields after a run

The merge looks up definitions by id and silently skips a field that no longer
exists. Removing a field therefore never breaks re-reading older results, but
those attributes will not appear in new runs.

### Ready-made templates (console)

The console's field editor ([web/src/lib/fieldTemplates.ts](../web/src/lib/fieldTemplates.ts))
offers one-click templates for fields catalogs often need:
`fabric_weight`, `season` (multi, cap 2), `fit_block`, `sustainability`
(multi, cap 3), `care` (multi, cap 2), `neckline_depth`, `heel_height`,
`waist_rise`.

## Custom prompt

`prompt` replaces the **instructions** part of the system prompt (up to 8000
characters). The API always appends the vocabulary after it:

```
<your prompt, or DEFAULT_PROMPT>

Taxonomy version apparel-v1.4.2.

Applicable fields per garment category:
shirt: color, neckline, …
…

Allowed values:
neckline (single): crew, v_neck, …
…
```

Because the JSON Schema is still built from the fields, a prompt edit changes
*how* the model judges but can never widen *what* it may return. Keep these
points from the default prompt unless you have a reason to drop them:

- omit an attribute rather than guess
- use low confidence when the view does not show the attribute
- mark size charts, packaging, swatches and multi-product scenes as `usable: false`

Set `prompt` to `null` (or reset the schema) to go back to `DEFAULT_PROMPT`
([api/src/providers/prompt.ts](../api/src/providers/prompt.ts)).

## Changing the built-in taxonomy

1. Edit `TAXONOMY`, `GARMENT_ATTRIBUTES` and, if needed, `THRESHOLDS` in
   [api/src/taxonomy.ts](../api/src/taxonomy.ts).
2. Bump `TAXONOMY_VERSION`, so results produced before and after the change
   can be told apart (§2.2).
3. Update the duplicated copies:
   - [web/src/lib/taxonomy.ts](../web/src/lib/taxonomy.ts) and
     [web/src/lib/defaultFields.ts](../web/src/lib/defaultFields.ts), which the
     in-browser Demo mode uses
   - `GarmentCategory` in [sdk/src/types.ts](../sdk/src/types.ts) if you add
     or remove categories
   - `FAMILY_HEX` in [web/src/lib/apiClient.ts](../web/src/lib/apiClient.ts)
     if you change colour families
4. Existing users' saved schemas in `.data/schemas.json` are **not migrated**.
   They keep their old field list until they reset or edit it.
