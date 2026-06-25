import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import KeycloakAuthController from './KeycloakAuthController.mjs'
import KeycloakAccessAdminController from './KeycloakAccessAdminController.mjs'
import {
  requireAuthenticatedApi,
  requireAuthenticatedPublicApi,
} from './ApiAuthMiddleware.mjs'
import {
  getKeycloakConfig,
  isKeycloakEnabled,
  isKeycloakOnly,
  isRequireApiAuthEnabled,
} from './KeycloakConfig.mjs'
import { registerPublicAccessRoutes } from './PublicAccessRoutes.mjs'

export default {
  applyNonCsrfRouter(webRouter, privateApiRouter, publicApiRouter) {
    registerPublicAccessRoutes()

    if (!isRequireApiAuthEnabled()) {
      return
    }

    logger.debug({}, 'Enabling global API authentication middleware')

    webRouter.use(requireAuthenticatedApi())
    publicApiRouter.use(requireAuthenticatedPublicApi())
  },

  apply(webRouter) {
    if (!isKeycloakEnabled()) {
      return
    }

    logger.debug({}, 'Init Keycloak auth router')

    webRouter.get('/logout', KeycloakAuthController.keycloakLogout)
    AuthenticationController.addEndpointToLoginWhitelist('/logout')

    webRouter.get('/auth/keycloak', KeycloakAuthController.keycloakLogin)
    webRouter.get(
      '/auth/keycloak/register',
      KeycloakAuthController.keycloakRegister
    )
    webRouter.get(
      '/auth/keycloak/callback',
      KeycloakAuthController.keycloakCallback
    )
    webRouter.get(
      '/auth/keycloak/logout',
      KeycloakAuthController.keycloakLogout
    )
    webRouter.get(
      '/auth/keycloak/logged-out',
      KeycloakAuthController.keycloakLoggedOut
    )

    AuthenticationController.addEndpointToLoginWhitelist('/auth/keycloak')
    AuthenticationController.addEndpointToLoginWhitelist(
      '/auth/keycloak/register'
    )
    AuthenticationController.addEndpointToLoginWhitelist(
      '/auth/keycloak/callback'
    )
    AuthenticationController.addEndpointToLoginWhitelist('/auth/keycloak/logout')
    AuthenticationController.addEndpointToLoginWhitelist(
      '/auth/keycloak/logged-out'
    )
    AuthenticationController.addEndpointToLoginWhitelist('/account-pending')
    AuthenticationController.addEndpointToLoginWhitelist('/account-suspended')
    AuthenticationController.addEndpointToLoginWhitelist('/login/can-skip-captcha')

    webRouter.get(
      '/admin/api/users/pending-access',
      AuthorizationMiddleware.ensureUserIsSiteAdmin,
      KeycloakAccessAdminController.listPendingUsers
    )
    webRouter.post(
      '/admin/api/users/:userId/access',
      AuthorizationMiddleware.ensureUserIsSiteAdmin,
      KeycloakAccessAdminController.setUserAccess
    )

    if (isKeycloakOnly()) {
      webRouter.get('/register', (req, res) => {
        const config = getKeycloakConfig(req)
        req.session.keycloakCallbackUrl = config.callbackUrl
        return res.redirect(config.registrationUrl)
      })
      AuthenticationController.addEndpointToLoginWhitelist('/register')
    }
  },
}
