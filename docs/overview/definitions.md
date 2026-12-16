---
icon: lucide/book-a
description: Definitions of the terms used across the fAIr docs.
---

# Definitions

Base model
:   A model trained for one task, meant to learn what the feature is so it can be reused in many places. It works best where the imagery and the feature look like what it was trained on. A mapper can run it as it is on a new area. Every base model follows the same contract in [fAIr-models](https://github.com/hotosm/fAIr-models), and one that includes training code can be fine-tuned into a local model. It can be built on a foundation model such as DINOv3, but it stays tailored to its one task.

Local model
:   A base model fine-tuned (trained further) on a small set of representative labels from one area, so it works well there and in neighbourhoods that look similar. [Prepare training data](../guides/training-data.md) covers how many labels to use. Each published version is listed in the fAIr STAC catalog.

Map request
:   A prediction over an area you draw or upload, run in the background; also called an offline prediction. Results download as GeoJSON.

Try-now
:   A quick prediction on the visible map from the **Start Mapping** screen (Try fAIr).

STAC
:   SpatioTemporal Asset Catalog, an open standard for describing geospatial data. fAIr lists its models in a [STAC catalog](https://stac.dev.ai.hotosm.org/collections/base-models/items) that QGIS and STAC Browser can read.

fAIrSwipe
:   fAIr working with [MapSwipe](validation.md): Locate Objects projects create training data and Validate Footprints projects check predictions.

Open Mapping Gurus
:   A program in which community mappers, facilitated by HOT's regional hubs, map training data on the Tasking Manager; see [Datasets](../datasets/index.md#open-mapping-gurus).

Activation
:   A disaster response in which fAIr was used; see [Activations](../progress/activations.md).
