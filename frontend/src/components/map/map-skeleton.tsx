export const MapSkeleton = () => (
  <div
    role="status"
    aria-label="Loading map"
    className="absolute inset-0 z-10 bg-white"
  >
    <div className="h-full animate-pulse bg-light-gray" />
  </div>
);
