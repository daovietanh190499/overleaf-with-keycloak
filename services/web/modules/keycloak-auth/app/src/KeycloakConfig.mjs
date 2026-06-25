import Settings from '@overleaf/settings'

export function isKeycloakEnabled() {
  return Boolean(Settings.keycloak?.enable)
}

export function isKeycloakOnly() {
  return isKeycloakEnabled() && Boolean(Settings.keycloak?.only)
}

/**
 * When enabled, all web API routes require a logged-in session (Keycloak or
 * email/password) unless explicitly whitelisted.
 */
export function isRequireApiAuthEnabled() {
  if (process.env.OVERLEAF_REQUIRE_AUTHENTICATED_API === 'true') {
    return true
  }
  if (process.env.OVERLEAF_REQUIRE_AUTHENTICATED_API === 'false') {
    return false
  }
  if (!isKeycloakEnabled()) {
    return false
  }
  return Settings.keycloak?.requireApiAuth !== false
}

export function isAccessApprovalRequired() {
  return (
    isKeycloakEnabled() &&
    Settings.keycloak?.requireAccessEnabled !== false
  )
}

function getRequiredAccessRole() {
  return (
    process.env.OVERLEAF_KEYCLOAK_REQUIRED_ROLE ||
    Settings.keycloak?.requiredRole ||
    ''
  ).trim()
}

function getRequiredAccessGroup() {
  return (
    process.env.OVERLEAF_KEYCLOAK_REQUIRED_GROUP ||
    Settings.keycloak?.requiredGroup ||
    ''
  ).trim()
}

function getClientAuthMethod() {
  const method = (
    process.env.OVERLEAF_KEYCLOAK_CLIENT_AUTH_METHOD ||
    Settings.keycloak?.clientAuthMethod ||
    'client_secret_post'
  ).trim()

  if (
    method === 'client_secret_post' ||
    method === 'client_secret_basic' ||
    method === 'basic'
  ) {
    return method === 'basic' ? 'client_secret_basic' : method
  }

  return 'client_secret_post'
}

function isLocalHost(host) {
  if (!host) {
    return true
  }
  const hostname = host.split(':')[0].toLowerCase()
  return hostname === 'localhost' || hostname === '127.0.0.1'
}

function keycloakIssuerUsesHttps() {
  const issuer =
    process.env.OVERLEAF_KEYCLOAK_ISSUER || Settings.keycloak?.issuer || ''
  return issuer.startsWith('https://')
}

function getRequestProtocol(req) {
  const host = req.get('host')

  // Production: always use HTTPS for OIDC redirects when Keycloak is on HTTPS.
  // Proxies often forward X-Forwarded-Proto: http on the internal hop.
  if (host && !isLocalHost(host) && keycloakIssuerUsesHttps()) {
    return 'https'
  }

  const forwardedProto = req.get('x-forwarded-proto')
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim()
  }
  if (host && !isLocalHost(host)) {
    return 'https'
  }
  return req.protocol || 'http'
}

/**
 * When OVERLEAF_SITE_URL is unset, infer the public Overleaf URL from the
 * Keycloak issuer (e.g. keycloak.example.com → overleaf.example.com).
 */
function inferSiteUrlFromKeycloakIssuer() {
  const issuer =
    process.env.OVERLEAF_KEYCLOAK_ISSUER || Settings.keycloak?.issuer
  if (!issuer) {
    return null
  }

  try {
    const url = new URL(issuer.replace(/\/$/, ''))
    const hostname = url.hostname.replace(/^keycloak\./i, 'overleaf.')
    if (hostname !== url.hostname) {
      return `${url.protocol}//${hostname}`
    }
  } catch {
    // ignore invalid issuer URL
  }

  return null
}

/**
 * Public base URL for OIDC redirect URIs.
 */
export function getPublicBaseUrl(req) {
  if (process.env.OVERLEAF_SITE_URL) {
    return process.env.OVERLEAF_SITE_URL.replace(/\/$/, '')
  }

  const inferred = inferSiteUrlFromKeycloakIssuer()
  if (inferred) {
    return inferred
  }

  if (req) {
    const host = req.get('host')
    if (host) {
      return `${getRequestProtocol(req)}://${host}`
    }
  }

  return (Settings.siteUrl || 'http://localhost').replace(/\/$/, '')
}

/**
 * Canonical HTTPS base URL for OIDC redirect URIs (login, logout, callback).
 * Prefer OVERLEAF_SITE_URL — never http on production hosts when Keycloak uses https.
 */
export function getOidcPublicBaseUrl(req) {
  if (process.env.OVERLEAF_SITE_URL) {
    return process.env.OVERLEAF_SITE_URL.replace(/\/$/, '')
  }

  const inferred = inferSiteUrlFromKeycloakIssuer()
  if (inferred) {
    return inferred
  }

  const host = req?.get('host')
  if (host && keycloakIssuerUsesHttps() && !isLocalHost(host)) {
    return `https://${host}`
  }

  return getPublicBaseUrl(req)
}

function buildCallbackUrl(req) {
  if (process.env.OVERLEAF_KEYCLOAK_CALLBACK_URL) {
    return process.env.OVERLEAF_KEYCLOAK_CALLBACK_URL.replace(/\/$/, '')
  }
  return `${getOidcPublicBaseUrl(req)}/auth/keycloak/callback`
}

/**
 * Stable OIDC redirect_uri — must match Keycloak "Valid redirect URIs" exactly.
 * Prefer env vars over per-request inference to avoid http/https or host drift.
 */
export function getCanonicalCallbackUrl(req) {
  return buildCallbackUrl(req)
}

function buildLogoutRedirectUrl(req) {
  if (process.env.OVERLEAF_KEYCLOAK_POST_LOGOUT_REDIRECT_URI) {
    return process.env.OVERLEAF_KEYCLOAK_POST_LOGOUT_REDIRECT_URI.replace(
      /\/$/,
      ''
    )
  }
  // Dedicated route — register this exact URI in Keycloak "Valid post logout redirect URIs".
  return `${getOidcPublicBaseUrl(req)}/auth/keycloak/logged-out`
}

function buildRegistrationUrl(issuer, { clientId, callbackUrl }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
  })

  return `${issuer}/protocol/openid-connect/registrations?${params.toString()}`
}

export function getKeycloakConfig(req) {
  const config = Settings.keycloak
  if (!config?.enable) {
    return null
  }

  const issuer = config.issuer?.replace(/\/$/, '')
  const clientId = (config.clientId || '').trim()
  const clientSecret = (config.clientSecret || '').trim()

  if (!issuer || !clientId || !clientSecret) {
    throw new Error(
      'Keycloak is enabled but issuer, clientId, or clientSecret is missing'
    )
  }

  if (clientSecret === 'your-client-secret') {
    throw new Error(
      'OVERLEAF_KEYCLOAK_CLIENT_SECRET is still the placeholder "your-client-secret"'
    )
  }

  const callbackUrl = buildCallbackUrl(req)

  return {
    issuer,
    clientId,
    clientSecret,
    clientAuthMethod: getClientAuthMethod(),
    callbackUrl,
    logoutRedirectUrl: buildLogoutRedirectUrl(req),
    registrationUrl: buildRegistrationUrl(issuer, {
      clientId: config.clientId,
      callbackUrl,
    }),
    accessEnabledClaim: config.accessEnabledClaim || 'enabled',
    requiredRole: getRequiredAccessRole(),
    requiredGroup: getRequiredAccessGroup(),
  }
}

/**
 * Keycloak OIDC end-session endpoint (RP-initiated logout).
 * Recommended query params: id_token_hint, post_logout_redirect_uri, client_id
 * @see https://www.keycloak.org/docs/latest/securing_apps/#logout
 */
export function buildKeycloakLogoutUrl({ idTokenHint, req } = {}) {
  const config = getKeycloakConfig(req)
  if (!config?.issuer) {
    return null
  }

  const params = new URLSearchParams()

  if (idTokenHint) {
    params.set('id_token_hint', idTokenHint)
  }

  params.set('client_id', config.clientId)
  params.set('post_logout_redirect_uri', config.logoutRedirectUrl)

  const logoutUrl = `${config.issuer}/protocol/openid-connect/logout?${params.toString()}`
  return logoutUrl
}

/**
 * Revoke Keycloak refresh token (best-effort, before browser logout redirect).
 */
export async function revokeKeycloakTokens({ refreshToken, req }) {
  const config = getKeycloakConfig(req)
  if (!config?.issuer || !refreshToken) {
    return
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    token: refreshToken,
    token_type_hint: 'refresh_token',
  })

  const response = await fetch(
    `${config.issuer}/protocol/openid-connect/revoke`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }
  )

  if (!response.ok) {
    throw new Error(`Keycloak token revoke failed with status ${response.status}`)
  }
}

export function parseAccessEnabledFromProfile(profile, claimName) {
  const raw =
    profile?.[claimName] ??
    profile?.attributes?.[claimName] ??
    profile?.realm_access?.[claimName]

  if (raw === true || raw === 'true' || raw === 1 || raw === '1') {
    return true
  }
  if (raw === false || raw === 'false' || raw === 0 || raw === '0') {
    return false
  }
  return undefined
}

function hasRole(profile, role, clientId) {
  if (!profile || !role) return false

  // Realm roles
  const realmRoles = profile?.realm_access?.roles
  if (Array.isArray(realmRoles) && realmRoles.includes(role)) return true

  // Client roles (resource_access.{clientId}.roles)
  const clientRoles = profile?.resource_access?.[clientId]?.roles
  if (Array.isArray(clientRoles) && clientRoles.includes(role)) return true

  return false
}

function hasGroup(profile, group) {
  if (!profile || !group) return false
  const groups = profile?.groups
  if (!Array.isArray(groups)) return false

  // Keycloak groups are usually paths like "/overleaf-users"
  if (groups.includes(group)) return true
  if (!group.startsWith('/') && groups.includes(`/${group}`)) return true
  return false
}

export function parseKeycloakAccessEnabled(profile, config) {
  const configuredClaim = parseAccessEnabledFromProfile(
    profile,
    config.accessEnabledClaim
  )
  if (configuredClaim !== undefined) {
    return configuredClaim
  }

  if (config.accessEnabledClaim !== 'enabled') {
    const enabledClaim = parseAccessEnabledFromProfile(profile, 'enabled')
    if (enabledClaim !== undefined) {
      return enabledClaim
    }
  }

  if (config.accessEnabledClaim !== 'overleaf_enabled') {
    const legacyClaim = parseAccessEnabledFromProfile(profile, 'overleaf_enabled')
    if (legacyClaim !== undefined) {
      return legacyClaim
    }
  }

  return undefined
}

function decodeJwtPayload(token) {
  if (!token) {
    return null
  }
  try {
    const segment = token.split('.')[1]
    if (!segment) {
      return null
    }
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
  } catch {
    return null
  }
}

export function buildProfileFromIdToken(idToken) {
  const payload = decodeJwtPayload(idToken)
  if (!payload?.sub) {
    return null
  }
  return payload
}

export function buildProfileFromAccessToken(accessToken) {
  return decodeJwtPayload(accessToken)
}

function mergeProfiles(...profiles) {
  const merged = {}

  for (const profile of profiles) {
    if (!profile) {
      continue
    }

    const realmRoles = [
      ...(merged.realm_access?.roles || []),
      ...(profile.realm_access?.roles || []),
    ]
    if (realmRoles.length > 0) {
      merged.realm_access = { roles: [...new Set(realmRoles)] }
    }

    for (const [clientId, access] of Object.entries(
      profile.resource_access || {}
    )) {
      const clientRoles = [
        ...(merged.resource_access?.[clientId]?.roles || []),
        ...(access.roles || []),
      ]
      merged.resource_access = merged.resource_access || {}
      merged.resource_access[clientId] = {
        roles: [...new Set(clientRoles)],
      }
    }

    const groups = [...(merged.groups || []), ...(profile.groups || [])]
    if (groups.length > 0) {
      merged.groups = [...new Set(groups)]
    }

    for (const [key, value] of Object.entries(profile)) {
      if (key === 'realm_access' || key === 'resource_access' || key === 'groups') {
        continue
      }
      merged[key] = value
    }
  }

  return merged
}

const KEYCLOAK_FETCH_TIMEOUT_MS = parseInt(
  process.env.OVERLEAF_KEYCLOAK_FETCH_TIMEOUT_MS || '15000',
  10
)

export async function fetchKeycloakUserInfo(issuer, accessToken) {
  const response = await fetch(
    `${issuer}/protocol/openid-connect/userinfo`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(KEYCLOAK_FETCH_TIMEOUT_MS),
    }
  )

  if (!response.ok) {
    throw new Error(
      `Keycloak userinfo request failed with status ${response.status}`
    )
  }

  return response.json()
}

export async function resolveKeycloakProfile({ issuer, accessToken, idToken }) {
  const fromAccessToken = buildProfileFromAccessToken(accessToken)
  const fromIdToken = buildProfileFromIdToken(idToken)
  const merged = mergeProfiles(fromAccessToken, fromIdToken)

  if (merged?.sub && normalizeKeycloakEmail(merged)) {
    return merged
  }

  const fromUserInfo = await fetchKeycloakUserInfo(issuer, accessToken)
  return mergeProfiles(fromAccessToken, fromIdToken, fromUserInfo)
}

export function normalizeKeycloakEmail(profile) {
  const email = profile?.email?.trim().toLowerCase()
  if (email) {
    return email
  }

  const preferred = profile?.preferred_username?.trim()
  if (preferred?.includes('@')) {
    return preferred.toLowerCase()
  }

  return null
}

/**
 * Resolve access from userinfo and id_token (Keycloak often omits enabled from userinfo).
 */
export function resolveKeycloakAccessEnabled({ profile, idToken, config }) {
  const fromUserInfo = parseKeycloakAccessEnabled(profile, config)
  if (fromUserInfo !== undefined) {
    return fromUserInfo
  }

  const idTokenPayload = decodeJwtPayload(idToken)
  if (idTokenPayload) {
    const fromIdToken = parseKeycloakAccessEnabled(idTokenPayload, config)
    if (fromIdToken !== undefined) {
      return fromIdToken
    }
  }

  return undefined
}

/**
 * Keycloak blocks disabled users from completing OIDC login, so a successful login
 * means the account is enabled unless a token claim explicitly says otherwise.
 */
export function resolveOverleafAccessEnabled({
  profile,
  idToken,
  accessToken,
  config,
}) {
  const combined = mergeProfiles(
    buildProfileFromAccessToken(accessToken),
    decodeJwtPayload(idToken),
    profile
  )

  // 1) If approval is required, prefer role/group based access.
  if (isAccessApprovalRequired()) {
    const requiredRole = config.requiredRole
    const requiredGroup = config.requiredGroup

    if (requiredRole || requiredGroup) {
      const allowed =
        (requiredRole && hasRole(combined, requiredRole, config.clientId)) ||
        (requiredGroup && hasGroup(combined, requiredGroup))

      return Boolean(allowed)
    }
  }

  // 2) Backwards compatible: explicit boolean claim can still force disable.
  const claimAccessEnabled = resolveKeycloakAccessEnabled({
    profile: combined,
    idToken,
    config,
  })
  if (claimAccessEnabled === false) return false

  // 3) Default allow (Keycloak already blocks truly disabled users).
  return true
}

export function isOverleafAccessAllowed(user) {
  if (!user) {
    return false
  }
  if (user.isAdmin) {
    return true
  }
  if (!isAccessApprovalRequired()) {
    return true
  }
  return user.overleafAccessEnabled !== false
}
