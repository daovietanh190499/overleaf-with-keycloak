import { expressify } from '@overleaf/promise-utils'
import OError from '@overleaf/o-error'
import AuthenticationManager from '../../../../app/src/Features/Authentication/AuthenticationManager.mjs'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import UserRegistrationHandler from '../../../../app/src/Features/User/UserRegistrationHandler.mjs'

async function register(req, res, next) {
  const { email, password, first_name, last_name } = req.body

  const invalidEmail = AuthenticationManager.validateEmail(email || '')
  if (invalidEmail) {
    return res.status(400).json({
      message: {
        type: 'error',
        text: invalidEmail.message,
        key: 'invalid-email',
      },
    })
  }

  const invalidPassword = AuthenticationManager.validatePassword(
    password || '',
    email
  )
  if (invalidPassword) {
    return res.status(400).json({
      message: AuthenticationManager.getMessageForInvalidPasswordError(
        invalidPassword,
        req
      ),
    })
  }

  try {
    const user = await UserRegistrationHandler.promises.registerNewUser({
      email,
      password,
      first_name,
      last_name,
    })

    req.session.justRegistered = true
    AuthenticationController.setAuditInfo(req, { method: 'Email registration' })
    await AuthenticationController.promises.finishLogin(user, req, res)
  } catch (error) {
    if (error.message === 'EmailAlreadyRegistered') {
      return res.status(400).json({
        message: {
          type: 'error',
          text: req.i18n.translate('email_already_registered'),
          key: 'email-already-registered',
        },
      })
    }
    if (error.message === 'request is not valid') {
      return res.status(400).json({
        message: {
          type: 'error',
          text: req.i18n.translate('invalid_email_or_password'),
          key: 'invalid-registration',
        },
      })
    }
    return next(OError.tag(error, 'public registration failed'))
  }
}

export default {
  register: expressify(register),
}
