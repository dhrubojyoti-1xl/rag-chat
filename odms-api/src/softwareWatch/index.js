/**
 * SoftwareWatch — module entry. Two routers + the rollup job.
 *   gatewayRouter → mount at /api/software-watch/v1 (own key auth)
 *   adminRouter   → mount at /api/v1/platform/data-platforms (platform-admin guard)
 */
export { default as gatewayRouter } from './gateway.routes.js';
export { default as adminRouter } from './admin.routes.js';
export { runSoftwareWatchRollups } from './rollup.job.js';
