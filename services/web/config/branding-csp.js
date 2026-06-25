/**
 * Collect external image origins for Content-Security-Policy img-src.
 */

function extractOriginsFromValue(value) {
  if (!value || typeof value !== 'string') {
    return []
  }

  const origins = new Set()
  for (const match of value.matchAll(/https?:\/\/[^\s'")]+/g)) {
    try {
      origins.add(new URL(match[0]).origin)
    } catch {
      // ignore invalid URLs
    }
  }
  return [...origins]
}

function collectCspImgSrcExtra(env = process.env, branding = {}) {
  const extra = new Set()

  if (env.OVERLEAF_CSP_IMG_SRC_EXTRA) {
    env.OVERLEAF_CSP_IMG_SRC_EXTRA.split(/[,\s]+/)
      .filter(Boolean)
      .forEach(source => extra.add(source))
  }

  const urlSources = [
    env.OVERLEAF_NAVBAR_LOGO_URL,
    env.OVERLEAF_NAVBAR_LOGO_LOGIN_URL,
    env.OVERLEAF_NAVBAR_LOGO_HOMEPAGE_URL,
    env.OVERLEAF_HEADER_IMAGE_URL,
    branding?.logos?.navbar,
    branding?.logos?.navbarLogin,
    branding?.logos?.navbarHomepage,
  ]

  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('OVERLEAF_CSS_VAR__') && value) {
      urlSources.push(value)
    }
  }

  for (const value of Object.values(branding?.cssVars || {})) {
    urlSources.push(value)
  }

  for (const src of urlSources) {
    extractOriginsFromValue(src).forEach(origin => extra.add(origin))
  }

  return [...extra]
}

function buildDefaultImgSrcDirective(imgSrcExtra = []) {
  const sources = ["'self'", ...imgSrcExtra]
  return `img-src ${sources.join(' ')}`
}

function buildIdeImgSrcDirective(imgSrcExtra = []) {
  const sources = ["'self'", 'data:', 'blob:', ...imgSrcExtra]
  return `img-src ${sources.join(' ')}`
}

module.exports = {
  extractOriginsFromValue,
  collectCspImgSrcExtra,
  buildDefaultImgSrcDirective,
  buildIdeImgSrcDirective,
}
