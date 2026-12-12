import { forSpeech } from './notation'
import { get, notify } from './store'

let audio: AudioContext | undefined
export function sound(cue: 'move' | 'capture' | 'success' | 'error' | 'finish' = 'move') {
  const { sound, volume } = get().settings
  if (!sound || !volume || !window.AudioContext) return
  try {
    const ctx = (audio ??= new AudioContext())
    if (ctx.state === 'suspended') void ctx.resume()
    const tones = {
      move: [345],
      capture: [195, 132],
      success: [523, 659, 784],
      error: [293, 220],
      finish: [440, 554, 659, 880],
    }[cue]
    const click = cue === 'move' || cue === 'capture'
    tones.forEach((hz, i) => {
      const src = ctx.createOscillator(),
        amp = ctx.createGain()
      const start = ctx.currentTime + i * (click ? 0.022 : 0.08)
      src.type = click ? 'triangle' : 'sine'
      src.frequency.setValueAtTime(hz, start)
      if (click) src.frequency.exponentialRampToValueAtTime(hz * 0.38, start + 0.05)
      amp.gain.setValueAtTime(0.001, start)
      amp.gain.exponentialRampToValueAtTime(volume * (click ? 0.003 : 0.0019), start + 0.004)
      amp.gain.exponentialRampToValueAtTime(0.0001, start + (click ? 0.09 : 0.32))
      src.connect(amp).connect(ctx.destination)
      src.start(start)
      src.stop(start + 0.35)
    })
  } catch {
    /* Sound is optional on machines without an audio output. */
  }
}
let speaker: Worker | undefined
let narration: AudioBufferSourceNode | undefined
let request = 0
export function silence() {
  request++
  window.speechSynthesis?.cancel()
  narration?.stop()
  narration = undefined
}
function speechError() {
  notify('The local voice could not start. Check the audio output.', true)
}
function bundledVoice() {
  const worker = new Worker(new URL('./narration.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = async ({ data }: { data: { id: number; wav: ArrayBuffer | null } }) => {
    if (data.id !== request || !audio) return
    if (!data.wav) {
      speechError()
      return
    }
    try {
      const sample = await audio.decodeAudioData(data.wav)
      if (data.id !== request) return
      const source = audio.createBufferSource(),
        volume = audio.createGain()
      volume.gain.value = get().settings.volume / 100
      source.buffer = sample
      source.connect(volume).connect(audio.destination)
      narration = source
      source.start()
    } catch {
      speechError()
    }
  }
  worker.onerror = () => {
    worker.terminate()
    speaker = undefined
    speechError()
  }
  return worker
}
export function narrate(text: string) {
  silence()
  const spoken = forSpeech(text)
  const voice = window.speechSynthesis?.getVoices().find((v) => v.localService && /^en/i.test(v.lang))
  const id = request
  function speakOffline() {
    if (id !== request) return
    try {
      const ctx = (audio ??= new AudioContext())
      if (ctx.state === 'suspended') void ctx.resume().catch(speechError)
      speaker ??= bundledVoice()
      speaker.postMessage({ id, text: spoken })
    } catch {
      speechError()
    }
  }
  if (!voice) {
    speakOffline()
    return
  }
  const utterance = new SpeechSynthesisUtterance(spoken)
  utterance.voice = voice
  utterance.rate = 0.95
  utterance.volume = get().settings.volume / 100
  utterance.onerror = speakOffline
  window.speechSynthesis.speak(utterance)
}
