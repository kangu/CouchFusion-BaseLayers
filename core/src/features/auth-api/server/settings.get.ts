import { defineEventHandler, setHeader } from '#core/server/http'
import { publicSettings } from '#core/options'
import { getCouchDBSettings } from '#core/server/settings'
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  return publicSettings(await getCouchDBSettings(event))
})
