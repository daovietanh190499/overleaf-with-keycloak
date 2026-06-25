import logger from '@overleaf/logger'
import Features from '../../../../app/src/infrastructure/Features.js'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import {
  overleafLoginRateLimiter,
} from '../../../../app/src/infrastructure/RateLimiter.js'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import PublicRegistrationController from './PublicRegistrationController.mjs'
import Settings from '@overleaf/settings'

export default {
  apply(webRouter) {
    if (!Features.hasFeature('registration-page')) {
      return
    }

    if (Settings.keycloak?.only) {
      return
    }

    logger.debug({}, 'Init public registration router')

    webRouter.post(
      '/register',
      RateLimiterMiddleware.rateLimit(overleafLoginRateLimiter),
      PublicRegistrationController.register
    )
    AuthenticationController.addEndpointToLoginWhitelist('/register')
  },
}
