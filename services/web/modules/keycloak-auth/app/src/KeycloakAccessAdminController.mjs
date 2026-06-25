import { expressify } from '@overleaf/promise-utils'
import { User } from '../../../../app/src/models/User.js'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'

async function listPendingUsers(req, res) {
  const users = await User.find(
    { overleafAccessEnabled: false, isAdmin: { $ne: true } },
    { email: 1, first_name: 1, last_name: 1, signUpDate: 1 }
  )
    .sort({ signUpDate: -1 })
    .limit(200)
    .exec()

  res.json({
    users: users.map(user => ({
      id: user._id.toString(),
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      signUpDate: user.signUpDate,
    })),
  })
}

async function setUserAccess(req, res) {
  const enabled = req.body.enabled === true || req.body.enabled === 'true'
  const user = await UserGetter.promises.getUser(req.params.userId, {
    _id: 1,
    email: 1,
    isAdmin: 1,
  })

  if (!user) {
    return res.sendStatus(404)
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { overleafAccessEnabled: enabled } }
  ).exec()

  res.json({
    id: user._id.toString(),
    email: user.email,
    overleafAccessEnabled: enabled,
  })
}

export default {
  listPendingUsers: expressify(listPendingUsers),
  setUserAccess: expressify(setUserAccess),
}
