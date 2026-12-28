---
icon: lucide/book-open
description: How to run a fAIr model on your own area and get the results, with prerequisites and support.
---

# Using fAIr

This guide covers running a model on your own area with the current version of fAIr at [dev.ai.hotosm.org](https://dev.ai.hotosm.org/). It is aimed at mappers and community project managers.

![The six steps to use fAIr: check the model exists, get the imagery, map training samples, train the model, predict across your area, then validate and share.](../assets/flyer/use-fair.png)

Running a model works in the interface today. Public datasets and published predictions can be viewed and downloaded under **Datasets**. Creating datasets and training local models works through the [API](../architecture/ml-pipeline.md); the **My Datasets** and **My Models** screens are [planned](../roadmap/index.md#now-and-later).

## Before you start

- A HOT account for **Advanced** mode and **Request larger area**. Samples run without signing in.
- Imagery of your area on [OpenAerialMap](https://openaerialmap.org/) or another open TMS source, at very high resolution (the buildings model expects about 30 to 50 cm per pixel).
- If you are new to mapping, the [Tasking Manager guide](https://tasks.hotosm.org/learn/map) is a good start.

## Run a model on your area

1. Open fAIr and select **Start Mapping**.
2. In **What do you want to map?**, select a sample from **Try samples**, or choose **Setup** to pick your own feature and location. To map other OpenAerialMap imagery, select the **Imagery** row below the model. For imagery from a TMS link, switch to **Advanced** mode, select the **Model input** row, then **Custom Imagery**. Search for the place, or drop a GeoJSON file of the area on the map; **Request larger area** then opens with that area selected.
3. Select **Map**. The results appear on the map; adjust **Resolution** and **Confidence** to see how the results change.

    **Recent runs** reopens an earlier result, and **Download results** saves the current one. When you are signed in, your setup and its recent runs are kept for 30 days after you last change them.

    Some models also read map data: a damage model grades building footprints. The footprints come from OpenStreetMap by default. To use another source, switch to **Advanced** mode, or open **Request larger area**, and select the **Model input** row. It takes one of your finished map requests, a public https link or a GeoJSON file of up to 10 MB.

4. For a larger area, select **Request larger area**, then use the whole imagery, draw the area or upload it. The map request runs in the background. It covers up to 50,000 imagery tiles, counted over the rectangle around the area. Near the equator that is about 34 by 34 km at Low resolution (zoom 18), 17 by 17 km at Mid (zoom 19) and 8.5 by 8.5 km at High (zoom 20). The dialog shows the tile count.

    To group results from one project or event, add a hashtag such as `#nepalflood2026` to the **Request name** (up to 50 characters). Once the results are published, people can find them by searching for the hashtag on the **Predictions** tab of **Datasets**.

5. To open **Map Requests**, select **Dashboard** in the header, then **View All** in the **Map Requests** section. Each map request shows its status; select **View result** to see it on the map, then **Download results** to get the GeoJSON file.
6. To share a finished map request, open its result page. Check the result first, because features can be wrong or missing. Then choose a license (CC BY 4.0 is the default; a result with shapes from OpenStreetMap is always ODbL 1.0), add **Notes for users** if needed, and select **Publish prediction**. The form warns when the imagery or the model is non-commercial. Anyone can then view and download the result under **Datasets**, on the **Predictions** tab. **Unpublish** makes it private again.

![The Start Mapping screen with a building model selected over drone imagery of Freetown, with the Map button and parameters on the left.](../assets/guide/start-mapping.jpg)

To check the results at scale, see [Validation](../overview/validation.md).

## Help and Support

If you encounter any issues or need assistance while using fAIr, you can access the following resources:

- Check the [FAQs](../overview/faq.md).
- Ask the team on Slack: find **#fair-coord** at [slack.hotosm.org](https://slack.hotosm.org/).
