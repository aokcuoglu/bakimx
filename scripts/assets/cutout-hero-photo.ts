/**
 * Landing hero fotoğrafının (eller + telefon) gri arka planını şeffaflaştırır (#1531).
 * Kaynak: public/landing/esantral/eller-telefon.webp (e-santral). Sonuç, kobalt
 * degrade üstünde doğrudan durur; telefon ekran deliği şeffaf kalır (uygulama
 * maketi oradan görünür).
 *
 * Yöntem: kenardan açık ve düşük doygunluklu piksellerin taşkın doldurması +
 * 300 pikselden büyük kapalı cepler; yalnız arka plana 3 px yakın bantta yumuşak
 * alfa ve renk arındırma.
 *
 * Kullanım: bun scripts/assets/cutout-hero-photo.ts <girdi.webp> <çıktı.webp>
 */
import sharp from "sharp"

const [, , src, out] = process.argv
if (!src || !out) {
  console.error("Kullanım: bun scripts/assets/cutout-hero-photo.ts <girdi> <çıktı>")
  process.exit(1)
}

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const W = info.width
const H = info.height
const N = W * H
const lum = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
const sat = (i: number) => Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])

const cand = new Uint8Array(N)
for (let p = 0; p < N; p++) {
  const i = p * 4
  if (data[i + 3] === 255 && lum(i) > 150 && sat(i) < 32) cand[p] = 1
}

// Kenardan taşkın doldurma
const bg = new Uint8Array(N)
const queue = new Int32Array(N)
let head = 0
let tail = 0
const push = (p: number) => {
  if (cand[p] && !bg[p]) {
    bg[p] = 1
    queue[tail++] = p
  }
}
for (let x = 0; x < W; x++) {
  push(x)
  push((H - 1) * W + x)
}
for (let y = 0; y < H; y++) {
  push(y * W)
  push(y * W + W - 1)
}
while (head < tail) {
  const p = queue[head++]
  const x = p % W
  const y = (p / W) | 0
  if (x > 0) push(p - 1)
  if (x < W - 1) push(p + 1)
  if (y > 0) push(p - W)
  if (y < H - 1) push(p + W)
}

// Kapalı cepler (ör. kollar arası): 300 pikselden büyük aday bileşenler
const seen = new Uint8Array(N)
for (let p = 0; p < N; p++) {
  const i = p * 4
  if (!cand[p] && data[i + 3] === 255 && lum(i) > 120 && sat(i) < 30) cand[p] = 2
}
for (let s0 = 0; s0 < N; s0++) {
  if (!cand[s0] || bg[s0] || seen[s0]) continue
  const comp: number[] = []
  const stack = [s0]
  seen[s0] = 1
  while (stack.length) {
    const p = stack.pop() as number
    comp.push(p)
    const x = p % W
    const y = (p / W) | 0
    for (const nb of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (nb >= 0 && cand[nb] && !bg[nb] && !seen[nb]) {
        seen[nb] = 1
        stack.push(nb)
      }
    }
  }
  if (comp.length > 300) for (const p of comp) bg[p] = 1
}

// Arka plana 3 px yakın bant
const band = new Uint8Array(N)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (!bg[y * W + x]) continue
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const xx = x + dx
        const yy = y + dy
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) band[yy * W + xx] = 1
      }
    }
  }
}

// Yerel arka plan rengi: arka plan piksellerinin kutu ortalaması (integral görüntü)
const R = 24
const I = new Float64Array((W + 1) * (H + 1) * 4)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const p = y * W + x
    const i = p * 4
    const b = bg[p]
    for (let c = 0; c < 4; c++) {
      const v = c < 3 ? data[i + c] * b : b
      const k = ((y + 1) * (W + 1) + x + 1) * 4 + c
      I[k] = v + I[k - 4] + I[k - (W + 1) * 4] - I[k - (W + 1) * 4 - 4]
    }
  }
}
const box = (x0: number, y0: number, x1: number, y1: number, c: number) => {
  const g = (y: number, x: number) => I[(y * (W + 1) + x) * 4 + c]
  return g(y1, x1) - g(y0, x1) - g(y1, x0) + g(y0, x0)
}

const result = Buffer.alloc(N * 4)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const p = y * W + x
    const i = p * 4
    const x0 = Math.max(0, x - R)
    const y0 = Math.max(0, y - R)
    const x1 = Math.min(W, x + R + 1)
    const y1 = Math.min(H, y + R + 1)
    const cnt = box(x0, y0, x1, y1, 3)
    let a = data[i + 3] / 255
    if (bg[p]) a = 0
    else if (band[p] && cnt > 0 && a > 0) {
      const B = [0, 1, 2].map((c) => box(x0, y0, x1, y1, c) / cnt)
      const d = Math.hypot(data[i] - B[0], data[i + 1] - B[1], data[i + 2] - B[2])
      a = Math.min(a, Math.min(1, Math.max(0, (d - 6) / 40)))
      if (a > 0 && a < 1) {
        for (let c = 0; c < 3; c++) result[i + c] = Math.max(0, Math.min(255, Math.round((data[i + c] - (1 - a) * B[c]) / a)))
      }
    }
    if (!(a > 0 && a < 1)) for (let c = 0; c < 3; c++) result[i + c] = data[i + c]
    result[i + 3] = Math.round(a * 255)
  }
}

await sharp(result, { raw: { width: W, height: H, channels: 4 } })
  .webp({ quality: 88, alphaQuality: 90, effort: 6 })
  .toFile(out)
console.log(`arka plan pikseli: ${tail} / ${N}`)
