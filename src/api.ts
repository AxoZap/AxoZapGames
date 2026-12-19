// Pages hosts the frontend; the Worker serves the Geometry Dash API.
// Override VITE_API_ORIGIN if the backend gets a custom domain later.
const origin = import.meta.env.VITE_API_ORIGIN?.replace(/\/$/, "")
  ?? (import.meta.env.DEV ? "" : "https://axozap-games-backend.peteystillwell.workers.dev");

export const GD_API_URL = `${origin}/api/gd`;
