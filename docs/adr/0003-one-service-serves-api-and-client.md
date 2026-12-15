# One service serves both the API and the built client

The Express server serves the React build from `client/dist` on the same origin as `/api`. Sessions use an httpOnly, SameSite=Lax cookie, which works without CORS or tokens in JavaScript-readable storage, and the whole app deploys as one Docker image with one URL. Splitting the frontend onto a CDN later means adding CORS and a cross-site cookie policy.
