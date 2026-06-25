import KeycloakAuthRouter from './app/src/KeycloakAuthRouter.mjs'
import { setupKeycloakPassport } from './app/src/KeycloakStrategy.mjs'
import { User } from '../../app/src/models/User.js'

/** @type {import('../../../types/web-module').WebModule} */
const KeycloakAuthModule = {
  router: KeycloakAuthRouter,
  hooks: {
    passportSetup(passport, callback) {
      try {
        setupKeycloakPassport(passport)
        callback()
      } catch (error) {
        callback(error)
      }
    },
    promises: {
      async preFinishLogin(req, res, user) {
        const idToken = req.session?.keycloakIdToken
        const refreshToken = req.session?.keycloakRefreshToken
        if (!user?._id || (!idToken && !refreshToken)) {
          return
        }
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              ...(idToken ? { keycloakIdToken: idToken } : {}),
              ...(refreshToken ? { keycloakRefreshToken: refreshToken } : {}),
            },
          }
        ).exec()
      },
    },
  },
}

export default KeycloakAuthModule
