import OAuth2Strategy from 'passport-oauth2'
import util from 'node:util'
import querystring from 'node:querystring'
import logger from '@overleaf/logger'
import { User } from '../../../../app/src/models/User.js'
import UserCreator from '../../../../app/src/Features/User/UserCreator.mjs'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'
import {
  getCanonicalCallbackUrl,
  getKeycloakConfig,
  resolveKeycloakProfile,
  resolveKeycloakAccessEnabled,
  resolveOverleafAccessEnabled,
  normalizeKeycloakEmail,
} from './KeycloakConfig.mjs'

const PROVIDER_ID = 'keycloak'

function KeycloakOAuth2Strategy(options, verify) {
  OAuth2Strategy.call(this, options, verify)
  this.name = PROVIDER_ID
}

util.inherits(KeycloakOAuth2Strategy, OAuth2Strategy)

KeycloakOAuth2Strategy.prototype.authorizationParams = function (options) {
  const params = {}
  if (options.promptLogin) {
    params.prompt = 'login'
  }
  return params
}

function storeKeycloakTokens(req, accessToken, refreshToken, params) {
  if (params?.id_token) {
    req.session.keycloakIdToken = params.id_token
  }
  if (refreshToken) {
    req.session.keycloakRefreshToken = refreshToken
  }
  if (accessToken) {
    req.session.keycloakAccessToken = accessToken
  }
}

async function findOrCreateKeycloakUser(
  profile,
  config,
  { idToken, accessToken, refreshToken } = {}
) {
  const sub = profile.sub
  const email = normalizeKeycloakEmail(profile)
  const firstName = profile.given_name || profile.preferred_username || ''
  const lastName = profile.family_name || ''

  if (!sub) {
    throw new Error('Keycloak profile is missing subject identifier')
  }
  if (!email) {
    throw new Error('Keycloak account has no email address')
  }

  const claimAccessEnabled = resolveKeycloakAccessEnabled({
    profile,
    idToken,
    config,
  })
  const overleafAccessEnabled = resolveOverleafAccessEnabled({
    profile,
    idToken,
    accessToken,
    config,
  })

  logger.debug(
    {
      email,
      claimAccessEnabled,
      overleafAccessEnabled,
      requiredRole: config.requiredRole,
      requiredGroup: config.requiredGroup,
      realmRoles: profile?.realm_access?.roles,
      clientRoles: profile?.resource_access?.[config.clientId]?.roles,
      groups: profile?.groups,
    },
    'resolved Keycloak access for user'
  )

  let user = await UserGetter.promises.getUserByAnyEmail(email)
  let justRegistered = false

  if (!user) {
    user = await UserCreator.promises.createNewUser(
      {
        holdingAccount: false,
        email,
        first_name: firstName,
        last_name: lastName,
        overleafAccessEnabled,
      },
      {}
    )
    justRegistered = true
  } else {
    const update = {
      first_name: firstName || user.first_name,
      last_name: lastName || user.last_name,
    }

    if (user.holdingAccount) {
      update.holdingAccount = false
      justRegistered = true
    }

    if (!user.isAdmin) {
      update.overleafAccessEnabled = overleafAccessEnabled
    }

    await User.updateOne({ _id: user._id }, { $set: update }).exec()
  }

  const postLoginUpdate = {
    $addToSet: {
      thirdPartyIdentifiers: {
        providerId: PROVIDER_ID,
        externalUserId: sub,
      },
    },
  }

  const tokenFields = {}
  if (idToken) {
    tokenFields.keycloakIdToken = idToken
  }
  if (refreshToken) {
    tokenFields.keycloakRefreshToken = refreshToken
  }
  if (Object.keys(tokenFields).length > 0) {
    postLoginUpdate.$set = tokenFields
  }

  await User.updateOne({ _id: user._id }, postLoginUpdate).exec()

  user = await UserGetter.promises.getUser(user._id)
  user._justRegistered = justRegistered
  return user
}

function patchKeycloakTokenExchange(oauth2, config) {
  const { clientId, clientSecret, clientAuthMethod } = config

  oauth2._clientId = clientId
  oauth2._clientSecret = clientSecret

  if (clientAuthMethod !== 'client_secret_basic') {
    return
  }

  logger.debug(
    { clientAuthMethod },
    'Keycloak token exchange uses client_secret_basic'
  )

  oauth2.getOAuthAccessToken = function (code, params, callback) {
    params = params || {}
    params.client_id = clientId
    const codeParam =
      params.grant_type === 'refresh_token' ? 'refresh_token' : 'code'
    params[codeParam] = code

    const postData = querystring.stringify(params)
    const authorization = `Basic ${Buffer.from(
      `${clientId}:${clientSecret}`,
      'utf8'
    ).toString('base64')}`

    oauth2._request(
      'POST',
      oauth2._getAccessTokenUrl(),
      {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: authorization,
      },
      postData,
      null,
      function (error, data) {
        if (error) {
          return callback(error)
        }

        let results
        try {
          results = JSON.parse(data)
        } catch {
          results = querystring.parse(data)
        }

        if (results.error) {
          const err = new Error(
            results.error_description || results.error || 'Token request failed'
          )
          err.oauthError = results.error
          return callback(err)
        }

        const accessToken = results.access_token
        const refreshToken = results.refresh_token
        delete results.refresh_token
        callback(null, accessToken, refreshToken, results)
      }
    )
  }
}

function keycloakVerify(req, accessToken, refreshToken, params, profile, done) {
  const startedAt = Date.now()
  const config = getKeycloakConfig(req)
  const idToken = params?.id_token

  storeKeycloakTokens(req, accessToken, refreshToken, params)

  resolveKeycloakProfile({
    issuer: config.issuer,
    accessToken,
    idToken,
  })
    .then(keycloakProfile =>
      findOrCreateKeycloakUser(keycloakProfile, config, {
        idToken,
        accessToken,
        refreshToken,
      })
    )
    .then(user => {
      req.user_info = { auth_provider: PROVIDER_ID }
      logger.debug(
        { email: user.email, durationMs: Date.now() - startedAt },
        'Keycloak callback completed'
      )
      done(null, user)
    })
    .catch(error => {
      logger.error(
        { err: error, durationMs: Date.now() - startedAt },
        'Keycloak callback failed'
      )
      done(error)
    })
}

export function setupKeycloakPassport(passport) {
  const config = getKeycloakConfig()
  if (!config) {
    return
  }

  const callbackUrl = getCanonicalCallbackUrl()

  logger.debug(
    { issuer: config.issuer, callbackUrl },
    'setting up Keycloak passport strategy'
  )

  passport.use(
    PROVIDER_ID,
    new KeycloakOAuth2Strategy(
      {
        authorizationURL: `${config.issuer}/protocol/openid-connect/auth`,
        tokenURL: `${config.issuer}/protocol/openid-connect/token`,
        clientID: config.clientId,
        clientSecret: config.clientSecret,
        callbackURL: callbackUrl,
        scope: ['openid', 'email', 'profile'],
        passReqToCallback: true,
        proxy: true,
        skipUserProfile: true,
      },
      keycloakVerify
    )
  )

  const strategy = passport._strategy(PROVIDER_ID)
  patchKeycloakTokenExchange(strategy._oauth2, config)
}

export { isKeycloakEnabled } from './KeycloakConfig.mjs'
