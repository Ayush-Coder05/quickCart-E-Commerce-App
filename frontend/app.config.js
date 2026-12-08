module.exports = ({ config }) => {
  if (process.env.NODE_ENV !== "development") return config;

  // Keep the local web preview independent of Metro's server-rendering module registry.
  return {
    ...config,
    web: { ...config.web, output: "single" },
  };
};
