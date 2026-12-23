---
icon: lucide/upload-cloud
description: How an admin registers a base model into fAIr from a STAC item.
---

# Registering a base model

Registration adds a base model (see [Models](../overview/models.md)) to fAIr: it validates a STAC item, publishes it to the `base-models` collection, and makes the model available for training and prediction.

Registration is **admin only** and runs asynchronously. Models are contributed to the [fAIr-models repository](https://github.com/hotosm/fAIr-models) (see [Contributing a model](../overview/models.md#contributing-a-model)); once the pull request is merged, an admin can trigger registration.

## What you need

- An admin account (`is_staff = true`).
- A STAC item that describes the model, either inline JSON or a public URL that
  returns the JSON.
- Optionally, a `category` slug that already exists in `/api/v1/categories/`
  (for example `buildings`); it defaults to `other`.

## The STAC item

The item must be a valid MLM (Machine Learning Model) STAC item. At minimum it
needs `properties["mlm:name"]`, which becomes the model id in the catalog, and a
`source-code` asset with an `mlm:entrypoint` (see
[What registration does](#what-registration-does)). In
practice a base model item also carries the MLM fields (framework, architecture,
tasks, input/output, hyperparameters) and the `fair:*` fields fAIr uses (compute
requests, preview info, metrics spec).

Two rules to keep in mind:

- Fill `keywords` with task, feature and geometry terms (for example
  `building`, `semantic-segmentation`, `polygon`). A dataset trains on the model
  only when it shares at least one exact keyword with it. Leave the category
  slug out; registration writes it as the `fair:category` property.
- Model weight assets (`model`, `checkpoint`) should point to a location the
  platform can read. Registration mirrors them into the artifact store under a
  versioned path and publishes the mirrored hrefs.

A complete reference item lives in the fAIr-models repository, for example
`models/dinov3s_buildings/stac-item.json`.

## Register

Send exactly one of `stac_item` (inline JSON) or `stac_item_url` (a link fetched
once at request time). `category` is optional and defaults to `other`.
`inference_endpoint` is optional; when given it is written as the
`mlm:inference-endpoint` asset. The Django admin "Add base model" form takes the same
fields.

By URL:

```bash
curl -X POST https://<host>/api/v1/base-models/ \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "stac_item_url": "https://<host>/collections/base-models/items/<id>",
    "category": "buildings",
    "inference_endpoint": "https://<id>.predict.<host>/predict"
  }'
```

Inline instead of a URL:

```bash
curl -X POST https://<host>/api/v1/base-models/ \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{"stac_item": { ...full STAC item JSON... }, "category": "buildings"}'
```

The response is `202 Accepted` with the DB record and `status: "registering"`.

For a release, first pin a local copy of the item:

```bash
fair basemodel pin item.json
```

Submit that exact file as inline `stac_item` in staging and, after testing, in
production. Do not fetch or pin it again between environments: mutable tags may
have moved.

## What registration does

- Writes the chosen category onto the item as `fair:category`.
- Pins the `mlm:training` and `mlm:inference` image tags to digests.
- Rejects the item (400) unless `mlm:entrypoint` is either:
    - `models.<model>.pipeline:<function>`, bundled in the backend image. A new model
      of this kind needs a `fair-py-ops` release, then a backend release.
    - `<module>:predict`, for a model without `mlm:training`. The module ships in the
      model's own images; map requests also need a `batch-inference` asset.
- Adds the `mlm:inference-endpoint` asset when `inference_endpoint` is supplied.
- Mirrors downloadable model assets into a version-specific artifact path.
- Applies the model's Knative service. With `FAIR_KNATIVE_TAG=staging`, the new
  revision is served at `https://staging-<model>.predict.<domain>` and the live
  route is unchanged. Without it, the live route moves after the new revision's
  `/health` readiness probe succeeds.
- Publishes the item to the `base-models` collection off-request, where the
  version metadata lives.
- On success sets the DB row `status` to `active` and records `stac_item_id`.
  On failure sets `status` to `failed` and records the error.

The request does not block on publishing. Poll the record until it settles.

A `reconcile_knative` CronJob re-applies services for all active base models.
Releasing services whose model left STAC (`--prune`) stays off until STAC item
listing handles every result page.

## Verify

Poll the record:

```bash
curl -s "https://<host>/api/v1/base-models/<id>/" \
  -H "Authorization: Bearer <admin-token>" | jq '{name, status, category, stac_item_id, error}'
```

Fetch the full model with the STAC item inlined:

```bash
curl -s "https://<host>/api/v1/base-models/<id>/?expand=stac" | jq '.stac.properties["fair:category"], .stac.assets'
```

Read the published STAC item directly:

```bash
curl -s "https://<stac-host>/collections/base-models/items/<mlm:name>" | jq '.properties, .assets'
```

## Re-registering

The "Re-register selected from STAC" admin action re-publishes an already-published
model from its STAC item. A model that never published (no `stac_item_id`) is
registered again through `POST /base-models/` or the Django admin add form. Every registration writes the row's `is_pinned` to
the new item's `fair:pinned`. Registering from the fAIr-models item replaces the title,
description and `fair:preview` set since the last registration.

## Optional: feature the model (pin)

Pinning marks a model as featured and can attach a sample imagery layer and a
preview location.

```bash
curl -X PATCH https://<host>/api/v1/base-models/<id>/pin/ \
  -H "Authorization: Bearer <admin-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "is_pinned": true,
    "preview_imagery": "https://tiles.example/{z}/{x}/{y}.png",
    "preview_location": {"type": "Point", "coordinates": [<lon>, <lat>]}
  }'
```

This flips `is_pinned` in the database and, for a published model, writes
`fair:pinned` to the STAC item. `preview_imagery` and `preview_location` update
the imagery, center and place of the item's `fair:preview`, which the model
must already have. A new `preview_location` also clears the preview `bbox`.

## Edit the title, description and preview

`PATCH /api/v1/base-models/<id>/metadata/` takes any of `title`, `description` and
`fair_preview`, and writes them to the STAC item after validating the merged item. It
returns `409` while the model has no STAC item.
The Django admin change form edits the same three fields, and its "Pin selected" and
"Unpin selected" actions behave like the pin endpoint. Its "STAC patch" field takes the
same body as `PATCH /api/v1/base-models/<id>/stac/` and is written together with those
fields after one validation.

## Retire (deprecate) a model

Retire a model that has local models built on it; remove one that has none.

```bash
curl -X POST https://<host>/api/v1/base-models/<id>/deprecate/ \
  -H "Authorization: Bearer <admin-token>"
```

This archives and unpins the row, clears the model as a category default and, for a
published model, marks the STAC item `deprecated` and unpinned. The fAIr API then returns
the model and its local models only to their owners and admins, and Try fAIr stops listing
the base model. Try fAIr reads local models from STAC, so pinned ones built on the model
stay listed. The request returns `409` while the model is registering.

Retiring leaves the inference service deployed, so try-now keeps working for local models
built on the model. `reconcile_knative` skips retired models, so it does not re-apply the
service. To release the service of a retired model:

```bash
curl -X POST https://<host>/api/v1/base-models/<id>/release-service/ \
  -H "Authorization: Bearer <admin-token>"
```

Try-now then fails for the local models built on the model. The response gives `released`
and `local_model_count`, the number of those local models. `released` is `false` when the
model doesn't have a service to release, as on a stack without a Kubernetes cluster. The
request returns `409` unless the model is retired.

## Remove a model

```bash
curl -X DELETE https://<host>/api/v1/base-models/<id>/ \
  -H "Authorization: Bearer <admin-token>"
```

This removes the database row, the inference service (when the backend has a Kubernetes
configuration), and the STAC item with its archived versions. If removing the STAC item
fails after the service is gone, the row is restored and `reconcile_knative` redeploys the
service. It returns `409` while the model is registering or
local models are built on it. Deleting from the Django admin does the same.

## Check that the database and STAC agree

```bash
docker compose exec api python manage.py check_stac_drift
```

It compares base models, local models and built datasets with their STAC collections.
It lists rows without a live STAC item, live STAC items without a row, and model pin
flags that differ, and exits non-zero when it finds any. It skips archived base models and
deprecated STAC items.
