import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import { acceptsJson } from '../../../../app/src/infrastructure/RequestContentTypeDetection.js'
import { isOverleafAccessAllowed, isRequireApiAuthEnabled } from './KeycloakConfig.mjs'
import { isPublicAccessPath, isPublicApiPath } from './PublicAccessRoutes.mjs'

function send401WithChallenge(res) {
  res.setHeader('WWW-Authenticate', 'OverleafLogin')
  res.sendStatus(401)
}

function handleUnauthenticated(req, res) {
  logger.debug({ url: req.url }, 'API request blocked: authentication required')
  if (acceptsJson(req)) {
    return send401WithChallenge(res)
  }
  AuthenticationController.setRedirectInSession(req)
  return res.redirect('/login')
}

function handleAccessDenied(req, res) {
  if (acceptsJson(req)) {
    return res.status(403).json({
      message: 'Overleaf access is not enabled for this account',
    })
  }
  return res.redirect('/account-pending')
}

/**
 * Global middleware: require a logged-in session (Keycloak OIDC or email/password).
 * Internal service calls may use HTTP basic auth (OVERLEAF_HTTP_AUTH_USERS).
 */
export function requireAuthenticatedApi() {
  return function requireAuthenticatedApiMiddleware(req, res, next) {
    if (!isRequireApiAuthEnabled()) {
      return next()
    }

    const pathname = req._parsedUrl?.pathname || req.path

    if (isPublicAccessPath(pathname)) {
      return next()
    }

    if (req.headers.authorization != null) {
      return AuthenticationController.requirePrivateApiAuth()(req, res, next)
    }

    if (!SessionManager.isUserLoggedIn(req.session)) {
      return handleUnauthenticated(req, res)
    }

    req.user = SessionManager.getSessionUser(req.session)
    req.logger?.addFields({ userId: req.user._id })

    if (!isOverleafAccessAllowed(req.user)) {
      return handleAccessDenied(req, res)
    }

    return next()
  }
}

/**
 * publicApiRouter is mounted on app root alongside webRouter, so this middleware
 * runs for every request. Only enforce auth on paths served by publicApiRouter.
 */
export function requireAuthenticatedPublicApi() {
  return function requireAuthenticatedPublicApiMiddleware(req, res, next) {
    if (!isRequireApiAuthEnabled()) {
      return next()
    }

    const pathname = req.path

    // Web routes (/login, /auth/keycloak, …) are handled by webRouter — pass through.
    if (!isPublicApiPath(pathname)) {
      return next()
    }

    // Health/status probes stay open for K8s.
    if (pathname === '/status' || pathname.startsWith('/health_check')) {
      return next()
    }

    if (req.headers.authorization != null) {
      return AuthenticationController.requirePrivateApiAuth()(req, res, next)
    }

    return send401WithChallenge(res)
  }
}
