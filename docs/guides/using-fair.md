---
icon: lucide/book-open
description: How to run an existing fAIr model on your area and export the results.
---

# How to use fAIr

This guide explains how to run an existing model on your area in [fAIr](https://ai.hotosm.org/) and export the detected features. It is aimed at mappers and community project managers.

> Note: Creating custom training datasets and training local models are currently handled through the [API](../architecture/ml-pipeline.md). For dataset and model workflows, see [Training Data](training-data.md) and [Register a Base Model](register-a-base-model.md).

## How to run a preview on the map

For returning `fair.hotosm.org` users, use the account recovery prompt on first sign-in

See the [Tasking Manager guide](https://tasks.hotosm.org/learn/map) if you are new to OpenStreetMap mapping.

1. Go to [fAIr](https://ai.hotosm.org/) and sign in or create a HOT account
2. Click **Start Mapping** or **Resume Mapping** / **Start New Mapping** from **Dashboard**
3. Choose view mode **Basic** 
4. Choose a model from the model selector (for example, **DINO Buildings**) 
5. Click **Change imagery** to change the imagery source
6. Choose the imagery
7. Position the red square over land if it lands over the sea or under clouds 
8. Click **Map** to generate predictions
9. Zoom in and select predicted buildings
10. Click **thumb up** for accurate prediction or **thumb down** when a prediction is incorrect
11. Click **Download results** or **Download predictions**

## How to map a larger area in the background

1. Click **Map an area**
2. Choose **Draw Specific Area**  / **Map Whole Area** / **Upload Area of Interest**
3. Name the area
4. Submit the request
5. Go to **Dashboard** and scroll to **Map Requests** to track request status and access completed results

To review and validate mapped features at scale, see [Validation](../overview/validation.md).

## How to get help and support

- Check the [FAQs](../overview/faq.md) 
- Ask the team on Slack in **#fair-coord** at [slack.hotosm.org](https://slack.hotosm.org/) 
