import logger from '@overleaf/logger'
import { promisify } from 'node:util'
import { User } from '../../../../app/src/models/User.js'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import {
  buildKeycloakLogoutUrl,
  revokeKeycloakTokens,
} from './KeycloakConfig.mjs'

async function clearOverleafSession(req) {
  if (typeof req.logout === 'function') {
    await promisify(req.logout.bind(req))()
  }
  if (req.session) {
    await promisify(req.session.destroy.bind(req.session))()
  }
}

async function loadKeycloakTokens(req) {
  let idToken = req.session?.keycloakIdToken
  let refreshToken = req.session?.keycloakRefreshToken
  const user = SessionManager.getSessionUser(req.session)
  const userId = user?._id || req.session?.keycloakPendingUserId

  if (userId && (!idToken || !refreshToken)) {
    const userWithTokens = await User.findById(userId)
      .select('+keycloakIdToken +keycloakRefreshToken')
      .exec()
    idToken = idToken || userWithTokens?.keycloakIdToken
    refreshToken = refreshToken || userWithTokens?.keycloakRefreshToken
  }

  return { user, userId, idToken, refreshToken }
}

/**
 * End Overleaf session and return the Keycloak OIDC logout URL with standard
 * parameters: id_token_hint, post_logout_redirect_uri, client_id.
 */
export async function prepareKeycloakLogout(req) {
  const { user, userId, idToken, refreshToken } = await loadKeycloakTokens(req)

  if (!idToken) {
    logger.warn(
      { userId },
      'Keycloak logout without id_token_hint — user may see a confirmation screen'
    )
  }

  if (refreshToken) {
    try {
      await revokeKeycloakTokens({ refreshToken, req })
    } catch (err) {
      logger.warn({ err }, 'failed to revoke Keycloak refresh token')
    }
  }

  const logoutUrl = buildKeycloakLogoutUrl({ idTokenHint: idToken, req })
  if (!logoutUrl) {
    throw new Error('Keycloak logout URL could not be built')
  }

  logger.debug(
    {
      postLogoutRedirectUri: new URL(logoutUrl).searchParams.get(
        'post_logout_redirect_uri'
      ),
      hasIdTokenHint: Boolean(idToken),
    },
    'redirecting to Keycloak OIDC logout'
  )

  await clearOverleafSession(req)

  if (userId) {
    await User.updateOne(
      { _id: userId },
      { $unset: { keycloakIdToken: 1, keycloakRefreshToken: 1 } }
    ).exec()
  }

  return logoutUrl
}
