import { APPLICATION_ROUTES } from "@/constants";
import { isNavigationRouteEnabled } from "@/constants/general";
import { MainErrorFallback } from "@/components/errors";
import {
  ModelFormsLayout,
  RootLayout,
  UserProfileLayout,
} from "@/components/layouts";
import { ProtectedRoute } from "@/components/shared";
import {
  Navigate,
  RouterProvider,
  createBrowserRouter,
  useLocation,
} from "react-router-dom";
import { ModelsProvider } from "@/app/providers/models-provider";
import { NuqsAdapter } from "nuqs/adapters/react-router/v6";

const RouteAvailabilityGuard = ({ children }: React.PropsWithChildren) => {
  const location = useLocation();

  if (!isNavigationRouteEnabled(location.pathname)) {
    return (
      <Navigate
        to={APPLICATION_ROUTES.NOTFOUND}
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  return children;
};

const LegacyMapRequestsRedirect = () => {
  const { search, hash } = useLocation();
  return (
    <Navigate
      to={`${APPLICATION_ROUTES.PROFILE_OFFLINE_PREDICTIONS}${search}${hash}`}
      replace
    />
  );
};

const router = createBrowserRouter([
  {
    element: (
      <RouteAvailabilityGuard>
        <RootLayout />
      </RouteAvailabilityGuard>
    ),
    children: [
      /**
       * Landing page route starts
       */
      {
        path: APPLICATION_ROUTES.HOMEPAGE,
        lazy: async () => {
          const { LandingPage } = await import("@/app/routes/landing");
          return { Component: LandingPage };
        },
      },
      /**
       * Landing page route ends
       */

      /**
       * Try fAIr (public demo) route starts.
       */
      {
        path: APPLICATION_ROUTES.TRY_FAIR,
        lazy: async () => {
          const { TryFairPage } = await import("@/app/routes/try-fair");
          return { Component: TryFairPage };
        },
      },
      /**
       * Try fAIr route ends.
       */
      {
        path: APPLICATION_ROUTES.TRY_FAIR_PROJECT,
        lazy: async () => {
          const { TryFairProjectPage } =
            await import("@/app/routes/try-fair/try-fair-projects");
          return {
            Component: () => (
              <ProtectedRoute>
                <TryFairProjectPage />
              </ProtectedRoute>
            ),
          };
        },
      },

      /**
       * Map Request result (full-screen, protected) route.
       */
      {
        path: APPLICATION_ROUTES.MAP_REQUEST_RESULT,
        lazy: async () => {
          const { MapRequestResultPage } =
            await import("@/app/routes/map-request-result");
          return {
            Component: () => (
              <ProtectedRoute>
                <MapRequestResultPage />
              </ProtectedRoute>
            ),
          };
        },
      },
      {
        path: APPLICATION_ROUTES.LEARN,
        lazy: async () => {
          const { LearnPage } = await import("@/app/routes/learn");
          return { Component: LearnPage };
        },
      },
      {
        path: APPLICATION_ROUTES.ABOUT,
        lazy: async () => {
          const { AboutPage } = await import("@/app/routes/about");
          return { Component: AboutPage };
        },
      },
      // {
      //   path: APPLICATION_ROUTES.RESOURCES,
      //   lazy: async () => {
      //     const { ResourcesPage } = await import("@/app/routes/resources");
      //     return { Component: ResourcesPage };
      //   },
      // },
      /**
       * Models details, list and feedbacks route starts.
       */

      {
        path: APPLICATION_ROUTES.MODEL_DETAILS,
        lazy: async () => {
          const { ModelDetailsPage } =
            await import("@/app/routes/models/model-details-card");
          return {
            Component: () => (
              <ModelsProvider>
                <ModelDetailsPage />
              </ModelsProvider>
            ),
          };
        },
      },

      {
        path: APPLICATION_ROUTES.MODEL_FEEDBACKS,
        lazy: async () => {
          const { ModelFeedbacksPage } =
            await import("@/app/routes/models/feedbacks");
          return {
            Component: () => (
              <ModelsProvider>
                <ModelFeedbacksPage />
              </ModelsProvider>
            ),
          };
        },
      },
      {
        path: APPLICATION_ROUTES.MODELS,
        lazy: async () => {
          const { ModelsPage } =
            await import("@/app/routes/models/models-list");
          return {
            Component: () => <ModelsPage />,
          };
        },
      },

      /**
       *  Models details, list and feedbacks route ends.
       */
      {
        element: (
          <ProtectedRoute>
            <ModelFormsLayout />
          </ProtectedRoute>
        ),
        children: [
          /**
           * Model creation routes.
           */
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL,
            lazy: async () => {
              const { ModelDetailsFormPage } =
                await import("@/app/routes/models/model-details-form");
              return {
                Component: () => <ModelDetailsFormPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL_TRAINING_DATASET,
            lazy: async () => {
              const { ModelTrainingDatasetPage } =
                await import("@/app/routes/models/training-dataset");
              return {
                Component: () => <ModelTrainingDatasetPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL_TRAINING_AREA,
            lazy: async () => {
              const { ModelTrainingAreaPage } =
                await import("@/app/routes/models/training-area");
              return {
                Component: () => <ModelTrainingAreaPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL_TRAINING_SETTINGS,
            lazy: async () => {
              const { ModelTrainingSettingsPage } =
                await import("@/app/routes/models/training-settings");
              return {
                Component: () => <ModelTrainingSettingsPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL_SUMMARY,
            lazy: async () => {
              const { ModelSummaryPage } =
                await import("@/app/routes/models/summary");
              return {
                Component: () => <ModelSummaryPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.CREATE_NEW_MODEL_CONFIRMATION,
            lazy: async () => {
              const { ModelConfirmationPage } =
                await import("@/app/routes/models/confirmation");
              return {
                Component: () => <ModelConfirmationPage />,
              };
            },
          },
          /**
           * Model creation routes ends.
           */

          /**
           * Model edit routes starts.
           */
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_DETAILS,
            lazy: async () => {
              const { ModelDetailsFormPage } =
                await import("@/app/routes/models/model-details-form");
              return {
                Component: () => <ModelDetailsFormPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_TRAINING_DATASET,
            lazy: async () => {
              const { ModelTrainingDatasetPage } =
                await import("@/app/routes/models/training-dataset");
              return {
                Component: () => <ModelTrainingDatasetPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_TRAINING_AREA,
            lazy: async () => {
              const { ModelTrainingAreaPage } =
                await import("@/app/routes/models/training-area");
              return {
                Component: () => <ModelTrainingAreaPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_TRAINING_SETTINGS,
            lazy: async () => {
              const { ModelTrainingSettingsPage } =
                await import("@/app/routes/models/training-settings");
              return {
                Component: () => <ModelTrainingSettingsPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_SUMMARY,
            lazy: async () => {
              const { ModelSummaryPage } =
                await import("@/app/routes/models/summary");
              return {
                Component: () => <ModelSummaryPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.EDIT_MODEL_CONFIRMATION,
            lazy: async () => {
              const { ModelConfirmationPage } =
                await import("@/app/routes/models/confirmation");
              return {
                Component: () => <ModelConfirmationPage />,
              };
            },
          },
        ],
      },
      /**
       * Model edit routes ends.
       */
      /**
       *  Datasets details route starts.
       */
      {
        path: APPLICATION_ROUTES.DATASET_DETAILS,
        lazy: async () => {
          const { DatasetDetailPage } =
            await import("@/app/routes/datasets/dataset-detail");
          return {
            Component: () => <DatasetDetailPage />,
          };
        },
      },

      /**
       *  Datasets explorer route starts.
       */
      {
        path: APPLICATION_ROUTES.DATASETS,
        lazy: async () => {
          const { DatasetCatalogPage } =
            await import("@/app/routes/datasets/dataset-list");
          return {
            Component: () => (
              <DatasetCatalogPage key="training" kind="training" />
            ),
          };
        },
      },
      {
        path: APPLICATION_ROUTES.PREDICTION_DATASETS,
        lazy: async () => {
          const { DatasetCatalogPage } =
            await import("@/app/routes/datasets/dataset-list");
          return {
            Component: () => (
              <DatasetCatalogPage key="predictions" kind="predictions" />
            ),
          };
        },
      },
      {
        path: APPLICATION_ROUTES.PREDICTION_DATASET_DETAILS,
        lazy: async () => {
          const { PredictionDatasetPage } =
            await import("@/app/routes/datasets/prediction-detail");
          return {
            Component: () => <PredictionDatasetPage />,
          };
        },
      },

      /**
       * Datasets explorer route ends.
       */

      /**
       * Start mapping route starts.
       */
      {
        path: APPLICATION_ROUTES.START_MAPPING,
        lazy: async () => {
          const { StartMappingPage } =
            await import("@/app/routes/start-mapping");
          return {
            Component: () => (
              <ProtectedRoute>
                <StartMappingPage />
              </ProtectedRoute>
            ),
          };
        },
      },
      /**
       * Start mapping route ends.
       */

      /**
       * User account routes start.
       */
      {
        element: (
          <ProtectedRoute>
            <UserProfileLayout />
          </ProtectedRoute>
        ),
        children: [
          {
            path: APPLICATION_ROUTES.PROFILE_BASE,
            lazy: async () => {
              const { UserProfileOverviewPage } =
                await import("@/app/routes/profile/overview");
              return {
                Component: () => <UserProfileOverviewPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.PROFILE_SETTINGS,
            lazy: async () => {
              const { UserProfileSettingsPage } =
                await import("@/app/routes/profile/settings");
              return {
                Component: () => <UserProfileSettingsPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.PROFILE_MODELS,
            lazy: async () => {
              const { UserModelsPage } =
                await import("@/app/routes/profile/models");
              return {
                Component: () => <UserModelsPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.PROFILE_DATASETS,
            lazy: async () => {
              const { UserProfileDatasetsPage } =
                await import("@/app/routes/profile/datasets");
              return {
                Component: () => <UserProfileDatasetsPage />,
              };
            },
          },
          {
            path: "/profile/prediction-requests",
            element: <LegacyMapRequestsRedirect />,
          },
          {
            path: APPLICATION_ROUTES.PROFILE_OFFLINE_PREDICTIONS,
            lazy: async () => {
              const { UserProfileOfflinePredictionsPage } =
                await import("@/app/routes/profile/offline-predictions");
              return {
                Component: () => <UserProfileOfflinePredictionsPage />,
              };
            },
          },
          {
            path: APPLICATION_ROUTES.PROFILE_MAPPING_HISTORY,
            lazy: async () => {
              const { UserProfileMappingHistoryPage } =
                await import("@/app/routes/profile/mapping-history");
              return {
                Component: () => <UserProfileMappingHistoryPage />,
              };
            },
          },
        ],
      },
      /**
       * User account routes ends.
       */

      /**
       * 404 route.
       */
      {
        path: APPLICATION_ROUTES.NOTFOUND,
        lazy: async () => {
          const { PageNotFound } = await import("@/app/routes/not-found");
          return { Component: PageNotFound };
        },
      },
      /**
       * Catch all route -> 404.
       */
      {
        path: "*",
        element: (
          <Navigate
            to={APPLICATION_ROUTES.NOTFOUND}
            replace
            state={{ from: window.location.pathname }}
          />
        ),
      },
    ],
    errorElement: <MainErrorFallback />,
  },
]);

export const AppRouter = () => {
  return (
    <NuqsAdapter>
      <RouterProvider router={router} />
    </NuqsAdapter>
  );
};
