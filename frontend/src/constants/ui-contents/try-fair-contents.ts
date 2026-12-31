import { TTryFairPageContent } from "@/types";

export const TRY_FAIR_PAGE_CONTENT: TTryFairPageContent = {
  pageTitle: "Try fAIr",
  header: {
    logoAlt: "fAIr logo",
    startMappingButton: "Start Mapping",
  },
  sidebar: {
    modelSelector: {
      placeholder: "Select a model",
    },
    mapButton: "Map",
    mapButtonRunning: "Mapping...",
    mapButtonUpToDate:
      "This area is already mapped. Move the box or change the settings to map again.",
    mapOutput: {
      label: "Map output",
    },
    parameters: {
      label: "Parameters",
      info: "These settings change what fAIr finds on the map. The defaults suit most imagery.",
      learnMore: "Learn more",
      resolution: {
        label: "Resolution",
        info: "How closely fAIr looks at the map. High looks closer, so it spots smaller things, but it is slower.",
        low: "Low",
        mid: "Mid",
        high: "High",
      },
      confidence: {
        label: "Confidence",
        info: "How sure fAIr must be before it shows something. High shows fewer results, but more of them are right.",
        low: "Low",
        mid: "Mid",
        high: "High",
      },
    },
  },
  modelPicker: {
    title: "What do you want to map",
    modelLabel: "Model: ",
    byLabel: "By: ",
  },
  map: {
    zoomPrompt: "Zoom in further to run predictions.",
    startNotice: "Select a model and imagery to start",
  },
};
