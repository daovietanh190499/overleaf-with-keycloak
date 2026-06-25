import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'

/**
 * Routes that must stay reachable without a logged-in session.
 * Used when OVERLEAF_KEYCLOAK_REQUIRE_API_AUTH is enabled.
 *
 * @see settings.defaults.js allowPublicAccess comment for marketing/wiki paths.
 */

/** @type {readonly string[]} */
const EXACT_PUBLIC_PATHS = [
  // Home & static marketing entry points
  '/',
  '/home',
  '/planned_maintenance',
  '/university',
  '/chrome',

  // Authentication & account lifecycle
  '/login',
  '/login/legacy',
  '/login/can-skip-captcha',
  '/logout',
  '/register',
  '/read-only/one-time-login',
  '/auth/keycloak',
  '/auth/keycloak/register',
  '/auth/keycloak/callback',
  '/auth/keycloak/logout',
  '/auth/keycloak/logged-out',
  '/launchpad',
  '/launchpad/register_admin',
  '/launchpad/register_ldap_admin',
  '/launchpad/register_saml_admin',
  '/user/activate',
  '/user/password/reset',
  '/user/password/set',
  '/user/reconfirm',

  // Account status & error pages
  '/account-pending',
  '/account-suspended',
  '/restricted',
  '/unsupported-browser',

  // Public system / client endpoints (no sensitive data)
  '/system/messages',
  '/error/client',

  // Dev / ops (nginx may block externally)
  '/dev/csrf',
]

/**
 * Path prefixes for CMS, wiki, and marketing pages.
 * Matches exact prefix path and anything under it.
 */
/** @type {readonly string[]} */
const PREFIX_PUBLIC_PATHS = [
  '/university/',
  '/learn/',
  '/learn-scripts/',
  '/about/',
  '/about',
  '/contact/',
  '/contact',
  '/legal/',
  '/legal',
  '/blog/',
  '/blog',
  '/for/',
  '/for',
  '/events/',
  '/events',
  '/templates/',
  '/templates',
]

/**
 * Dynamic routes (link sharing, etc.) — keep in sync with router.mjs /
 * TokenAccessHandler patterns.
 */
/** @type {readonly RegExp[]} */
const PATTERN_PUBLIC_PATHS = [
  /^\/read\/[a-z]{12}$/,
  /^\/read\/[a-z]{12}\/grant$/,
  /^\/[0-9]+[a-z]{6,12}$/,
  /^\/[0-9]+[a-z]{6,12}\/grant$/,
]

/**
 * Paths served by publicApiRouter (see router.mjs, AnalyticsRouter, SubscriptionRouter).
 * Used only by requireAuthenticatedPublicApi — must not include web routes like /login.
 */
/** @type {readonly string[]} */
const PUBLIC_API_PREFIX_PATHS = [
  '/health_check',
  '/status',
  '/analytics/',
  '/user/subscription/callback',
]

let registered = false

export function isPublicApiPath(pathname) {
  return PUBLIC_API_PREFIX_PATHS.some(prefix => {
    if (prefix.endsWith('/')) {
      return pathname.startsWith(prefix)
    }
    return pathname === prefix || pathname.startsWith(`${prefix}/`)
  })
}

export function isPublicAccessPath(pathname) {
  if (!pathname) {
    return false
  }

  if (EXACT_PUBLIC_PATHS.includes(pathname)) {
    return true
  }

  if (AuthenticationController.isEndpointLoginWhitelisted(pathname)) {
    return true
  }

  for (const prefix of PREFIX_PUBLIC_PATHS) {
    if (prefix.endsWith('/')) {
      if (pathname.startsWith(prefix)) {
        return true
      }
    } else if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true
    }
  }

  return PATTERN_PUBLIC_PATHS.some(pattern => pattern.test(pathname))
}

export function registerPublicAccessRoutes() {
  if (registered) {
    return
  }
  registered = true

  for (const path of EXACT_PUBLIC_PATHS) {
    AuthenticationController.addEndpointToLoginWhitelist(path)
  }

  for (const prefix of PREFIX_PUBLIC_PATHS) {
    AuthenticationController.addEndpointPrefixToLoginWhitelist(prefix)
  }

  for (const pattern of PATTERN_PUBLIC_PATHS) {
    AuthenticationController.addEndpointPatternToLoginWhitelist(pattern)
  }
}
