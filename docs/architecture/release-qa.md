---
icon: lucide/list-checks
description: The checks to run on dev, staging and production before and after each deploy.
---

# Release QA

The checks run in order, as a signed-in user, through the UI, the public API and, where the API lacks an endpoint, the Django admin. A check passes when it shows the expected result, the browser console stays free of errors, the layout holds and loading finishes. Each check is recorded as pass or fail, with a screenshot or the response status.

## Environments

| Environment | Site | Deploys from |
|---|---|---|
| Dev | <https://dev.ai.hotosm.org> | `develop`, see [Dev environment](dev-environment.md) |
| Staging | <https://stage.ai.hotosm.org> | A `stage` to `main` PR, up only while it is open, see [Infrastructure](infrastructure.md#step-2-staging) |
| Production | <https://ai.hotosm.org> | A GitHub release and chart, see [Releases](../community/contributing.md#releases) |

Each site's `config.js` names its API in `VITE_BASE_API_URL`.

## Before the checks

1. `GET /api/` returns the released `app_version`.
2. On dev, an operator confirms the API image date and migrations (`python manage.py showmigrations`), and checks free memory with `free -m`. Trainings and predictions run one at a time.
3. The release's CI runs are green, and after a hard reload the site shows a frontend change named in the release notes.
4. A test account without admin rights runs the checks. An admin account registers base models and runs the Django admin cleanup. Each account runs one QA session at a time, because the default API limit is 1000 requests per user per hour.

## Automated API run

`test.py` runs before the manual checks: `uv run test.py` on a local stack, `just test e2e` on staging. It registers `dinov3-convnext-buildings`, builds a dataset, trains, publishes and predicts, and on staging also calls the live Knative service. It stops at the first failure. Dev lacks a recipe for it, so dev QA starts at the base model registration. See [Test the whole flow](../guides/run-locally.md#test-the-whole-flow).

## Base model registration

For each base model whose fAIr-models item or image changed in this release, an admin registers it, or re-registers it from the Django admin ([Register a base model](../guides/register-a-base-model.md#register)).

| Check | Expected |
|---|---|
| `GET /base-models/{id}/` | `status` is `active`, `error` is empty |
| `GET /base-models/{id}/?expand=stac` | `fair:category` matches the `category` |
| `GET /health` on the host of the item's `mlm:inference-endpoint` | 200 |

When a release changes a base model's prediction outputs, an operator re-registers the base model first, then runs `python manage.py sync_local_model_outputs --base-model <mlm:name> --dry-run`, then again without `--dry-run`. The local models fine-tuned from it take the base model's current outputs and runtime images. A **Request larger area** run with one of them confirms the outputs.

## When a model is added or changed

A signed-in user without admin rights runs these checks after [Base model registration](#base-model-registration).

| Check | Expected |
|---|---|
| Model picker | In Advanced mode the model is listed under its category. A model with `fair:pinned` set is also a Basic mode sample. |
| Model card and details | Title, producer, licence and scores show. The data split map shows when the item has a `splits` asset. |
| Sample area | The model opens on the place in its `fair:preview`, at its recommended zoom |
| Try it | The Map button returns results on the sample area. They sit on the features in the imagery, and their geometry matches the model (lines for roads, polygons for buildings). |
| Zoom range | The model returns results that sit on the features at the item's minimum and maximum zoom |
| Request larger area | A request with the model reaches Completed and its result page opens |

## UI checks

Each page is opened from the menu, at 1440 px and at 390 px width.

| Page | Check |
|---|---|
| Home, Learn, About | Pages load, the home figures and any active banner show, menu and footer links open |
| Sign in and out | Hanko sign-in returns to the page, a reload keeps the session, sign-out hides private pages |
| Start Mapping, Basic mode | Each sample model runs on its sample area and draws results |
| Start Mapping, Advanced mode | Each base model and each own local model runs. The hover card lists the STAC fields. Saved projects reopen. |
| Switch models | In Advanced mode, switching models keeps the imagery, the grid and the zoom. A zoom outside the new model's range moves to its nearest limit. |
| Tour | A first visit offers the tour. The **Take the tour** button on the map starts it again, and each step points at its control. |
| Imagery row | For a sample, the row under the model shows the imagery's place, provider, date and resolution. |
| Custom imagery | In Advanced mode, a TMS link shows on the preview map. A place search moves the preview, and a dropped GeoJSON area is selected when **Request larger area** opens. |
| Share a setup | With a public model picked, the grid moved and the resolution changed, the Share link carries the address bar's query string. Opened signed out in a private window, it shows the same model, imagery, area, resolution and parameters, in Basic mode. |
| Recent runs | Reopening a run from Recent runs restores its model, imagery, area and results. At phone width the drawer then closes. |
| Feedback | Clicking a feature opens one popup. Thumbs up turns green and thumbs down turns red, Results counts follow, marks return after leaving and coming back, tapping the active thumb removes the mark. |
| Request larger area | A request from the whole imagery, one from a drawn area and one from an uploaded GeoJSON each appear under Map Requests and reach Completed. |
| Map request result | The legend shows, folded at phone width. In Advanced mode, with **Show details on hover** on, hovering a feature shows its class and values. Each download saves. |
| Datasets | The Training and Predictions tabs list public entries and the tester's own. The feature filter, search, sort and **Show map** work. A detail page shows its map, license, validation, class shares and citation, and each download saves. A dataset with before and after imagery has a slider between the two. Selecting a hashtag lists what carries it. |
| Publish a prediction | **Publish prediction** on a map request result, with a license and a note, lists it under Datasets, on the Predictions tab. **Unpublish** removes it, and STAC returns 404 for `collections/predictions/items/prediction-<id>`. |
| Profile | The overview shows recent activity, mapping history and map requests. AI Models and Datasets show "Coming soon". Settings save. |
| Hidden pages | `/ai-models`, `/resources` and their sub-pages open the 404 page |

## End-to-end flow

The flow runs for each model in the [model matrix](#model-matrix) that supports training. Steps 1 to 6 use the API, because the UI doesn't offer fine-tuning; Swagger at `/api/docs/` has a request body for each. [Architecture](index.md) shows the same flow as a diagram.

| Step | Action | Expected |
|---|---|---|
| 1 API | `POST /aois/` | 201 |
| 2 API | `POST /datasets/build/` with `imagery` keyed by the model's input names, then poll `GET /datasets/{id}/` | `built` |
| 3 API | `POST /datasets/{id}/publish/` | Dataset public |
| 4 API | `POST /trainings/submit/` with `base_model_stac_id`, `dataset_stac_id` and `model_name`, then poll | `completed` |
| 5 API | `POST /trainings/{id}/publish/`, then find the id with `GET /local-models/?search=<model_name>&published=all` | Local model with a STAC item that carries the base model's `fair:category` and output geometry keyword |
| 6 API | `POST /local-models/{id}/publish/` | Local model public |
| 7 UI | Start Mapping, Advanced, model picker | The local model is listed |
| 8 UI | Run the local model | Results draw, hover card shows |
| 9 UI | Thumbs up and down on a result | Marks save and colour, see [UI checks](#ui-checks) |
| 10 UI | Request larger area with the local model | The request reaches Completed and its result page opens |
| 11 API | `GET /predictions/{id}/`, then `GET /predictions/{id}/result/` | `results_ready` true, the `geojson`, `geoparquet` and `pmtiles` URLs download (`pmtiles` only when `feature_count` is above 0) |

### Permission checks

- Signed-out calls to private endpoints return 401.
- A user without admin rights gets 404 on another user's private dataset or local model. `GET /feedback/` returns a user's own feedback and the feedback on models they own.
- `GET /feedback/` filters by `stac_id`, `action`, `user` and `in_bbox`.

## Model matrix

| Category | Base model | Try-now | Request larger area | Training |
|---|---|---|---|---|
| `buildings` | `dinov3-convnext-buildings` | Yes | Yes | Yes |
| `building-damage` | `dinov3-damage` | Yes | Yes, with `post` and `pre` imagery | Not on dev, where the 8 GiB step limit stops it |
| `roads` | `chesapeake-rsc-v2` | Yes | Yes | Yes |
| `solid-waste` | `yolo-swag-waste-grid-segmentation` | Yes | Yes | Yes |
| `trees` | `bogota-trees` | Yes | Yes | No, prediction only |
| `water-tanks` | `bogota-tanks` | Yes | Yes | No, prediction only |
| `sports-pitches` | `bogota-pitches` | Yes | Yes | No, prediction only |

The table gives each model's `name`. `base_model_stac_id` takes its `stac_item_id` from `GET /base-models/`, which can differ.

The standard training run uses `dinov3-convnext-buildings` in Freetown (around -13.298, 8.494, zoom 19), labels from OSM `building=*`, and `model_name` `qa-freetown-buildings-test`, which belongs to the QA test account.

## After the checks

An operator runs `python manage.py check_stac_drift` in the API container. It passes when it exits 0 and prints `no drift`.

Dev keeps its test items, so `qa-freetown-buildings-test` gains a version per run. On staging and production, the test items are removed in this order:

| Order | Item | How |
|---|---|---|
| 1 | Feedback | Tap the active thumb, or `DELETE /feedback/{id}/` |
| 2 | Saved project | `DELETE /user-state/{pid}/` |
| 3 | Prediction | Django admin delete, which also removes its files, or `POST /predictions/{id}/unpublish/` |
| 4 | Training run | Django admin delete. A dataset with training runs can't be deleted. |
| 5 | Dataset | `DELETE /datasets/{id}/`, which also deletes its AOIs |
| 6 | AOI without a dataset | `DELETE /aois/{id}/` |
| 7 | Local model | `POST /local-models/{id}/unpublish/`. Local models can't be deleted, because that would orphan their STAC versions. |

`check_stac_drift` then runs again.
