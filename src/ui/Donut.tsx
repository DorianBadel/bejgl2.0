import { RGBA, StyledText, type TextChunk, type TextRenderable } from "@opentui/core"
import { useEffect, useRef } from "react"

const LUMA = ".,-~:;=!*#$@"
// crust in shadow → golden → sesame-cream highlight
const SHADES = ["#5c3d24", "#7d5230", "#a06a3c", "#c4854b", "#e0a868", "#f0c98e", "#faebc8"].map((h) => RGBA.fromHex(h))

let boost = 0
// module-level so the spin carries on seamlessly across remounts and resizes
let A = 1
let B = 0.5
/** Gives the donut a spin that eases back to idle. Called when something is saved. */
export function kickDonut() {
  boost = 1
}

function renderFrame(w: number, h: number, A: number, B: number): TextChunk[] {
  const out = new Int8Array(w * h).fill(-1)
  const zbuf = new Float32Array(w * h)
  const R1 = 1
  const R2 = 2
  const K2 = 5
  // terminal cells are about twice as tall as wide, hence the 2:1 x/y scale
  const K1y = (h * K2 * 0.46) / (R1 + R2)
  const K1x = Math.min(K1y * 2, (w * K2 * 0.48) / (R1 + R2))
  const cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B)
  for (let theta = 0; theta < 6.28; theta += 0.09) {
    const ct = Math.cos(theta), st = Math.sin(theta)
    for (let phi = 0; phi < 6.28; phi += 0.03) {
      const cp = Math.cos(phi), sp = Math.sin(phi)
      const cx = R2 + R1 * ct
      const cy = R1 * st
      const x = cx * (cB * cp + sA * sB * sp) - cy * cA * sB
      const y = cx * (sB * cp - sA * cB * sp) + cy * cA * cB
      const ooz = 1 / (K2 + cA * cx * sp + cy * sA)
      const xp = Math.floor(w / 2 + K1x * ooz * x)
      const yp = Math.floor(h / 2 - K1y * ooz * y)
      if (xp < 0 || xp >= w || yp < 0 || yp >= h) continue
      const L = cp * ct * sB - cA * ct * sp - sA * st + cB * (cA * st - ct * sA * sp)
      const i = xp + yp * w
      if (ooz > zbuf[i]!) {
        zbuf[i] = ooz
        out[i] = Math.max(0, Math.floor(L * 8))
      }
    }
  }
  // merge neighbouring cells of the same shade into one chunk
  const chunks: TextChunk[] = []
  for (let y = 0; y < h; y++) {
    let run = ""
    let shade = -2
    const flush = () => {
      if (run) chunks.push({ __isChunk: true, text: run, fg: shade >= 0 ? SHADES[shade] : undefined })
      run = ""
    }
    for (let x = 0; x < w; x++) {
      const l = out[x + y * w]!
      const s = l < 0 ? -1 : Math.min(SHADES.length - 1, Math.floor((l / 11) * SHADES.length))
      if (s !== shade) {
        flush()
        shade = s
      }
      run += l < 0 ? " " : LUMA[l]
    }
    flush()
    shade = -2
    if (y < h - 1) chunks.push({ __isChunk: true, text: "\n" })
  }
  return chunks
}

/** The spinning bejgl. Draws straight into the text renderable, bypassing React per frame. */
export function Donut({ width, height, paused = false }: { width: number; height: number; paused?: boolean }) {
  const ref = useRef<TextRenderable>(null)
  useEffect(() => {
    const tick = () => {
      if (paused) return
      const speed = 1 + boost * 7
      boost *= 0.93
      if (boost < 0.01) boost = 0
      A += 0.035 * speed
      B += 0.016 * speed
      // the renderer can be torn down (quit) between two ticks
      if (!ref.current || ref.current.isDestroyed) return clearInterval(id)
      ref.current.content = new StyledText(renderFrame(width, height, A, B))
    }
    const id = setInterval(tick, 50)
    tick()
    return () => clearInterval(id)
  }, [width, height, paused])
  return <text ref={ref} width={width} height={height} selectable={false} />
}
