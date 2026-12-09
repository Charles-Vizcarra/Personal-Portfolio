let loadPromise;

export function loadNebulaBackground() {
  if (window.NebulaBackground) {
    return Promise.resolve(window.NebulaBackground);
  }

  if (!loadPromise) {
    loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/nebula-background.js";
      script.async = true;
      script.addEventListener(
        "load",
        () => {
          if (!window.NebulaBackground) {
            loadPromise = undefined;
            reject(new Error("The nebula background script loaded without its API."));
            return;
          }

          resolve(window.NebulaBackground);
        },
        { once: true },
      );
      script.addEventListener(
        "error",
        () => {
          loadPromise = undefined;
          reject(new Error("Could not load the nebula background script."));
        },
        { once: true },
      );
      document.head.appendChild(script);
    });
  }

  return loadPromise;
}
