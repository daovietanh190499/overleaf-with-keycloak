import passport from 'passport'
import logger from '@overleaf/logger'
import { promisify } from 'node:util'
import { expressify } from '@overleaf/promise-utils'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import {
  getCanonicalCallbackUrl,
  getKeycloakConfig,
  isOverleafAccessAllowed,
} from './KeycloakConfig.mjs'
import { prepareKeycloakLogout } from './KeycloakLogoutService.mjs'

function formatKeycloakAuthError(err) {
  return {
    message: err?.message,
    oauthError: err?.oauthError || err?.code,
    statusCode: err?.statusCode,
  }
}

function getAuthErrorUserMessage(err) {
  const code = err?.oauthError || err?.code
  if (code === 'invalid_client' || code === 'unauthorized_client') {
    return 'Keycloak rejected the Overleaf client credentials. In Keycloak: enable Client authentication for client "overleaf", copy the Client secret to OVERLEAF_KEYCLOAK_CLIENT_SECRET, then restart the pod.'
  }
  if (code === 'invalid_grant') {
    return 'Authorization code rejected. Ensure the Keycloak client redirect URI is exactly https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback'
  }
  if (err?.message?.includes('email')) {
    return 'Your Keycloak account has no email address. Add email to the user profile in Keycloak.'
  }
  if (err?.message?.includes('userinfo')) {
    return 'Could not load your profile from Keycloak. Check network access from Overleaf to Keycloak.'
  }
  return 'Sign-in failed. Please try again or contact your administrator.'
}

function keycloakLogin(req, res, next) {
  const callbackUrl = getCanonicalCallbackUrl(req)
  logger.debug({ callbackUrl }, 'Keycloak OIDC login redirect_uri')
  passport.authenticate('keycloak', {
    callbackURL: callbackUrl,
    promptLogin: Boolean(req.query.reauth),
  })(req, res, next)
}

function keycloakRegister(req, res) {
  const config = getKeycloakConfig(req)
  return res.redirect(config.registrationUrl)
}

function keycloakCallback(req, res, next) {
  const callbackUrl = getCanonicalCallbackUrl(req)
  logger.debug(
    { callbackUrl, hasSession: Boolean(req.session) },
    'Keycloak OIDC callback redirect_uri'
  )

  passport.authenticate(
    'keycloak',
    { keepSessionInfo: true, callbackURL: callbackUrl },
    async (err, user, info) => {
      if (err) {
        const detail = formatKeycloakAuthError(err)
        logger.error({ err, ...detail, callbackUrl }, 'Keycloak passport callback error')
        if (req.session) {
          req.session.keycloakAuthErrorDetail = detail
          req.session.keycloakAuthErrorMessage = getAuthErrorUserMessage(err)
          await promisify(req.session.save.bind(req.session))()
        }
        return res.redirect('/login?auth_error=callback')
      }
      if (!user) {
        logger.warn({ info, callbackUrl }, 'Keycloak passport callback returned no user')
        return res.redirect('/login?auth_error=denied')
      }

      delete req.session?.keycloakAuthErrorDetail

      if (!isOverleafAccessAllowed(user)) {
        req.session.keycloakPendingUserId = user._id
        if (req.session?.keycloakIdToken) {
          await promisify(req.session.save.bind(req.session))()
        }
        return res.redirect('/account-pending')
      }

      AuthenticationController.setAuditInfo(req, { method: 'Keycloak login' })
      if (user._justRegistered) {
        req.session.justRegistered = true
      }

      try {
        await AuthenticationController.promises.finishLogin(user, req, res)
      } catch (error) {
        logger.error({ err: error }, 'Keycloak finishLogin failed')
        next(error)
      }
    }
  )(req, res, next)
}

async function keycloakLogout(req, res, next) {
  try {
    const logoutUrl = await prepareKeycloakLogout(req)
    return res.redirect(logoutUrl)
  } catch (error) {
    next(error)
  }
}

function keycloakLoggedOut(req, res) {
  res.render('user/keycloakLoggedOut', {
    title: 'logged_out',
    metadata: { robotsNoindexNofollow: true },
  })
}

export default {
  keycloakLogin,
  keycloakRegister,
  keycloakCallback,
  keycloakLogout: expressify(keycloakLogout),
  keycloakLoggedOut,
  getAuthErrorUserMessage,
}
