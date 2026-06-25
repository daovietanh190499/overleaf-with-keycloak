import crypto from 'node:crypto'
import path from 'node:path'
import Settings from '@overleaf/settings'
import {
  collectCspImgSrcExtra,
  buildDefaultImgSrcDirective,
  buildIdeImgSrcDirective,
} from '../../../config/branding-csp.js'

export default function ({
  reportUri,
  reportPercentage,
  reportOnly = false,
  exclude = [],
  viewDirectives = {},
  imgSrcExtra: configuredImgSrcExtra,
}) {
  const header = reportOnly
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy'

  const imgSrcExtra =
    configuredImgSrcExtra ??
    collectCspImgSrcExtra(process.env, Settings.branding)

  const resolvedViewDirectives = { ...viewDirectives }
  if (resolvedViewDirectives['app/views/project/ide-react']) {
    resolvedViewDirectives['app/views/project/ide-react'] = [
      buildIdeImgSrcDirective(imgSrcExtra),
    ]
  }

  const defaultPolicy = buildDefaultPolicy(reportUri, undefined, imgSrcExtra)

  return function (req, res, next) {
    // set the default policy
    res.set(header, defaultPolicy)
    if (reportUri) {
      res.set('Reporting-Endpoints', `csp-endpoint="${reportUri}"`)
    }

    const originalRender = res.render

    res.render = (...args) => {
      const view = relativeViewPath(args[0])

      if (exclude.includes(view)) {
        // remove the default policy
        res.removeHeader(header)
        res.removeHeader('Reporting-Endpoints')
      } else {
        // set the view policy
        res.locals.cspEnabled = true

        const scriptNonce = crypto.randomBytes(16).toString('base64')

        res.locals.scriptNonce = scriptNonce

        const policy = buildViewPolicy(
          scriptNonce,
          reportPercentage,
          reportUri,
          resolvedViewDirectives[view]
        )

        // Note: https://csp-evaluator.withgoogle.com/ is useful for checking the policy

        res.set(header, policy)
      }

      originalRender.apply(res, args)
    }

    next()
  }
}

export const buildDefaultPolicy = (reportUri, styleSrc, imgSrcExtra = []) => {
  const directives = [
    `base-uri 'none'`, // forbid setting a "base" element
    `default-src 'none'`, // forbid loading anything from a "src" attribute
    `form-action 'none'`, // forbid setting a form action
    `frame-ancestors 'none'`, // forbid loading embedded content
    buildDefaultImgSrcDirective(imgSrcExtra),
  ]

  if (reportUri) {
    directives.push(`report-uri ${reportUri}`)
    directives.push(`report-to csp-endpoint`)
  }

  if (styleSrc) {
    directives.push(`style-src ${styleSrc}`)
  }

  return directives.join('; ')
}

const buildViewPolicy = (
  scriptNonce,
  reportPercentage,
  reportUri,
  viewDirectives
) => {
  const directives = [
    `script-src 'nonce-${scriptNonce}' 'unsafe-inline' 'strict-dynamic' https: 'report-sample'`, // only allow scripts from certain sources
    `object-src 'none'`, // forbid loading an "object" element
    `base-uri 'none'`, // forbid setting a "base" element
    ...(viewDirectives ?? []),
  ]

  if (reportUri) {
    // enable the report URI for a percentage of CSP-enabled requests
    const belowReportCutoff = Math.random() * 100 <= reportPercentage

    if (belowReportCutoff) {
      directives.push(`report-uri ${reportUri}`)
      directives.push(`report-to csp-endpoint`)
    }
  }

  return directives.join('; ')
}

const webRoot = path.resolve(import.meta.dirname, '..', '..', '..')

// build the view path relative to the web root
function relativeViewPath(view) {
  return path.isAbsolute(view)
    ? path.relative(webRoot, view)
    : path.join('app', 'views', view)
}

export function removeCSPHeaders(res) {
  res.removeHeader('Content-Security-Policy')
  res.removeHeader('Content-Security-Policy-Report-Only')
}

/**
 * WARNING: allowing inline styles can open a security hole;
 * this is intended only for use in specific circumstances, such as Safari's built-in PDF viewer.
 */
export function allowUnsafeInlineStyles(res) {
  res.set(
    'Content-Security-Policy',
    buildDefaultPolicy(undefined, "'unsafe-inline'")
  )
}
