import { useEffect, useState } from "react";

const measure = () => ({
  isMobile: window.innerWidth < 640,
  isTablet: window.innerWidth >= 640 && window.innerWidth < 768,
  isLaptop: window.innerWidth > 768 && window.innerWidth < 1024,
  isLargeScreen: window.innerWidth > 1300,
  screenWidth: window.innerWidth,
});

/**
 * Custom hook to detect whether the current device is mobile, tablet based on the window width.
 *
 * This hook tracks the window width and returns `true` if the width is less than 768 pixels,
 * indicating a mobile device, and `false` otherwise. It dynamically updates as the window is resized.
 *
 * @returns {object} {isMobile,isTablet} - An object indicating whether the current device is considered mobile or tablet.
 *
 */
const useScreenSize = () => {
  // Measured on the first render, so phone-only layouts don't flash their desktop form first.
  const [screenSize, setScreenSize] = useState(measure);

  const handleResize = () => {
    setScreenSize(measure());
  };

  useEffect(() => {
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const isSmallViewport = screenSize.isMobile || screenSize.isTablet;

  const isLargeViewPort = screenSize.isLaptop || screenSize.isLargeScreen;

  return { ...screenSize, isSmallViewport, isLargeViewPort };
};

export default useScreenSize;
