import meSpeak from 'mespeak'
import config from 'mespeak/src/mespeak_config.json'
import voice from 'mespeak/voices/en/en-us.json'

meSpeak.loadConfig(config)
meSpeak.loadVoice(voice)
self.onmessage = ({ data }: { data: { id: number; text: string } }) => {
  const wav = meSpeak.speak(data.text, { rawdata: true, speed: 155, pitch: 50 })
  self.postMessage({ id: data.id, wav }, { transfer: wav ? [wav] : [] })
}
