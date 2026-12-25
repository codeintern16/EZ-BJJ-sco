let ctx: AudioContext | null = null

/** 瀏覽器要求先有使用者操作才能播放聲音，因此在按下「開始」時呼叫。 */
export function unlockSound() {
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
}

/** 時間到：三聲短鳴 */
export function playBuzzer() {
  if (!ctx || ctx.state !== 'running') return
  for (let i = 0; i < 3; i++) {
    const start = ctx.currentTime + i * 0.45
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = 660
    gain.gain.setValueAtTime(0.25, start)
    gain.gain.setValueAtTime(0, start + 0.32)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.35)
  }
}
