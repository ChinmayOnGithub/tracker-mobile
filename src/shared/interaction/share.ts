import { Alert, Share } from 'react-native'
import { HapticsService } from './haptics'

export async function shareTextContent(params: {
  title: string
  message: string
}): Promise<boolean> {
  try {
    const result = await Share.share({
      title: params.title,
      message: params.message,
    })
    if (result.action === Share.sharedAction) {
      HapticsService.triggerAction('saveSuccess')
      return true
    }
    return false
  } catch (err) {
    HapticsService.triggerAction('error')
    Alert.alert(
      'Share Failed',
      err instanceof Error ? err.message : 'Unable to share content.'
    )
    return false
  }
}
