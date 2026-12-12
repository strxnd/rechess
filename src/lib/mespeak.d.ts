declare module 'mespeak' {
  const voice: {
    loadConfig: (config: object) => void
    loadVoice: (data: object) => void
    speak: (text: string, options: { rawdata: true; speed: number; pitch: number }) => ArrayBuffer | null
  }
  export default voice
}
